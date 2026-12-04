/**
 * Native editor discovery follows Fevol's embeddable-editor reference:
 * https://gist.github.com/Fevol/caa478ce303e69eabede7b12b2323838
 * Copyright 2024 Matthew Meyers, Fevol; MIT (see THIRD_PARTY_NOTICES).
 * The adapter deliberately does not patch workspace methods.
 */
import { Scope, type App, type Editor, type MarkdownFileInfo, type TFile } from "obsidian";
import { Compartment, EditorState, Prec, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, placeholder } from "@codemirror/view";
import { installDraftCommands } from "./draft-commands";
import { draftAttachmentPreviews } from "./draft-attachment-previews";
import { DraftAttachments } from "./draft-attachments";
import type { QuickInputAttachment } from "../note-input";
import { draftFrontmatterSource } from "./draft-frontmatter";
import { createDraftPropertiesEditor, type DraftPropertiesEditor, type NativePropertiesConstructor } from "./native-properties-editor";

export interface NativeMarkdownEditor {
  getValue(): string;
  getAttachments?(text: string): QuickInputAttachment[];
  setValue(value: string, cursorOffset?: number): void;
  focus(): void;
  flush(): void;
  setReadOnly(value: boolean): void;
  setPropertiesReadOnly(value: boolean): void;
  addMetadata(kind: "tags" | "property"): boolean;
  mountTitle(element: HTMLElement): void;
  dispose(): void;
}

interface InternalEditor {
  editor: Editor & { cm: EditorView };
  owner: Record<string, unknown>;
  set(value: string): void;
  showSearch?(replace: boolean): void;
  buildLocalExtensions(): Extension[];
  unload(): void;
  destroy(): void;
}
interface InternalEmbed {
  editable: boolean;
  editMode?: object;
  metadataEditor?: { constructor: unknown };
  showEditor(): void;
  unload(): void;
}
type EditorConstructor = new (app: App, el: HTMLElement, owner: Record<string, unknown>) => InternalEditor;
type InternalApp = App & {
  embedRegistry?: { embedByExtension?: { md?: (context: { app: App; containerEl: HTMLElement }, file: TFile | null, subpath: string) => InternalEmbed } };
};
/** One successful probe is enough. Extra attempts cover a file whose embed is not the native editor. */
const MAX_EDITOR_PROBES = 8;

export class NativeMarkdownEditorUnavailable extends Error {}

interface NativeEditorCapabilities { Editor: EditorConstructor; Properties?: NativePropertiesConstructor }
const constructors = new WeakMap<App, NativeEditorCapabilities>();
const focusedDrafts = new WeakMap<App, { baseline: App["workspace"]["activeEditor"]; owners: Map<InternalEditor, Scope> }>();
/** gogoga treats these frontmatter values as a mind map and swaps in its own embed. */
function isRecordedMindMap(value: unknown): boolean {
  return value === true || value === "true" || (typeof value === "string" && value.length > 0 && value !== "false");
}

/**
 * Vault notes give embed wrappers a `file.path`. Plain notes are probed before mind-map notes.
 * With no markdown files, the host still receives null.
 */
function probeMarkdownFiles(app: App): Array<TFile | null> {
  const listed = app.vault?.getMarkdownFiles?.() ?? [];
  const plain: TFile[] = [];
  let fallback: TFile | null = null;
  for (const file of listed) {
    if (!file || typeof file.path !== "string") continue;
    fallback ??= file;
    const mindmap: unknown = app.metadataCache?.getFileCache(file)?.frontmatter?.mindmap;
    if (isRecordedMindMap(mindmap)) continue;
    plain.push(file);
    if (plain.length >= MAX_EDITOR_PROBES) break;
  }
  if (plain.length) return plain;
  return fallback ? [fallback] : [null];
}

function readEditorCapabilities(probe: InternalEmbed): NativeEditorCapabilities {
  if (!probe || typeof probe.showEditor !== "function" || typeof probe.unload !== "function") throw new Error("Missing embed lifecycle");
  probe.editable = true;
  probe.showEditor();
  const editModePrototype: unknown = probe.editMode && Object.getPrototypeOf(probe.editMode);
  const prototype: unknown = typeof editModePrototype === "object" && editModePrototype !== null
    ? Object.getPrototypeOf(editModePrototype) : null;
  if (typeof prototype !== "object" || prototype === null
    || !["set", "buildLocalExtensions", "unload", "destroy"].every((name) => typeof (prototype as Record<string, unknown>)[name] === "function")
    || typeof prototype.constructor !== "function") {
    throw new Error("Missing native editor prototype");
  }
  const capabilities: NativeEditorCapabilities = { Editor: prototype.constructor as EditorConstructor };
  if (typeof probe.metadataEditor?.constructor === "function") capabilities.Properties = probe.metadataEditor.constructor as NativePropertiesConstructor;
  return capabilities;
}

