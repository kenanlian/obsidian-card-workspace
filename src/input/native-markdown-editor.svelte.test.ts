import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { App } from "obsidian";
import { createNativeMarkdownEditor, NativeMarkdownEditorUnavailable, type NativeMarkdownEditor } from "./native-markdown-editor";

type ScopeHandlers = Map<string, (event: KeyboardEvent) => unknown>;
const scopes = vi.hoisted(() => ({ instances: [] as Array<{ handlers: ScopeHandlers }> }));
vi.mock("obsidian", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return { ...original, Scope: class {
    handlers: ScopeHandlers = new Map();
    constructor() { scopes.instances.push(this); }
    register(_modifiers: unknown, key: string, handler: (event: KeyboardEvent) => unknown) { this.handlers.set(key, handler); }
  } };
});

const live: NativeMarkdownEditor[] = [];
afterEach(() => { for (const adapter of live.splice(0)) adapter.dispose(); document.body.replaceChildren(); vi.restoreAllMocks(); scopes.instances = []; });

function fixture(lazy = false) {
  const destroyed = vi.fn();
  class NativeBase {
    editor!: { cm: EditorView; getValue: () => string; focus: () => void };
    constructor(_app: App, private container: HTMLElement, public owner: Record<string, unknown>) {
      if (!lazy) this.createSurface();
    }
    private createSurface() {
      const cm = new EditorView({ state: EditorState.create({ extensions: this.buildLocalExtensions() }), parent: this.container });
      this.editor = { cm, getValue: () => cm.state.doc.toString(), focus: () => cm.focus() };
    }
    buildLocalExtensions(): Extension[] { return [EditorView.editable.of(true), EditorState.readOnly.of(false), EditorView.contentAttributes.of({ contenteditable: "true" })]; }
    set(value: string) {
      if (!this.editor) this.createSurface();
      this.editor.cm.dispatch({ changes: { from: 0, to: this.editor.cm.state.doc.length, insert: value } });
    }
    unload() { this.destroy(); }
    destroy() { destroyed(); this.editor.cm.destroy(); }
  }
  class EmbedEditor extends NativeBase {}
  const probeUnload = vi.fn();
  const note = { path: "notes/probe.md", extension: "md" };
  const getMarkdownFiles = vi.fn(() => [note]);
  interface ProbeEmbed { editable?: boolean; showEditor?: () => void; editMode?: object; unload?: () => void }
  const create = vi.fn((_context: unknown, file: { path?: string } | null): ProbeEmbed => {
    if (typeof file?.path !== "string") throw new TypeError("Cannot read properties of null (reading 'path')");
    return { editable: false, showEditor: vi.fn(), editMode: Object.create(EmbedEditor.prototype) as object, unload: probeUnload };
  });
  const underlying = { marker: "underlying" };
  const workspace = { activeEditor: underlying, setActiveLeaf: vi.fn() };
  const keymap = { pushScope: vi.fn(), popScope: vi.fn() };
  const app = { scope: {}, workspace, keymap, vault: { getMarkdownFiles }, embedRegistry: { embedByExtension: { md: create } } } as unknown as App;
  const onChange = vi.fn();
  const onModEnter = vi.fn();
  const onEscape = vi.fn(() => true);
  const container = document.createElement("div"); document.body.append(container);
  const open = (target = container, handleModEnter = onModEnter, initialValue = "") => {
    const adapter = createNativeMarkdownEditor({ app, container: target, placeholder: "Write", initialValue, onChange, onEscape, onModEnter: handleModEnter });
    live.push(adapter); return adapter;
  };
  return { app, container, open, underlying, workspace, keymap, create, probeUnload, destroyed, onChange, onEscape, onModEnter, note, getMarkdownFiles, EmbedEditor };
}

