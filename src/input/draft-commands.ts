import { FuzzySuggestModal, type App, type Command, type Editor, type KeymapContext, type KeymapInfo, type MarkdownFileInfo, type Scope } from "obsidian";
import { EditorView } from "@codemirror/view";
import { excludedLines } from "../tasks/editor/editor-shared";

interface LocalScope {
  win?: Window;
  keys?: Array<KeymapInfo & { func(event: KeyboardEvent, context: KeymapContext): unknown }>;
  parent?: LocalScope;
}

interface CommandHost {
  commands?: { commands?: Record<string, Command> };
  hotkeyManager?: {
    bake(): void;
    bakedHotkeys: KeymapInfo[];
    bakedIds: string[];
  };
  keymap: {
    getWindowStack?(win: Window): { scope?: LocalScope };
    getRootScope?(): LocalScope;
    rootScope?: LocalScope;
    scope?: LocalScope;
  };
}

// These host editor callbacks operate on the supplied editor, including its active
// table cell. File, leaf, and arbitrary plugin callbacks can consult a different note.
const editorCommands = new Set([
  "toggle-fold", "fold-all", "unfold-all", "fold-less", "fold-more", "insert-wikilink", "insert-embed", "insert-link",
  "insert-tag", "set-heading", "toggle-bold", "toggle-italics", "toggle-strikethrough", "toggle-highlight",
  "toggle-code", "toggle-inline-math", "toggle-blockquote", "toggle-comments", "clear-formatting", "toggle-bullet-list",
  "toggle-numbered-list", "toggle-checklist-status", "cycle-list-checklist", "insert-callout", "insert-codeblock",
  "insert-horizontal-rule", "insert-mathblock", "insert-table", "indent-list", "unindent-list",
  "undo", "redo", "cut", "copy", "paste", "swap-line-up", "swap-line-down", "delete-paragraph", "add-cursor-below", "add-cursor-above",
  ...["red", "orange", "yellow", "green", "blue", "purple"].map(color => "toggle-highlight-" + color),
  ...Array.from({ length: 7 }, (_, index) => "set-heading-" + index),
  ...["row-before", "row-after", "row-up", "row-down", "row-copy", "row-delete", "col-before", "col-after", "col-left",
    "col-right", "col-copy", "col-delete", "col-align-left", "col-align-center", "col-align-right"].map(id => "table-" + id),
].map(id => "editor:" + id));
editorCommands.add("card-workspace:insert-task");

const PALETTE = "command-palette:open";

class DraftCommandPalette extends FuzzySuggestModal<Command> {
  constructor(app: App, private readonly items: Command[], private readonly choose: (id: string) => void,
    private readonly closed: () => void) { super(app); }
  getItems(): Command[] { return this.items; }
  getItemText(command: Command): string { return command.name; }
  onChooseItem(command: Command): void { this.choose(command.id); }
  onClose(): void { super.onClose(); this.closed(); }
}

function keyContext(event: KeyboardEvent): KeymapContext {
  const modifiers = [];
  if (event.altKey) modifiers.push("Alt");
  if (event.ctrlKey) modifiers.push("Ctrl");
  if (event.metaKey) modifiers.push("Meta");
  if (event.shiftKey) modifiers.push("Shift");
  const code = event.code.replace(/^Key(?=[A-Z]$)|^Digit(?=[0-9]$)/, "");
  return { modifiers: modifiers.join(","), key: event.key, vkey: code || event.key };
}

function matches(binding: KeymapInfo, context: KeymapContext): boolean {
  return (binding.modifiers === null || binding.modifiers === context.modifiers)
    && (!binding.key || binding.key === context.vkey || binding.key.toLowerCase() === context.key?.toLowerCase());
}

// A standalone draft has no metadata cache or file-backed definition popover.
// Keep the reference and its editable definition in the same history event.
function insertDraftFootnote(view: EditorView): void {
  const { doc, selection } = view.state;
  const text = doc.toString();
  let highest = BigInt(0);
  const excluded = excludedLines(doc, doc.lines);
  for (const match of text.matchAll(/\[\^(\d+)\]/g)) {
    if (excluded(doc.lineAt(match.index).number)) continue;
    const id = BigInt(match[1]);
    if (id > highest) highest = id;
  }
  const marker = `[^${highest + BigInt(1)}]`;
  const { from, to } = selection.main;
  // Native insertion puts the marker before selected text and leaves that text
  // intact. Count line breaks after the selection, including when it ends at EOF.
  const tail = text.slice(Math.max(to, text.length - 2));
  const separator = tail.endsWith("\n\n") ? "" : tail.endsWith("\n") ? "\n" : "\n\n";
  const definition = separator + marker + ": ";
  view.dispatch({
    changes: [{ from, insert: marker }, { from: doc.length, insert: definition + "\n" }],
    selection: { anchor: doc.length + marker.length + definition.length },
    userEvent: "input.footnote",
    scrollIntoView: true,
  });
}

