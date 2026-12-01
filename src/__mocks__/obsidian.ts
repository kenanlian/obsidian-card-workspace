import { StateField } from "@codemirror/state";

export { AbstractInputSuggest, Scope } from "./obsidian-input-suggest";

/** Tests opt into Live Preview with `editorLivePreviewField.init(() => true)`. */
export const editorLivePreviewField = StateField.define<boolean>({ create: () => false, update: (value) => value });

/** Not callable, so date-format callers keep their "moment unavailable" path. */
export const moment = { localeData: () => ({ firstDayOfWeek: () => 0 }) };

export function requireApiVersion(_version: string): boolean {
  return true;
}

export function debounce<T extends unknown[]>(
  callback: (...args: T) => void,
  timeout = 0,
  resetTimer = false,
): ((...args: T) => void) & { cancel: () => void; run: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queuedArgs: T | null = null;

  const invoke = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (queuedArgs === null) {
      return;
    }
    const args = queuedArgs;
    queuedArgs = null;
    callback(...args);
  };

  const debounced = ((...args: T) => {
    queuedArgs = args;
    if (timer !== null) {
      if (!resetTimer) {
        return;
      }
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      invoke();
    }, timeout);
  }) as ((...args: T) => void) & { cancel: () => void; run: () => void };

  debounced.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    queuedArgs = null;
  };
  debounced.run = invoke;
  return debounced;
}

export function normalizePath(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\/+|\/+$/g, "");
}

export function getFrontMatterInfo(content: string) {
  const match = /^(?:\uFEFF)?---\r?\n[\s\S]*?^(?:---|\.\.\.)(?:\r?\n|$)/m.exec(content);
  return { contentStart: match?.index === 0 ? match[0].length : 0 };
}

// Mock Obsidian module for testing
/** Mirrors the host prompt: mounts into the active document, closes before choosing, and calls onClose on close. */
export class FuzzySuggestModal<T> {
  protected app: any;
  containerEl: HTMLElement | null = null;
  inputEl: HTMLInputElement | null = null;
  resultContainerEl: HTMLElement | null = null;
  placeholder = "";
  instructions: Array<{ command: string; purpose: string }> = [];
  emptyStateText = "No results found.";
  shouldRestoreSelection = true;
  isOpen = false;

  constructor(app: any) {
    this.app = app;
  }

  setTitle(_title: string): void {}
  setPlaceholder(placeholder: string): void { this.placeholder = placeholder; if (this.inputEl) this.inputEl.placeholder = placeholder; }
  setInstructions(instructions: Array<{ command: string; purpose: string }>): void { this.instructions = instructions; }

  getItems(): T[] {
    return [];
  }

  getItemText(_item: T): string {
    return "";
  }

  onChooseItem(_item: T, _evt?: MouseEvent | KeyboardEvent): void {}

  getSuggestions(query: string): Array<{ item: T; match: { score: number; matches: [] } }> {
    const needle = query.toLowerCase();
    return this.getItems().filter((item) => this.getItemText(item).toLowerCase().includes(needle))
      .map((item) => ({ item, match: { score: 0, matches: [] } }));
  }

  renderSuggestion(match: { item: T }, el: HTMLElement): void {
    el.append(this.getItemText(match.item));
  }

  onChooseSuggestion(match: { item: T }, evt: MouseEvent | KeyboardEvent): void {
    this.onChooseItem(match.item, evt);
  }

  selectSuggestion(match: { item: T }, evt: MouseEvent | KeyboardEvent): void {
    this.close();
    this.onChooseSuggestion(match, evt);
  }

  open(): void {
    const doc: Document = (globalThis as { activeDocument?: Document }).activeDocument ?? document;
    this.containerEl = doc.createElement("div");
    this.containerEl.className = "modal-container";
    this.inputEl = doc.createElement("input");
    this.inputEl.className = "prompt-input";
    this.inputEl.placeholder = this.placeholder;
    this.resultContainerEl = doc.createElement("div");
    this.resultContainerEl.className = "prompt-results";
    this.containerEl.append(this.inputEl, this.resultContainerEl);
    this.inputEl.addEventListener("input", () => this.updateSuggestions());
    doc.body.append(this.containerEl);
    this.isOpen = true;
    this.onOpen();
    this.updateSuggestions();
  }

  updateSuggestions(): void {
    const results = this.resultContainerEl!;
    results.replaceChildren();
    const suggestions = this.getSuggestions(this.inputEl!.value);
    if (!suggestions.length) {
      const empty = results.ownerDocument.createElement("div");
      empty.className = "suggestion-empty";
      empty.textContent = this.emptyStateText;
      results.append(empty);
    }
    for (const suggestion of suggestions) {
      const row = results.ownerDocument.createElement("div");
      row.className = "suggestion-item";
      results.append(row);
      this.renderSuggestion(suggestion, row);
      row.addEventListener("click", (evt) => this.selectSuggestion(suggestion, evt));
    }
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.containerEl?.remove();
    this.onClose();
  }

  onOpen(): void {}
  onClose(): void {}
}

export class TFolder {
  path: string = "";
  name: string = "";
  children: any[] = [];
}

export class App {
  vault: any = null;
}

export class Modal {
  protected app: any;
  contentEl: HTMLDivElement;

  constructor(app: any) {
    this.app = app;
    this.contentEl = document.createElement("div");
  }