describe("native Markdown editor compatibility seam", () => {
  it("replaces complete template documents while retaining read-only input protection", () => {
    const f = fixture(); const adapter = f.open();
    adapter.setPropertiesReadOnly(true); adapter.setReadOnly(true);
    const text = "---\nstatus: draft\n---\nTemplate body";
    adapter.setValue(text);
    const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
    expect(adapter.getValue()).toBe(text);
    expect(cm.state.selection.main.head).toBe(text.length);
    adapter.focus();
    expect(document.activeElement).toBe(cm.contentDOM);
    cm.dispatch({ changes: { from: 0, insert: "blocked" } });
    expect(adapter.getValue()).toBe(text);
    adapter.setReadOnly(false);
    expect(document.activeElement).toBe(cm.contentDOM);
    cm.dispatch({ changes: { from: text.length, insert: " edited" } });
    expect(adapter.getValue()).toBe(text + " edited");
  });
  it("loads editable template properties and body with the cursor at the end", () => {
    const f = fixture(true);
    const text = "---\nstatus: draft\n---\n## Template body";
    const adapter = f.open(f.container, f.onModEnter, text);
    const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
    expect(adapter.getValue()).toBe(text);
    expect(cm.state.selection.main.head).toBe(text.length);
    cm.dispatch({ changes: { from: text.length, insert: "\nmy input" } });
    expect(adapter.getValue()).toBe(`${text}\nmy input`);
  });
  it("replaces the draft and places the caret using CodeMirror offsets for CRLF source", () => {
    const f = fixture(); const editor = f.open();
    const prefix = "---\r\nstatus: draft\r\n---\r\n";
    const body = "摘要：🙂";
    const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
    editor.setValue(prefix + body, prefix.length);
    editor.focus();
    const anchor = prefix.replace(/\r\n/g, "\n").length;
    expect(cm.state.selection.main).toMatchObject({ anchor, head: anchor });
    cm.dispatch(cm.state.replaceSelection("输入"));
    expect(editor.getValue()).toBe(prefix.replace(/\r\n/g, "\n") + "输入" + body);
    editor.setValue("next", 0);
    expect(cm.state.selection.main.head).toBe(0);
  });
  it("initializes hosts that defer the surface until set and observes native document transactions", () => {
    const f = fixture(true); const adapter = f.open();
    const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
    cm.dispatch({ changes: { from: 0, insert: "# Native Markdown\ntext" } });
    expect(adapter.getValue()).toBe("# Native Markdown\ntext");
    expect(f.onChange).toHaveBeenCalledOnce();
  });

  it("discovers the internal prototype from a vault note, unloads probes, and uses the native editor", () => {
    const f = fixture(); const adapter = f.open();
    expect(f.create).toHaveBeenCalledOnce();
    expect(f.create.mock.calls[0]).toEqual([{ app: f.app, containerEl: expect.any(HTMLDivElement) }, f.note, ""]);
    expect(f.getMarkdownFiles).toHaveBeenCalledOnce();
    expect(f.probeUnload).toHaveBeenCalledOnce();
    expect(f.container.querySelector(".cm-editor")).not.toBeNull();
    expect(f.container.querySelector("textarea")).toBeNull();
    expect(adapter.getValue()).toBe("");
    expect(f.workspace.setActiveLeaf).not.toHaveBeenCalled();
    adapter.dispose();
    expect(f.destroyed).toHaveBeenCalledOnce();
    expect(f.container.childElementCount).toBe(0);
    f.open(); expect(f.create).toHaveBeenCalledOnce();
    expect(f.getMarkdownFiles).toHaveBeenCalledOnce();
  });

  it("skips mind-map notes and probes the next plain markdown file", () => {
    const f = fixture();
    const mindmap = { path: "maps/launch.md", extension: "md" };
    f.getMarkdownFiles.mockReturnValue([mindmap, f.note]);
    f.app.metadataCache = { getFileCache: (file: { path: string }) => file.path === mindmap.path ? { frontmatter: { mindmap: true } } : null } as never;
    f.open();
    expect(f.create.mock.calls.map((call) => call[1])).toEqual([f.note]);
  });

  it("still probes a note whose mindmap frontmatter is false", () => {
    const f = fixture();
    f.app.metadataCache = { getFileCache: () => ({ frontmatter: { mindmap: "false" } }) } as never;
    f.open();
    expect(f.create.mock.calls[0]?.[1]).toBe(f.note);
  });

  it("uses a mind-map note when the vault has no plain markdown file", () => {
    const f = fixture();
    const mindmap = { path: "maps/only.md", extension: "md" };
    f.getMarkdownFiles.mockReturnValue([mindmap]);
    f.app.metadataCache = { getFileCache: () => ({ frontmatter: { mindmap: true } }) } as never;
    f.open();
    expect(f.create.mock.calls[0]?.[1]).toBe(mindmap);
  });

  it("tries the next note when an embed wrapper does not provide the native editor", () => {
    const f = fixture();
    const first = { path: "notes/a.md", extension: "md" };
    const second = { path: "notes/b.md", extension: "md" };
    f.getMarkdownFiles.mockReturnValue([first, second]);
    f.create.mockImplementation((_context: unknown, file: { path?: string } | null) => {
      if (typeof file?.path !== "string") throw new TypeError("Cannot read properties of null (reading 'path')");
      if (file === first) return { unload: f.probeUnload };
      return { editable: false, showEditor: vi.fn(), editMode: Object.create(f.EmbedEditor.prototype) as object, unload: f.probeUnload };
    });
    const adapter = f.open();
    expect(f.create.mock.calls.map((call) => call[1])).toEqual([first, second]);
    expect(f.probeUnload).toHaveBeenCalledTimes(2);
    expect(adapter.getValue()).toBe("");
  });

  it("passes null when the vault has no markdown file", () => {
    const f = fixture();
    f.getMarkdownFiles.mockReturnValue([]);
    f.create.mockImplementation(() => ({ editable: false, showEditor: vi.fn(), editMode: Object.create(f.EmbedEditor.prototype) as object, unload: f.probeUnload }));
    f.open();
    expect(f.create.mock.calls[0]?.[1]).toBeNull();
  });

  it("pushes focus scope once, restores the underlying editor on blur, and never overwrites another focus owner", () => {
    const f = fixture(); const adapter = f.open();
    const content = f.container.querySelector<HTMLElement>(".cm-content")!;
    content.dispatchEvent(new FocusEvent("focus")); content.dispatchEvent(new FocusEvent("focus"));
    expect(f.keymap.pushScope).toHaveBeenCalledOnce();
    expect(f.workspace.activeEditor).not.toBe(f.underlying);
    content.dispatchEvent(new FocusEvent("focusout"));
    expect(f.workspace.activeEditor).toBe(f.underlying);
    expect(f.keymap.popScope).toHaveBeenCalledOnce();
    content.dispatchEvent(new FocusEvent("focus"));
    const other = { marker: "other-window" }; f.workspace.activeEditor = other;
    adapter.dispose(); adapter.dispose();
    expect(f.workspace.activeEditor).toBe(other);
    expect(f.keymap.popScope).toHaveBeenCalledTimes(2);
    expect(f.destroyed).toHaveBeenCalledOnce();
    content.dispatchEvent(new FocusEvent("focus")); expect(f.keymap.pushScope).toHaveBeenCalledTimes(2);
  });

  it("releases an embedded owner when the host derives its active MarkdownView from the active leaf", () => {
    const f = fixture();
    let override: unknown = null;
    Object.defineProperty(f.workspace, "activeEditor", {
      get: () => override ?? f.underlying,
      set: value => { if (value !== f.underlying) override = value; },
    });
    const draft = f.open();
    draft.focus();
    expect(f.workspace.activeEditor).not.toBe(f.underlying);
    draft.dispose();
    expect(f.workspace.activeEditor).toBe(f.underlying);
    expect(override).toBeNull();
  });

  it.each(["tags", "property"])("keeps the %s completion scope above the draft scope when focusing from a toolbar button", (kind) => {
    const f = fixture();
    f.open();
    const activeScopes: unknown[] = [];
    f.keymap.pushScope.mockImplementation((scope) => { activeScopes.push(scope); });
    f.keymap.popScope.mockImplementation((scope) => { activeScopes.splice(activeScopes.indexOf(scope), 1); });
    const toolbar = document.createElement("button"); document.body.append(toolbar); toolbar.focus();
    const input: HTMLElement = document.createElement(kind === "tags" ? "div" : "input");
    if (kind === "tags") { input.contentEditable = "true"; input.tabIndex = 0; }
    f.container.append(input);
    const completion = { selectNext: vi.fn() };
    input.addEventListener("focus", () => f.app.keymap.pushScope(completion as never));
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" && activeScopes[activeScopes.length - 1] === completion) {
        completion.selectNext(); event.preventDefault();
      }
    });
    input.focus();
    const key = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    input.dispatchEvent(key);
    expect(completion.selectNext).toHaveBeenCalledOnce();
    expect(key.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("handles Escape in the focused draft keymap before the host can consume it", () => {
    const f = fixture(); f.open().focus();
    const escape = scopes.instances.at(-1)!.handlers.get("Escape")!;
    const key = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    expect(escape(key)).toBe(false);
    expect(f.onEscape).toHaveBeenCalledWith(key);
    f.onEscape.mockReturnValue(false);
    expect(escape(key)).toBeUndefined();
  });

  it("routes ModEnter through its owned scope and removes editing permission while pending", () => {
    const f = fixture(); const adapter = f.open();
    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true });
    expect(scopes.instances[scopes.instances.length - 1]!.handlers.get("Enter")!(event)).toBe(false);
    expect(f.onModEnter).toHaveBeenCalledWith(event);
    const content = f.container.querySelector<HTMLElement>(".cm-content")!;
    adapter.setReadOnly(true); expect(content.getAttribute("contenteditable")).toBe("false");
    expect(EditorView.findFromDOM(content)!.state.readOnly).toBe(true);
    adapter.setReadOnly(false); expect(content.getAttribute("contenteditable")).toBe("true");
  });

  it("releases native window activation independently of the editor's DOM focus", () => {
    const f = fixture(); const adapter = f.open();
    adapter.focus();
    const content = f.container.querySelector<HTMLElement>(".cm-content")!;
    expect(document.activeElement).toBe(content);
    expect(f.keymap.pushScope).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("blur"));
    expect(document.activeElement).toBe(content);
    expect(f.workspace.activeEditor).toBe(f.underlying);
    expect(f.keymap.popScope).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("focus"));
    expect(f.keymap.pushScope).toHaveBeenCalledTimes(2);
    adapter.dispose();
    window.dispatchEvent(new Event("focus"));
    expect(f.keymap.pushScope).toHaveBeenCalledTimes(2);
    expect(f.workspace.activeEditor).toBe(f.underlying);
  });

  it("hands editor ownership and shortcuts between two drafts without disposing the focused sibling", () => {
    const f = fixture();
    const activeScopes: typeof scopes.instances = [];
    f.keymap.pushScope.mockImplementation((scope) => { activeScopes.push(scope); });
    f.keymap.popScope.mockImplementation((scope) => { activeScopes.splice(activeScopes.indexOf(scope), 1); });
    const first = f.open();
    const otherContainer = document.createElement("div"); document.body.append(otherContainer);
    const otherSend = vi.fn();
    const second = f.open(otherContainer, otherSend);
    const firstContent = f.container.querySelector<HTMLElement>(".cm-content")!;
    const secondContent = otherContainer.querySelector<HTMLElement>(".cm-content")!;
    const cm = EditorView.findFromDOM(firstContent)!;
    cm.dispatch({ changes: { from: 0, insert: "first draft" } });
    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true });

    first.focus();
    expect(document.activeElement).toBe(firstContent);
    expect(activeScopes).toHaveLength(1);
    activeScopes[0].handlers.get("Enter")!(event);
    expect(f.onModEnter).toHaveBeenCalledOnce(); expect(otherSend).not.toHaveBeenCalled();

    second.focus();
    expect(document.activeElement).toBe(secondContent);
    expect(activeScopes).toHaveLength(1);
    activeScopes[0].handlers.get("Enter")!(event);
    expect(otherSend).toHaveBeenCalledOnce(); expect(f.onModEnter).toHaveBeenCalledOnce();
    const owner = f.workspace.activeEditor;
    expect(first.getValue()).toBe("first draft"); expect(second.getValue()).toBe("");

    first.focus(); second.focus();
    first.dispose();
    expect(f.workspace.activeEditor).toBe(owner);
    expect(document.activeElement).toBe(secondContent);
    expect(activeScopes).toHaveLength(1);
    second.dispose();
    expect(f.workspace.activeEditor).toBe(f.underlying);
    expect(activeScopes).toHaveLength(0);
    expect(f.destroyed).toHaveBeenCalledTimes(2);
  });

  it("rejects missing host capabilities with a clear error instead of creating a fallback", () => {
    const container = document.createElement("div"); document.body.append(container);
    expect(() => createNativeMarkdownEditor({ app: {} as App, container, placeholder: "", onChange: vi.fn(), onModEnter: vi.fn() })).toThrow(NativeMarkdownEditorUnavailable);
    expect(container.childElementCount).toBe(0);
  });

  it("unloads the temporary embed even when prototype discovery fails", () => {
    const f = fixture();
    f.create.mockReturnValueOnce({ editable: false, showEditor: vi.fn(), editMode: {}, unload: f.probeUnload });
    expect(() => f.open()).toThrow(NativeMarkdownEditorUnavailable);
    expect(f.probeUnload).toHaveBeenCalledOnce(); expect(f.destroyed).not.toHaveBeenCalled();
  });
});


