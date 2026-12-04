import { FuzzySuggestModal, type App, type Command, type Editor, type KeymapContext, type KeymapInfo, type MarkdownFileInfo, type Scope } from "obsidian";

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
  "toggle-code", "toggle-inline-code", "toggle-blockquote", "toggle-comments", "clear-formatting", "toggle-bullet-list",
  "toggle-numbered-list", "toggle-checklist-status", "cycle-list-checklist", "insert-callout", "insert-codeblock",
  "insert-horizontal-rule", "insert-mathblock", "insert-table", "insert-footnote", "indent-list", "unindent-list",
  "swap-line-up", "swap-line-down", "delete-paragraph", "add-cursor-below", "add-cursor-above",
  ...Array.from({ length: 7 }, (_, index) => 'set-heading-' + index),
  ...["row-before", "row-after", "row-up", "row-down", "row-copy", "row-delete", "col-before", "col-after", "col-left",
    "col-right", "col-copy", "col-delete", "col-align-left", "col-align-center", "col-align-right"].map(id => 'table-' + id),
].map(id => 'editor:' + id));
editorCommands.add("card-workspace:insert-task");

const palettes = "command-palette:open";
const routes = new WeakMap<Document, (event: KeyboardEvent) => void>();

/** Only independent desktop documents install this router. */
export function routeDraftKey(document: Document, event: KeyboardEvent): boolean {
  const route = routes.get(document);
  if (!route) return false;
  route(event);
  return true;
}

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

  const run = (command: Command, checking: boolean): boolean => {
    if (disposed || window.activeWindow !== win) return false;
    switch (command.id) {
      case "editor:open-search":
      case "editor:open-search-replace": {
        const replace = command.id === "editor:open-search-replace";
        if (!options.showSearch || (replace && options.readOnly())) return false;
        if (!checking) options.showSearch(replace);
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
    if (!editorCommands.has(command.id) || options.readOnly()) return false;
    if (command.editorCheckCallback) return !!command.editorCheckCallback(checking, editor, owner);
    if (!command.editorCallback) return false;
    if (!checking) command.editorCallback(editor, owner);
    return true;
  };

  const openPalette = (commands: Record<string, Command>) => {
    if (palette) return;
    const items = Object.values(commands).filter(command => run(command, true));
    palette = new DraftCommandPalette(app, items, id => {
      if (disposed || window.activeWindow !== win) return;
      const command = host.commands?.commands?.[id];
      if (command) { editor.focus(); run(command, false); }
    }, () => { palette = null; });
    palette.setPlaceholder(commands[palettes].name);
    palette.open();
  };

  const route = (event: KeyboardEvent) => {
    if (event.type !== "keydown" || event.isComposing || event.defaultPrevented) return;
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

    const target = event.target as HTMLElement | null;
    const body = target?.closest?.(".cm-content");
    if (!body || !container.contains(body)) {
      if (container.contains(target) && event.key === "Escape") options.escape(event);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === "Enter") return;
    if (event.ctrlKey && !event.altKey && event.key === ";") return;
    const hotkeys = host.hotkeyManager;
    const commands = host.commands?.commands;
    if (commands && typeof hotkeys?.bake === "function") {
      hotkeys.bake();
      const index = hotkeys.bakedHotkeys?.findIndex(binding => matches(binding, context)) ?? -1;
      if (index >= 0) {
        consume();
        const command = commands[hotkeys.bakedIds[index]];
        if (command && (!event.repeat || command.repeatable)) {
          if (command.id === palettes) openPalette(commands);
          else run(command, false);
        }
        return;
      }
    }
    if (event.key === "Escape") options.escape(event);
  };
  routes.set(doc, route);
  return () => {
    disposed = true;
    if (routes.get(doc) === route) routes.delete(doc);
    palette?.close();
  };
}