  setTitle(_title: string): this {
    return this;
  }

  open(): void {
    return;
  }

  close(): void {
    return;
  }
}

export class ConfirmationModal extends Modal {
  addClass(_cls: string): this {
    return this;
  }

  setContent(_content: string): this {
    return this;
  }

  addButton(_configure: (button: unknown) => unknown): this {
    return this;
  }

  addCancelButton(_text?: string): this {
    return this;
  }
}

export class Vault {
  getRoot(): TFolder {
    return new TFolder();
  }
}

export const Platform = {
  isDesktopApp: true,
  isMacOS: false,
  isWin: false,
};

export function getIconIds(): string[] { return ["file", "file-text", "folder", "house", "tag", "box", "star", "list", "dot", "file-plus-2", "links-coming-in", "links-going-out", "heart", "sun", "moon"]; }
export function getIcon(icon: string): SVGSVGElement | null {
  if (icon === "missing-icon") return null;
  return typeof document === "undefined" ? {} as SVGSVGElement : document.createElementNS("http://www.w3.org/2000/svg", "svg");
}
export function setIcon(el: Element, icon: string): void {
  el.setAttribute("data-icon", icon);
}

export interface ObsidianMockMenuItem {
  title: string | DocumentFragment;
  icon: string | null;
  disabled: boolean;
  checked: boolean;
  onClick: ((event: MouseEvent | KeyboardEvent) => unknown) | null;
  classNames: Set<string>;
}

export interface ObsidianMockMenuPosition {
  x: number;
  y: number;
  overlap?: boolean;
}

interface ObsidianMockMenuDom {
  classList: { add: (token: string) => void };
  querySelectorAll: (selectors: string) => Array<{
    classList: { add: (token: string) => void };
    querySelector: (selectors: string) => { textContent: string } | null;
  }>;
}

const obsidianMenuInstances: ObsidianMockMenu[] = [];

/** Menu items built by code under test; mirrors the chainable MenuItem API the builder uses. */
class ObsidianMockMenuItemApi {
  constructor(private readonly record: ObsidianMockMenuItem) {}

  setTitle(title: string | DocumentFragment): this {
    this.record.title = title;
    return this;
  }

  setIcon(icon: string | null): this {
    this.record.icon = icon;
    return this;
  }

  setChecked(checked: boolean): this {
    this.record.checked = checked;
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.record.disabled = disabled;
    return this;
  }

  onClick(callback: (event: MouseEvent | KeyboardEvent) => unknown): this {
    this.record.onClick = callback;
    return this;
  }
}

/** Minimal Menu stand-in: records items, separators, and shown positions for assertions. */
export class ObsidianMockMenu {
  useNativeMenu = true;
  readonly items: ObsidianMockMenuItem[] = [];
  separators = 0;
  readonly positions: ObsidianMockMenuPosition[] = [];
  readonly classNames = new Set<string>(["menu"]);
  readonly dom: ObsidianMockMenuDom;

  constructor() {
    obsidianMenuInstances.push(this);
    this.dom = {
      classList: {
        add: (token: string) => {
          this.classNames.add(token);
        },
      },
      querySelectorAll: (selectors: string) => {
        if (selectors !== ".menu-item") {
          return [];
        }
        return this.items.map((item) => ({
          classList: {
            add: (token: string) => {
              item.classNames.add(token);
            },
          },
          querySelector: (itemSelectors: string) => itemSelectors === ".menu-item-title"
            ? { textContent: typeof item.title === "string" ? item.title : item.title.textContent ?? "" }
            : null,
        }));
      },
    };
  }

  setUseNativeMenu(useNativeMenu: boolean): this {
    this.useNativeMenu = useNativeMenu;
    return this;
  }

  addItem(configure: (item: ObsidianMockMenuItemApi) => unknown): this {
    const record: ObsidianMockMenuItem = {
      title: "",
      icon: null,
      disabled: false,
      checked: false,
      onClick: null,
      classNames: new Set<string>(["menu-item"]),
    };
    this.items.push(record);
    configure(new ObsidianMockMenuItemApi(record));
    return this;
  }

  addSeparator(): this {
    this.separators += 1;
    return this;
  }

  showAtPosition(position: ObsidianMockMenuPosition): this {
    this.positions.push(position);
    return this;
  }

  showAtMouseEvent(event: { clientX: number; clientY: number }): this {
    this.positions.push({ x: event.clientX, y: event.clientY });
    return this;
  }

  hide(): this {
    return this;
  }

  onHide(_callback: () => unknown): this {
    return this;
  }
}

// The shared mock exports Menu under the runtime name plugins import.
export { ObsidianMockMenu as Menu };

export function getObsidianMenuInstances(): ObsidianMockMenu[] {
  return [...obsidianMenuInstances];
}

export function resetObsidianMenuInstances(): void {
  obsidianMenuInstances.length = 0;
}


export function addIcon(_name: string, _svgContent: string): void {
}
export function setTooltip(el: Element, tooltip: string, _options?: unknown): void {
  el.setAttribute("data-tooltip", tooltip);
}

export function getAllTags(cache: { tags?: Array<{ tag: string }> } | null): string[] {
  return cache?.tags?.map((entry) => entry.tag) ?? [];
}

export class TFile {
  path = "";
  stat = { mtime: 0, ctime: 0, size: 0 };
}