describe("append mode property protection", () => {
  it.each(["---\nstatus: draft\n---\nBody", "---\nstatus: [\n---\nBody", "---\nstatus:\n  nested: value\n---\nBody"])("protects source properties while allowing body edits: %s", (text) => {
    const f = fixture(); const editor = f.open(f.container, f.onModEnter, text);
    const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
    editor.setPropertiesReadOnly(true);
    cm.dispatch({ changes: { from: 5, to: 6, insert: "X" } });
    expect(editor.getValue()).toBe(text);
    cm.dispatch({ changes: { from: text.length, insert: " edited" } });
    expect(editor.getValue()).toBe(`${text} edited`);
    editor.setPropertiesReadOnly(false);
    cm.dispatch({ changes: { from: 5, to: 6, insert: "X" } });
    expect(editor.getValue()).toContain("X");
  });
  it("keeps body input available in an append draft without frontmatter", () => {
    const f = fixture(); const editor = f.open();
    editor.setPropertiesReadOnly(true);
    const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
    cm.dispatch({ changes: { from: 0, insert: "Body" } });
    expect(editor.getValue()).toBe("Body");
    editor.setReadOnly(true);
    cm.dispatch({ changes: { from: 4, insert: "no" } });
    expect(editor.getValue()).toBe("Body");
  });
});