function resolveConstructor(app: App, document: Document): NativeEditorCapabilities {
  const cached = constructors.get(app);
  if (cached) return cached;
  const create = (app as InternalApp).embedRegistry?.embedByExtension?.md;
  if (typeof create !== "function" || !app.keymap?.pushScope || !app.keymap?.popScope || !app.workspace || typeof Scope !== "function") {
    throw new NativeMarkdownEditorUnavailable("Missing native Markdown editor capabilities");
  }
  let lastError: unknown = new Error("Missing native editor prototype");
  for (const file of probeMarkdownFiles(app)) {
    let probe: InternalEmbed | undefined;
    try {
      probe = create({ app, containerEl: document.defaultView!.createFragment().createDiv() }, file, "");
      const capabilities = readEditorCapabilities(probe);
      constructors.set(app, capabilities);
      return capabilities;
    } catch (error) {
      lastError = error;
    } finally {
      probe?.unload?.();
    }
  }
  throw new NativeMarkdownEditorUnavailable(String(lastError));
}

export function createNativeMarkdownEditor(options: {
  app: App;
  container: HTMLElement;
  placeholder: string;
  initialValue?: string;
  desktopCommands?: { addProperty: () => void };
  onChange: () => void;
  onUnreadableClipboard?: () => void;
  onAttachmentCopyUnavailable?: () => void;
  onUnresolvedDraftAttachment?: () => void;
  onModEnter: (event: KeyboardEvent) => void;
  onEscape?: (event: KeyboardEvent) => boolean;
}): NativeMarkdownEditor {
  const { app, container, onChange, onModEnter } = options;
  const capabilities = resolveConstructor(app, container.ownerDocument);
  const Base = capabilities.Editor;
  let propertiesReadOnly = false;
  let allReadOnly = false;
  let replacingDocument = false;
  let disposeCommands: (() => void) | undefined;
  let attachments: DraftAttachments | undefined;
  const editable = new Compartment();
  const propertiesExtension = new Compartment();
  class DraftEditor extends Base {
    private destroyed = false;
    buildLocalExtensions(): Extension[] {
      return [...super.buildLocalExtensions(),
        placeholder(options.placeholder),
        // Native Chromium carets use the full line height beside an empty
        // placeholder. CodeMirror measures text bounds consistently instead.
        drawSelection(),
        Prec.highest(editable.of([EditorState.readOnly.of(false), EditorView.editable.of(true),
          EditorView.contentAttributes.of({ contenteditable: "true", tabindex: "0" })])),
        propertiesExtension.of([]),
        draftAttachmentPreviews(() => attachments),
        EditorState.transactionFilter.of((transaction) => {
          if (replacingDocument || !transaction.docChanged || (!propertiesReadOnly && !allReadOnly)) return transaction;
          if (allReadOnly) return [];
          const source = draftFrontmatterSource(transaction.startState.doc.toString());
          let blocked = false;
          transaction.changes.iterChangedRanges((from) => { if (from < source.length) blocked = true; });
          return blocked ? [] : transaction;
        }),
        EditorView.updateListener.of((update) => { if (update.docChanged) { attachments?.update(() => update.state.doc.toString()); onChange(); } }),
      ];
    }
    destroy(): void {
      if (this.destroyed) return;
      this.destroyed = true;
      super.destroy();
    }
  }
  let native: DraftEditor | undefined;
  let disposed = false;
  let properties: DraftPropertiesEditor | null = null;
  let ownsScope = false;
  const scope = new Scope(app.scope);
  const releaseFocus = () => {
    if (ownsScope) { app.keymap.popScope(scope); ownsScope = false; }
    const group = focusedDrafts.get(app);
    if (!group || !native) return;
    group.owners.delete(native);
    if (app.workspace.activeEditor === (native.owner as unknown)) {
      const previous = [...group.owners.keys()].pop();
      // The host setter ignores MarkdownView values. Clearing this embedded
      // owner first lets the active leaf supply its current view again.
      app.workspace.activeEditor = null;
      app.workspace.activeEditor = previous ? previous.owner as unknown as App["workspace"]["activeEditor"] : group.baseline;
    }
    if (!group.owners.size) focusedDrafts.delete(app);
  };
  const takeFocus = () => {
    if (disposed || !native) return;
    // Modern host keymaps bind scopes to activeWindow at push time.
    window.activeWindow = container.ownerDocument.defaultView!;
    window.activeDocument = container.ownerDocument;
    if (ownsScope && app.workspace.activeEditor === (native.owner as unknown)) return;
    if (ownsScope) app.keymap.popScope(scope);
    let group = focusedDrafts.get(app);
    if (!group) {
      group = { baseline: app.workspace.activeEditor, owners: new Map() };
      focusedDrafts.set(app, group);
    } else if (![...group.owners.keys()].some((entry) => entry.owner === (app.workspace.activeEditor as unknown))) {
      group.baseline = app.workspace.activeEditor;
    }
    group.owners.delete(native);
    group.owners.set(native, scope);
    app.workspace.activeEditor = native.owner as unknown as App["workspace"]["activeEditor"];
    app.keymap.pushScope(scope);
    ownsScope = true;
  };
  // The host receives relayed keys before the draft DOM. A completion opened
  // above this scope still gets the first chance to dismiss itself.
  if (options.onEscape) scope.register([], "Escape", (event) => {
    if (options.onEscape?.(event)) return false;
  });
  scope.register(["Mod"], "Enter", (event) => { onModEnter(event); return false; });
  try {
    const owner: Record<string, unknown> = { app, file: null, onMarkdownScroll: () => {}, syncScroll: () => {}, getMode: () => "source",
      get editor() { return native?.editor; }, get editMode() { return native; } };
    native = new DraftEditor(app, container, owner);
    // Some host versions create their CodeMirror surface only on the first set.
    native.set(options.initialValue ?? "");
    if (!native.editor?.getValue || !native.editor.focus || !native.editor.cm?.contentDOM || !native.editor.cm.dispatch) {
      throw new Error("Missing native editor instance capabilities");
    }
    if (options.initialValue) native.editor.cm.dispatch({ selection: { anchor: native.editor.cm.state.doc.length }, scrollIntoView: true });
    properties = createDraftPropertiesEditor({ app, container, editor: native.editor, Constructor: capabilities.Properties });
    if (properties) native.editor.cm.dispatch({ effects: propertiesExtension.reconfigure(properties.extension) });
    const focusOut = (event: FocusEvent) => { if (!container.contains(event.relatedTarget as Node | null)) releaseFocus(); };
    // Capture focus before native inputs open completion scopes in their own
    // focus handlers. Pushing ours on focusin would cover the completion scope.
    container.addEventListener("focus", takeFocus, true);
    container.addEventListener("focusout", focusOut, true);
    const win = container.ownerDocument.defaultView!;
    const focusWindow = () => {
      if (container.contains(container.ownerDocument.activeElement)) takeFocus();
    };
    // A native window can lose activation while its contentDOM remains the
    // document's activeElement. Release its scope before another draft takes it.
    win.addEventListener("blur", releaseFocus);
    win.addEventListener("focus", focusWindow);
    const editor = native;
    if (options.desktopCommands) {
      const showSearch = editor.showSearch?.bind(editor);
      owner.showSearch = showSearch;
      disposeCommands = installDraftCommands({ app, container, editor: editor.editor, scope,
        owner: owner as unknown as MarkdownFileInfo, showSearch, readOnly: () => allReadOnly,
        canAddProperty: () => !allReadOnly && !propertiesReadOnly, addProperty: options.desktopCommands.addProperty,
        escape: event => { options.onEscape?.(event); } });
    }
    const cm = editor.editor.cm;
    attachments = new DraftAttachments(container, cm.contentDOM, {
      inline: true,
      canEdit: () => !allReadOnly && (!propertiesReadOnly
        || cm.state.selection.ranges.every(range => range.from >= draftFrontmatterSource(cm.state.doc.toString()).length)),
      insert: text => cm.dispatch(cm.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true }),
      onUnreadable: options.onUnreadableClipboard,
      onCopyUnavailable: options.onAttachmentCopyUnavailable,
      onUnresolved: options.onUnresolvedDraftAttachment,
      selection: () => {
        const state = cm.state;
        let ranges = state.selection.ranges.filter(range => !range.empty).map(({ from, to }) => ({ from, to }));
        let text: string;
        if (ranges.length) text = ranges.map(range => state.sliceDoc(range.from, range.to)).join(state.lineBreak);
        else {
          // CodeMirror copies/cuts the current lines when the selections are empty.
          const lines = new Map(state.selection.ranges.map(range => {
            const line = state.doc.lineAt(range.from);
            return [line.number, line] as const;
          }));
          text = [...lines.values()].map(line => line.text).join(state.lineBreak);
          ranges = [...lines.values()].map(line => ({ from: line.from, to: Math.min(line.to + 1, state.doc.length) }));
        }
        return { text, cut: () => cm.dispatch({ changes: ranges, userEvent: "delete.cut", scrollIntoView: true }) };
      },
    });
    return {
      getValue: () => editor.editor.getValue(),
      getAttachments: text => attachments!.snapshot(text),
      setValue: (value, cursorOffset) => {
        if (disposed) return;
        const cm = editor.editor.cm;
        const document = cm.state.toText(value);
        const anchor = cursorOffset === undefined ? document.length : cm.state.toText(value.slice(0, cursorOffset)).length;
        replacingDocument = true;
        try {
          cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: document },
            selection: { anchor }, scrollIntoView: true });
        } finally { replacingDocument = false; }
      },
      focus: () => {
        if (disposed) return;
        const cm = editor.editor.cm;
        const start = draftFrontmatterSource(cm.state.doc.toString()).length;
        const selection = cm.state.selection.main;
        if (selection.from < start) cm.dispatch({ selection: { anchor: Math.max(start, selection.anchor), head: Math.max(start, selection.head) }, scrollIntoView: true });
        cm.focus();
      },
      flush: () => properties?.flush(),
      mountTitle: (element) => {
        // Obsidian's content container is a horizontal flex row (gutters/body).
        // Its preceding sibling shares the sizer/scrollport without squeezing the body.
        const content = editor.editor.cm.contentDOM;
        const row = content.parentElement;
        (row?.classList.contains("cm-contentContainer") ? row : content).before(element);
      },
      setPropertiesReadOnly: (value) => {
        propertiesReadOnly = value;
        properties?.setReadOnly(value || allReadOnly);
      },
      addMetadata: (kind) => {
        if (disposed || propertiesReadOnly || allReadOnly) return false;
        if (properties?.add(kind)) return true;
        const source = draftFrontmatterSource(editor.editor.getValue());
        if (!source) editor.editor.cm.dispatch({ changes: { from: 0, insert: "---\n\n---\n" } });
        const start = draftFrontmatterSource(editor.editor.getValue()).indexOf("\n") + 1;
        editor.editor.cm.dispatch({ selection: { anchor: start }, scrollIntoView: true });
        editor.editor.cm.focus();
        return false;
      },
      setReadOnly: (value) => {
        if (!disposed) {
          allReadOnly = value;
          properties?.setReadOnly(value || propertiesReadOnly);
          // Keep programmatic focus through the default template's loading lock.
          editor.editor.cm.dispatch({ effects: editable.reconfigure([EditorState.readOnly.of(value), EditorView.editable.of(!value),
            EditorView.contentAttributes.of({ contenteditable: String(!value), tabindex: value ? "-1" : "0" })]) });
        }
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        disposeCommands?.();
        attachments?.dispose();
        container.removeEventListener("focus", takeFocus, true);
        container.removeEventListener("focusout", focusOut, true);
        win.removeEventListener("blur", releaseFocus);
        win.removeEventListener("focus", focusWindow);
        releaseFocus();
        try { properties?.dispose(); } finally {
          try { editor.unload(); } finally { editor.destroy(); container.replaceChildren(); }
        }
      },
    };
  } catch (error) {
    disposeCommands?.();
    attachments?.dispose();
    releaseFocus();
    try { properties?.dispose(); } finally {
      try { native?.unload(); } finally { native?.destroy(); container.replaceChildren(); }
    }
    throw new NativeMarkdownEditorUnavailable(String(error));
  }
}
