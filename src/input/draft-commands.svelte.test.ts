import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState, type Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { App, Command, Editor, MarkdownFileInfo, Scope } from "obsidian";
import { installDraftCommands } from "./draft-commands";

const disposals: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
  document.body.replaceChildren();
  window.activeWindow = window;
  window.activeDocument = document;
});

function fixture() {
  window.activeWindow = window; window.activeDocument = document;
  const editor = { focus: vi.fn() } as unknown as Editor;
  const owner = { file: null, editor } as MarkdownFileInfo;
  const container = document.body.appendChild(document.createElement("div"));
  const content = container.appendChild(document.createElement("div"));
  content.className = "cm-content"; content.tabIndex = 0; content.focus();
  const scope = {};
  const stack = { scope };
  const unsafe = vi.fn();
  const insert = vi.fn();
  const showSearch = vi.fn();
  const addProperty = vi.fn();
  const readOnly = vi.fn(() => false);
  const escape = vi.fn();
  const commands: Record<string, Command> = {
    "command-palette:open": { id: "command-palette:open", name: "Command palette", callback: unsafe },
    "editor:attach-file": { id: "editor:attach-file", name: "Attach file", editorCallback: unsafe },
    "editor:insert-table": { id: "editor:insert-table", name: "Insert table", editorCallback: insert },
    "editor:open-search-replace": { id: "editor:open-search-replace", name: "Replace", checkCallback: unsafe },
    "markdown:add-metadata-property": { id: "markdown:add-metadata-property", name: "Add property", checkCallback: unsafe },
  };
  const hotkeys = {
    bake: vi.fn(), bakedIds: Object.keys(commands),
    bakedHotkeys: ["p", "t", "t", "r", ";"].map(key => ({ modifiers: "Meta", key })),
  };
  const app = { keymap: { getWindowStack: () => stack }, hotkeyManager: hotkeys,
    commands: { commands }, scope: {}, workspace: { activeEditor: { file: "background.md" } } } as unknown as App;
  const dispose = installDraftCommands({ app, container, editor, owner, scope: scope as Scope,
    showSearch, readOnly, canAddProperty: () => !readOnly(), addProperty, escape });
  disposals.push(dispose);
  const press = (key: string, options: KeyboardEventInit = { metaKey: true }, target: HTMLElement = content) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
    target.dispatchEvent(event);
    return event;
  };
  return { content, commands, editor, owner, insert, escape, showSearch, readOnly, addProperty, stack, app, press, unsafe, hotkeys, dispose };
}