it("clamps body focus out of frontmatter while preserving an existing body selection", () => {
  const f = fixture(); const editor = f.open(f.container, f.onModEnter, "---\ntags: []\n---\nBody");
  const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
  cm.dispatch({ selection: { anchor: 3 } });
  editor.focus(); expect(cm.state.selection.main.head).toBe(17);
  cm.dispatch({ selection: { anchor: 18, head: 20 } });
  editor.focus(); expect(cm.state.selection.main.anchor).toBe(18); expect(cm.state.selection.main.head).toBe(20);
});

it("owns binary paste in the receiving draft, keeps its editable image label and disposes inline previews", () => {
  const f = fixture(), editor = f.open();
  const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
  const nativePaste = vi.fn();
  cm.contentDOM.addEventListener("paste", nativePaste);
  const createUrl = vi.fn(() => "blob:paste-preview"), revokeUrl = vi.fn();
  const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
  try {
    const sibling = document.body.createDiv(), other = f.open(sibling);
    const file = new File(["png"], "screenshot.png", { type: "image/png" });
    const paste = () => {
      const event = new Event("paste", { bubbles: true, cancelable: true, composed: true });
      Object.defineProperty(event, "clipboardData", { value: { files: [file], items: [] } });
      cm.contentDOM.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(paste()).toBe(true);
    expect(nativePaste).not.toHaveBeenCalled();
    const marker = editor.getValue();
    expect(marker).toMatch(/^!\[screenshot\.png\]\(card-workspace-draft:/);
    expect(editor.getAttachments?.(marker)?.[0].blob).toBe(file);
    expect(other.getAttachments?.(marker)).toEqual([]);
    const preview = cm.contentDOM.querySelector("img.fce-draft-image-preview");
    expect(preview?.getAttribute("src")).toBe("blob:paste-preview");
    editor.setValue(marker.replace("[screenshot.png]", "[My screenshot]"));
    expect(cm.contentDOM.querySelector<HTMLImageElement>("img.fce-draft-image-preview")?.alt).toBe("My screenshot");
    expect(editor.getAttachments?.(editor.getValue())).toHaveLength(1);
    editor.setValue("");
    expect(editor.getAttachments?.(editor.getValue())).toEqual([]);
    expect(revokeUrl).toHaveBeenCalledTimes(1);
    editor.setValue(marker);
    expect(createUrl).toHaveBeenCalledTimes(2);
    editor.setReadOnly(true);
    expect(paste()).toBe(true);
    expect(editor.getValue()).toBe(marker);
    editor.dispose();
    expect(revokeUrl).toHaveBeenCalledTimes(2);
  } finally { Object.assign(URL, { createObjectURL: originalCreate, revokeObjectURL: originalRevoke }); }
});

it.each(["load while mounted", "remove image", "dispose editor"])("measures an inline image only during its mounted lifetime: %s", action => {
  const f = fixture(), editor = f.open();
  const cm = EditorView.findFromDOM(f.container.querySelector(".cm-content")!)!;
  const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  Object.assign(URL, { createObjectURL: () => "blob:pending-load", revokeObjectURL: vi.fn() });
  try {
    const event = new Event("paste", { bubbles: true, cancelable: true, composed: true });
    const file = new File(["png"], "delayed.png", { type: "image/png" });
    Object.defineProperty(event, "clipboardData", { value: { files: [file], items: [] } });
    cm.contentDOM.dispatchEvent(event);
    const image = cm.contentDOM.querySelector<HTMLImageElement>(".fce-draft-image-preview")!;
    expect(image.isConnected).toBe(true);
    const measure = vi.spyOn(cm, "requestMeasure");
    if (action === "load while mounted") {
      image.dispatchEvent(new Event("load"));
      image.dispatchEvent(new Event("load"));
      expect(measure).toHaveBeenCalledOnce();
      return;
    }
    if (action === "remove image") editor.setValue("");
    else editor.dispose();
    expect(image.isConnected).toBe(false);
    measure.mockClear();
    image.dispatchEvent(new Event("load"));
    expect(measure).not.toHaveBeenCalled();
  } finally { Object.assign(URL, { createObjectURL: originalCreate, revokeObjectURL: originalRevoke }); }
});