export function installDraftCommands(options: {
  app: App;
  container: HTMLElement;
  scope: Scope;
  editor: Editor;
  owner: MarkdownFileInfo;
  showSearch?: (replace: boolean) => void;
  addProperty: () => void;
  canAddProperty: () => boolean;
  readOnly: () => boolean;
  escape: (event: KeyboardEvent) => void;
}): () => void {
  const { app, container, scope, editor, owner } = options;
  const host = app as unknown as CommandHost;
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  let disposed = false;
  let palette: DraftCommandPalette | null = null;

  const run = (command: Command, checking: boolean, inProperties: boolean): boolean => {
    if (disposed || window.activeWindow !== win) return false;
    switch (command.id) {
      case "card-workspace:quick-input":
        if (!command.callback) return false;
        if (!checking) command.callback();
        return true;
      case "editor:open-search":
      case "editor:open-search-replace": {
        const replace = command.id === "editor:open-search-replace";
        if (!options.showSearch || (replace && options.readOnly())) return false;
        if (!checking) options.showSearch(replace);
        return true;
      }
      case "editor:insert-footnote": {
        const view = (editor as Editor & { cm?: EditorView }).cm;
        if (!view || inProperties || options.readOnly()) return false;
        if (!checking) insertDraftFootnote(view);
        return true;
      }
      case "editor:focus":
        if (!checking) editor.focus();
        return true;
      case "markdown:add-metadata-property":
        if (!options.canAddProperty()) return false;
        if (!checking) options.addProperty();
        return true;
    }
    // A native property text field may live inside .cm-content as a widget.
    // Its selections and formatting shortcuts belong to the input itself.
    if (inProperties || !editorCommands.has(command.id) || (options.readOnly() && command.id !== "editor:copy")) return false;
    if (command.editorCheckCallback) return !!command.editorCheckCallback(checking, editor, owner);
    if (!command.editorCallback) return false;
    if (!checking) command.editorCallback(editor, owner);
    return true;
  };

  const openPalette = (commands: Record<string, Command>, inProperties: boolean) => {
    if (palette) return;
    const items = Object.values(commands).filter(command => run(command, true, inProperties));
    palette = new DraftCommandPalette(app, items, id => {
      if (disposed || window.activeWindow !== win) return;
      const command = host.commands?.commands?.[id];
      if (command) { editor.focus(); run(command, false, inProperties); }
    }, () => { palette = null; });
    palette.setPlaceholder(commands[PALETTE].name);
    palette.open();
  };

  const route = (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target?.classList?.contains("fce-quick-input-title")) return;
    // The independent draft's document-capture shortcuts work from a property
    // completion too. A prompt or search widget can reserve its own Enter.
    if (event.ctrlKey && !event.altKey && event.key === ";") return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === "Enter" &&
      !target?.closest?.(".modal-container, .prompt, .document-search-container")) return;
    const context = keyContext(event);
    const consume = () => { event.preventDefault(); event.stopPropagation(); };
    const stack = host.keymap.getWindowStack?.(win);
    let current = stack?.scope ?? host.keymap.scope;
    const root = host.keymap.getRootScope?.() ?? host.keymap.rootScope;
    // Run callbacks only in this window's nested UI (search, completions,
    // prompts). The ordinary root scope would dispatch against the active leaf.
    while (current && current !== scope && current !== app.scope && current !== root) {
      if (current.win && current.win !== win) break;
      for (const binding of current.keys ?? []) {
        if (!matches(binding, context)) continue;
        const result = binding.func(event, context);
        if (result === false || (event.key === "Escape" && binding.key === "Escape")) consume();
        if (result !== undefined || binding.key !== null || binding.modifiers !== null) return;
      }
      current = current.parent;
    }

    const body = target?.closest?.(".cm-content");
    const inProperties = !!target?.closest?.(".metadata-container");
    if (!container.contains(target) || (!inProperties && !body)) {
      if (container.contains(target) && event.key === "Escape") options.escape(event);
      return;
    }
    const hotkeys = host.hotkeyManager;
    const commands = host.commands?.commands;
    if (commands && typeof hotkeys?.bake === "function") {
      hotkeys.bake();
      let assigned = false;
      for (const [index, binding] of (hotkeys.bakedHotkeys ?? []).entries()) {
        if (!matches(binding, context)) continue;
        assigned = true;
        const command = commands[hotkeys.bakedIds[index]];
        if (!command || (event.repeat && !command.repeatable)) continue;
        if (command.id === PALETTE) {
          consume();
          openPalette(commands, inProperties);
          return;
        }
        if (run(command, true, inProperties)) {
          consume();
          run(command, false, inProperties);
          return;
        }
      }
      if (assigned) { if (!inProperties) consume(); return; }
    }
    if (event.key === "Escape") options.escape(event);
  };
  // The host constructs table-cell editors in the vault document, adopts their
  // DOM into the table, then focuses them. CodeMirror retains its original
  // selection root until setRoot() is called after adoption.
  const onEditorFocus = (event: FocusEvent) => {
    const target = event.target as HTMLElement;
    const view = EditorView.findFromDOM?.(target);
    if (view?.contentDOM === target && view.root !== doc && view.dom.getRootNode() === doc) view.setRoot?.(doc);
  };
  container.addEventListener("focus", onEditorFocus, true);
  win.addEventListener("keydown", route, true);
  return () => {
    disposed = true;
    win.removeEventListener("keydown", route, true);
    container.removeEventListener("focus", onEditorFocus, true);
    if (palette) {
      palette.shouldRestoreSelection = false;
      palette.close();
    }
  };
}