describe("desktop draft command ownership", () => {
  it("enumerates and executes safe actions against the captured draft even when the palette has DOM focus", () => {
    const f = fixture();
    expect(f.press("p").defaultPrevented).toBe(true);
    const rows = Array.from(document.querySelectorAll<HTMLElement>(".suggestion-item"));
    expect(rows.map(row => row.textContent)).toEqual(["Insert table", "Replace", "Add property"]);
    document.querySelector<HTMLInputElement>(".prompt-input")!.focus();
    rows[0].click();
    expect(f.insert).toHaveBeenCalledExactlyOnceWith(f.editor, f.owner);
    expect(f.unsafe).not.toHaveBeenCalled();
  });

  it("lists all registered colored highlights and applies the chosen color to the originating editor", () => {
    const f = fixture();
    const toggleHighlight = vi.fn();

    const colors = ["red", "orange", "yellow", "green", "blue", "purple"];
    for (const color of colors) {
      const id = "editor:toggle-highlight-" + color;
      f.commands[id] = { id, name: "Highlight " + color, editorCallback: (editor, owner) => toggleHighlight(color, editor, owner) };
    }
    for (const color of colors) {
      f.press("p");
      const row = Array.from(document.querySelectorAll<HTMLElement>(".suggestion-item")).find(el => el.textContent === "Highlight " + color);
      expect(row).toBeDefined();
      row!.click();
      expect(toggleHighlight).toHaveBeenLastCalledWith(color, f.editor, f.owner);
    }
    f.hotkeys.bakedIds.push("editor:toggle-highlight-red");
    f.hotkeys.bakedHotkeys.push({ key: "h", modifiers: "Meta" });
    f.press("h");
    expect(toggleHighlight).toHaveBeenCalledTimes(7);
    f.readOnly.mockReturnValue(true);
    f.press("h");
    expect(toggleHighlight).toHaveBeenCalledTimes(7);
    expect(f.unsafe).not.toHaveBeenCalled();
  });

  it("recognizes heading and table families with their original applicability checks and omits file-bound actions", () => {
    const f = fixture();
    const heading = vi.fn();
    const cell = vi.fn((checking: boolean) => checking);
    const headings = Array.from({ length: 7 }, (_, i) => "editor:set-heading-" + i);
    const tables = ["row-before", "row-after", "row-up", "row-down", "row-copy", "row-delete",
      "col-before", "col-after", "col-left", "col-right", "col-copy", "col-delete", "col-align-left",
      "col-align-center", "col-align-right"].map(suffix => "editor:table-" + suffix);
    for (const id of headings) f.commands[id] = { id, name: id, editorCallback: heading };
    for (const id of tables) f.commands[id] = { id, name: id, editorCheckCallback: cell };
    const excluded = ["editor:rename-heading", "editor:context-menu", "editor:save-file", "editor:download-attachments",
      "editor:focus-left", "editor:table-col-export", "editor:set-heading-7", "bookmarks:bookmark-current-section",
      "bases:insert", "third-party:toggle-highlight-red", "editor:toggle-highlight-unknown"];
    for (const id of excluded) f.commands[id] = { id, name: id, editorCallback: f.unsafe };
    f.press("p");
    const rows = Array.from(document.querySelectorAll<HTMLElement>(".suggestion-item"));
    const names = rows.map(row => row.textContent);
    expect(names).toEqual(expect.arrayContaining([...headings, ...tables]));
    for (const id of excluded) expect(names).not.toContain(id);
    rows.find(row => row.textContent === "editor:table-col-align-center")!.click();
    expect(cell).toHaveBeenLastCalledWith(false, f.editor, f.owner);
    expect(f.unsafe).not.toHaveBeenCalled();
  });

  it("rebinds a host-created cell after adoption so native commands see its actual focus and selection", () => {
    const f = fixture();
    const frame = document.body.appendChild(document.createElement("iframe"));
    const oldRoot = frame.contentDocument!;
    const cell = new EditorView({ doc: "selected cell", parent: oldRoot.body, root: oldRoot });
    try {
      f.content.append(cell.dom);
      expect(cell.root).toBe(oldRoot);
      cell.contentDOM.focus();
      expect(cell.root).toBe(document);
      expect(cell.hasFocus).toBe(true);
      cell.dispatch({ selection: { anchor: 0, head: 8 } });
      const fold = vi.fn((checking: boolean, editor: Editor) => {
        expect(editor).toBe(f.editor);
        return cell.hasFocus;
      });
      const id = "editor:toggle-fold";
      f.commands[id] = { id, name: "Fold current line", editorCheckCallback: fold };
      f.press("p", { metaKey: true }, cell.contentDOM);
      const rows = Array.from(document.querySelectorAll<HTMLElement>(".suggestion-item"));
      const row = rows.find(item => item.textContent === "Fold current line");
      expect(row).toBeDefined();
      row!.click();
      expect(fold).toHaveBeenLastCalledWith(false, f.editor, f.owner);
      expect(cell.state.sliceDoc(cell.state.selection.main.from, cell.state.selection.main.to)).toBe("selected");
    } finally { cell.destroy(); }
  });

  it("uses current remaps, skips unsafe conflicts, blocks file commands and releases its listeners", () => {
    const f = fixture();
    f.hotkeys.bakedHotkeys[2].key = "b";
    expect(f.press("t").defaultPrevented).toBe(true);
    expect(f.insert).not.toHaveBeenCalled();
    f.hotkeys.bakedHotkeys[2].key = "t";
    f.press("t");
    expect(f.insert).toHaveBeenCalledExactlyOnceWith(f.editor, f.owner);
    f.press("r"); expect(f.showSearch).toHaveBeenCalledExactlyOnceWith(true);
    f.press(";"); expect(f.addProperty).toHaveBeenCalledOnce();
    f.readOnly.mockReturnValue(true);
    f.press("r"); f.press("t"); f.press(";");
    expect(f.showSearch).toHaveBeenCalledOnce(); expect(f.insert).toHaveBeenCalledOnce(); expect(f.addProperty).toHaveBeenCalledOnce();
    f.dispose();
    expect(f.press("t").defaultPrevented).toBe(false);
    expect(f.unsafe).not.toHaveBeenCalled();
  });

  it("gives native property inputs their own selections and limits palette choices to applicable commands", () => {
    const f = fixture();
    const property = f.content.appendChild(document.createElement("div"));
    property.className = "metadata-container";
    const input = property.appendChild(document.createElement("input"));
    expect(f.press("t", { metaKey: true }, input).defaultPrevented).toBe(false);
    expect(f.insert).not.toHaveBeenCalled();
    f.press("p", { metaKey: true }, input);
    expect(Array.from(document.querySelectorAll(".suggestion-item"), item => item.textContent)).toEqual(["Replace", "Add property"]);
  });

  it.each(["", "\n", "\n\n", "\n\n\n"])("inserts unique footnotes before selected text, opens the definition and preserves trailing space %j", ending => {
    const f = fixture();
    const initial = "---\nexample: '[^99]'\n---\nMention [^7] here.\n\n[^7]: Existing.\n\nSelect this" + ending;
    const from = initial.indexOf("this");
    const transactions: Transaction[] = [];
    const view = new EditorView({
      state: EditorState.create({ doc: initial, selection: { anchor: from + 4, head: from } }),
      dispatchTransactions: (updates, cm) => { transactions.push(...updates); cm.update(updates); },
    });
    try {
      Object.assign(f.editor, { cm: view });
      f.commands["editor:insert-footnote"] = { id: "editor:insert-footnote", name: "Footnote", editorCallback: f.unsafe };
      f.hotkeys.bakedIds.push("editor:insert-footnote");
      f.hotkeys.bakedHotkeys.push({ key: "n", modifiers: "Meta" });
      f.press("n");
      const expected = initial.replace("Select this", "Select [^8]this") + "\n".repeat(Math.max(0, 2 - ending.length)) + "[^8]: ";
      expect(view.state.doc.toString()).toBe(expected + "\n");
      expect(view.state.selection.main.head).toBe(expected.length);
      expect(transactions).toHaveLength(1);
      const first = transactions[0];
      expect(first.changes.invert(first.startState.doc).apply(view.state.doc).toString()).toBe(initial);
      view.dispatch(view.state.replaceSelection("New definition."));
      view.dispatch({ selection: { anchor: from } });
      f.press("n");
      expect(view.state.doc.toString()).toContain("[^8]: New definition.\n\n[^9]: \n");
      expect(f.unsafe).not.toHaveBeenCalled();
    } finally { view.destroy(); }
  });

  it("lets nested scopes close first and leaves ordinary editing shortcuts to the native editor", () => {
    const f = fixture();
    const closeSearch = vi.fn();
    f.stack.scope = { parent: f.app.scope, win: window,
      keys: [{ key: "Escape", modifiers: "", func: closeSearch }] };
    expect(f.press("Escape", {}).defaultPrevented).toBe(true);
    expect(closeSearch).toHaveBeenCalledOnce();
    expect(f.escape).not.toHaveBeenCalled();
    for (const key of ["a", "c", "x", "v", "z"]) expect(f.press(key).defaultPrevented).toBe(false);
    expect(f.press("t", { metaKey: true, isComposing: true }).defaultPrevented).toBe(false);
    expect(f.unsafe).not.toHaveBeenCalled();
  });
});
