import { resolveRuntimeCapabilities } from "../runtime/capabilities";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, tick, unmount } from "svelte";
import { attachSearchHistorySuggest, type SearchHistorySuggestOptions } from "./search-history-suggest";
import { recordSearchHistory, deleteSearchHistory } from "../search-history";
import type { SearchHistoryCommand, SearchQueryResetSource } from "./types";
import { DEFAULT_GROUP_SPEC } from "../card-grouping-settings";
import { getUiStrings } from "../i18n";
import {
  getObsidianMenuInstances,
  resetObsidianMenuInstances,
} from "../__mocks__/obsidian";
import { defaultNavSectionOrder } from "../navigation-section-order";
import FolderCardPanel from "./FolderCardPanel.svelte";
import { createPanelModel, type PanelModelState } from "./panel-model";
import * as rowProjection from "./row-projection";
import * as virtualLayout from "./virtual-layout";
import { projectNavigation } from "./navigation-projection";
import type { CardGroupSegment } from "./card-grouping";
import type { CardFileKind } from "./file-kind";
import type { HydrateViewportRequest } from "./hydration-request";
import type { NoteCardRecord, TaskCardRecord } from "./types";

/** Mirrors the panel's own constant; the stub layout never measures a row. */
const ESTIMATED_ROW_HEIGHT = 232;

class ResizeObserverStub {
  static instances: ResizeObserverStub[] = [];
  private nodes: Element[] = [];

  constructor(private readonly callback: ResizeObserverCallback) {
    ResizeObserverStub.instances.push(this);
  }

  observe(node: Element): void {
    this.nodes.push(node);
  }

  disconnect(): void {
    this.nodes = [];
  }

  static reset(): void {
    ResizeObserverStub.instances = [];
  }

  static trigger(): void {
    for (const observer of ResizeObserverStub.instances) {
      observer.callback(observer.nodes.map((target) => ({ target }) as ResizeObserverEntry), observer as never);
    }
  }
}

function createCard(path: string, title: string, fileKind: CardFileKind = "markdown"): NoteCardRecord {
  return {
    file: {} as never,
    fileKind,
    path,
    title,
    ctime: new Date("2024-01-02T10:00:00Z").getTime(),
    mtime: new Date("2024-02-03T12:00:00Z").getTime(),
    excerpt: "excerpt",
    previewHtml: "<p>Preview text</p>",
    previewMode: "text",
    hydrated: true,
    taskSummary: null,
  };
}

function createSegment(
  key: string,
  label: string,
  startIndex: number,
  count: number,
  collapsed = false,
): CardGroupSegment {
  return {
    key,
    label,
    detail: "",
    header: { kind: "text", text: label },
    count,
    visibleCount: collapsed ? 0 : count,
    startIndex,
    collapsed,
    isMissingBucket: false,
  };
}

function groupDimensionOf(header: HTMLElement): string | null | undefined {
  return header.querySelector(".fce-card-group-dimension")?.textContent;
}

function groupValuesOf(header: HTMLElement): (string | null)[] {
  return Array.from(header.querySelectorAll(".fce-card-group-value")).map((value) => value.textContent);
}

function createInitialPanelState(): PanelModelState {
  return {
    strings: getUiStrings("en"),
    scope: {
      displayPath: "notes",
      includeSubfolders: true,
      activeBoxId: null,
      activeBoxName: null,
      boxExcludedCount: 0,
      emptyStateMessage: "No supported files found in this folder.",
      sourceIdentity: "folder:notes:true",
      browseTagFilterEnabled: true,
      browsePropertyFilterEnabled: true,
      supportsIncludeSubfolders: true,
      supportsBoxRuleSeeding: true,
    },
    cards: {
      records: [],
      searchMatchCountsByPath: {},
      selectedPath: null,
      loading: false,
      generation: 0,
      sequenceRevision: 0,
      hydrationRevision: 0,
      groupSegments: [],
      groupRevision: 0,
      extentCount: 0,
    },
    search: { history: [], query: "", committedQuery: "", status: "idle", focusToken: 0 },
    projection: {
      sortField: "mtime",
      sortDirection: "desc",
      availableTags: [],
      tagCounts: {},
      activeFilterTags: [],
      pinnedPaths: [],
      group: { ...DEFAULT_GROUP_SPEC },
      availableGroupDimensions: ["none", "folder", "tag", "task"],
      groupSegmentCount: 0,
      metadataStatus: "ready",
    },
    bulk: {
      bulkMode: false,
      selectedPaths: [],
      selectedCount: 0,
      bulkAnchorPath: null,
      canBulkSelectAll: false,
      canBulkClearSelection: false,
      canBulkMoveSelected: false,
      canBulkEditTagsSelected: false,
      canBulkEditPropertiesSelected: false,
      canBulkDeleteSelected: false,
      canBulkMergeSelected: false,
    },
    nav: {
      folderTree: [],
      favorites: [],
      boxSummaries: [],
      paneWidth: 240,
      layoutMode: "dual",
      visible: true,
      sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
      showItemCounts: false,
      tooltipSide: "right",
      propertyFilterCount: 0,
      projection: { normalizedQuery: "", querying: false, sections: [], rows: [], noResults: false },
      query: "",
      focusId: null,
      focusRequest: null,
      revealRequest: null,
    },
    images: { byPath: {}, requestVersion: 0 },
    appearance: { cardCornerRadius: "compact", previewLines: 5, searchPreviewSnippetCount: 2 },
  };
}

/** A navigation projection whose Properties section owns the header action slot. */
function propertiesNavProjection() {
  return projectNavigation({
    query: "",
    scope: { kind: "folder", path: "notes", includeSubfolders: true },
    activeTags: [],
    selectedPath: null,
    favorites: [],
    folders: [],
    tags: [],
    boxes: [],
    tagCounts: {},
    includeSubfolders: true,
    tagsDisabled: false, propertiesDisabled: false,
    sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
    sectionOrder: defaultNavSectionOrder(),
    sectionLabels: {
      favorites: { label: "Favorites", emptyLabel: "No favorites yet" },
      folders: { label: "Folders", emptyLabel: null },
      tags: { label: "Tags", emptyLabel: null },
      properties: { label: "Properties", emptyLabel: "No properties selected — choose which properties to show" },
      boxes: { label: "Card boxes", emptyLabel: "No card boxes yet" },
      links: { label: "Links", emptyLabel: null },
    },
    rootFolderLabel: "Root /",
    linksLeafLabels: { backlinks: "Backlinks", outgoing: "Outgoing links" },
    linksDisabled: true,
    expansion: {
      folders: { manual: [], reveal: [], query: [], suppressed: [] },
      tags: { manual: [], reveal: [], query: [], suppressed: [] },
      queryCollapsedSections: [],
    },
    properties: [],
    propertyClauses: [],
  });
}

describe("FolderCardPanel.svelte", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    ResizeObserverStub.reset();
    resetObsidianMenuInstances();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
    (globalThis as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver =
      ResizeObserverStub as never;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
  });

  it("keeps internal card drops available when native and editor drags are unavailable", async () => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState(); state.capabilities = resolveRuntimeCapabilities(false);
    state.cards.records = [createCard("notes/a.md", "A")];
    const onCardDragStart = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel: createPanelModel(state), onCardDragStart } });
    await tick(); const card = target.querySelector<HTMLElement>(".fce-card")!;
    expect(card.draggable).toBe(true);
    const event = new Event("dragstart", { bubbles: true });
    const transfer = { setData: vi.fn(), setDragImage: vi.fn() };
    Object.defineProperty(event, "dataTransfer", { value: transfer }); card.dispatchEvent(event);
    expect(onCardDragStart).not.toHaveBeenCalled();
    expect(transfer.setData).toHaveBeenCalledExactlyOnceWith("application/x-card-workspace-cards", JSON.stringify(["notes/a.md"]));
    await unmount(component);
  });

  it("cancels an active touch gesture as soon as precommit scope loading starts", async () => {
    vi.useFakeTimers();
    const target = document.createElement("div"); document.body.append(target);
    const state = createInitialPanelState(); state.cards.records = [createCard("notes/a.md", "A")];
    const model = createPanelModel(state), onBeginCardDrag = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel: model, onBeginCardDrag } });
    await tick();
    const card = target.querySelector<HTMLElement>(".fce-card")!;
    const event = new Event("touchstart", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: [{ identifier: 1, clientX: 30, clientY: 50 }] });
    card.dispatchEvent(event); vi.advanceTimersByTime(500); await tick();
    expect(onBeginCardDrag).toHaveBeenCalledExactlyOnceWith(["notes/a.md"]);
    expect(document.body.querySelector(".fce-touch-drag-ghost")).not.toBeNull();
    model.mutate((draft) => { draft.cards = { ...draft.cards, loading: true }; }); await tick();
    expect(document.body.querySelector(".fce-touch-drag-ghost")).toBeNull();
    await unmount(component); vi.useRealTimers();
  });

  it("preserves the primary native file while freezing selected internal cards", async () => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState(); state.capabilities = resolveRuntimeCapabilities(true);
    state.cards.records = [createCard("notes/a.md", "A"), createCard("notes/b.md", "B")];
    state.bulk = { ...state.bulk, bulkMode: true, selectedPaths: ["notes/a.md", "notes/b.md"], selectedCount: 2 };
    const finish = vi.fn();
    const onCardDragStart = vi.fn(() => finish), onBeginCardDrag = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel: createPanelModel(state), onCardDragStart,
      onBeginCardDrag, resolveCardDragPaths: () => ["notes/a.md", "notes/b.md"] } });
    await tick();
    const card = target.querySelector<HTMLElement>(".fce-card")!;
    const event = new Event("dragstart", { bubbles: true });
    const transfer = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "none" };
    Object.defineProperty(event, "dataTransfer", { value: transfer });
    card.dispatchEvent(event);
    expect(onCardDragStart).toHaveBeenCalledExactlyOnceWith({ path: "notes/a.md", event });
    expect(transfer.effectAllowed).toBe("all");
    expect(onBeginCardDrag).toHaveBeenCalledExactlyOnceWith(["notes/a.md", "notes/b.md"]);
    expect(document.body.querySelector(".fce-card-drag-count")?.textContent).toBe("2");
    await unmount(component);
    expect(finish).toHaveBeenCalledOnce();
  });

  async function historyHarness(history: string[], query = "", language: "en" | "zh" = "en") {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState(); state.strings = getUiStrings(language);
    state.search = { ...state.search, history, query, focusToken: 1 };
    const panelModel = createPanelModel(state);
    const commands: SearchHistoryCommand[] = [];
    const resets: SearchQueryResetSource[] = [];
    const component = mount(FolderCardPanel, { target, props: {
      panelModel,
      attachSearchHistorySuggest: (input: HTMLInputElement, options: SearchHistorySuggestOptions) => attachSearchHistorySuggest({} as never, input, options),
      onSearchQueryChange: ({ query }: { query: string }) => panelModel.mutate((draft) => {
        draft.search = { ...draft.search, query };
      }),
      onSearchQueryReset: ({ source }: { source: SearchQueryResetSource }) => {
        resets.push(source); panelModel.mutate((draft) => { draft.search = { ...draft.search, query: "" }; });
      },
      onSearchHistoryCommand: (command: SearchHistoryCommand) => {
        commands.push(command);
        panelModel.mutate((draft) => {
          const search = draft.search;
          if (command.command === "select") draft.search = { ...search, query: command.query, history: recordSearchHistory(search.history, command.query) };
          if (command.command === "delete") draft.search = { ...search, history: deleteSearchHistory(search.history, command.query) };
          if (command.command === "clear") draft.search = { ...search, history: [] };
        });
      },
    } });
    await tick(); await tick();
    const input = target.querySelector<HTMLInputElement>(".fce-search-input")!;
    const key = async (key: string, isComposing = false) => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, isComposing, bubbles: true, cancelable: true })); await tick();
    };
    const type = async (value: string) => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); await tick(); };
    return { component, target, panelModel, commands, resets, input, key, type, popup: () => document.getElementById(`${input.id}-history`) };
  }

  it("navigates history without changing input, handles IME, selects with Enter and reopens after Esc", async () => {
    const h = await historyHarness(["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta"]);
    try {
      expect(h.popup()!.querySelectorAll(".fce-search-suggestion")).toHaveLength(6);
      expect(h.input.getAttribute("aria-activedescendant")).not.toBeNull();
      await h.key("ArrowDown", true); await h.key("Enter", true);
      expect(h.commands).toEqual([]);
      h.input.dispatchEvent(new Event("compositionstart", { bubbles: true }));
      await h.key("ArrowDown"); await h.key("Enter");
      expect(h.commands).toEqual([]);
      h.input.dispatchEvent(new Event("compositionend", { bubbles: true }));
      await h.key("End"); await h.key("ArrowUp");
      expect(h.input.value).toBe("");
      const active = document.getElementById(h.input.getAttribute("aria-activedescendant")!);
      expect(active?.textContent).toBe("zeta");
      await h.key("Home"); await h.key("Enter");
      expect(h.commands).toEqual([{ command: "select", query: "alpha" }]);
      expect(h.input.value).toBe("alpha");
      expect(document.activeElement).toBe(h.input);
      expect(h.popup()).toBeNull();
      await h.type("bet");
      expect(h.popup()?.querySelector(".fce-search-suggestion")?.textContent).toBe("beta");
      await h.key("Escape");
      expect(h.input.value).toBe("bet");
      expect(h.popup()).toBeNull();
      await h.type("beta");
      expect(h.input.getAttribute("aria-expanded")).toBe("true");
      await h.key("Enter");
      expect(h.commands.at(-1)).toEqual({ command: "select", query: "beta" });
      await h.key("Enter");
      expect(h.commands.at(-1)).toEqual({ command: "record", source: "enter" });
    } finally { await unmount(h.component); }
  });

  it("keeps focus inside the search region for management and never saves a fragment on suggestion click", async () => {
    const h = await historyHarness(["alpha", "alphabet"], "alp");
    try {
      const suggestion = h.popup()!.querySelector<HTMLElement>(".fce-search-suggestion")!;
      const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true }); suggestion.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
      suggestion.click(); await tick();
      expect(h.commands).toEqual([{ command: "select", query: "alpha" }]);
      expect(h.input.value).toBe("alpha");
      await h.type("alp"); await h.key("ArrowDown");
      const remove = h.popup()!.querySelector<HTMLButtonElement>(".fce-search-history-delete")!;
      expect(remove.tabIndex).toBe(0); remove.focus();
      expect(h.commands).toHaveLength(1);
      remove.click(); await tick();
      expect(h.commands.at(-1)).toEqual({ command: "delete", query: "alpha" });
      expect(h.input.value).toBe("alp");
      expect(h.input.getAttribute("aria-activedescendant")).not.toBeNull();
      expect(document.activeElement).toBe(h.input);
      const clear = h.popup()!.querySelector<HTMLElement>(".fce-search-history-clear")!;
      clear.click(); await tick();
      expect(h.commands.at(-1)).toEqual({ command: "clear" });
      expect(h.input.value).toBe("alp");
      expect(h.popup()).toBeNull();
      const outside = document.createElement("button"); document.body.appendChild(outside); outside.focus();
      expect(h.commands.at(-1)).toEqual({ command: "record", source: "blur" });
    } finally { await unmount(h.component); }
  });

  it.each(["en", "zh"] as const)("hides unmatched history, reopens matching suggestions and collapses through reset in %s", async (language) => {
    const h = await historyHarness(["alpha"], "missing", language);
    try {
      expect(h.popup()).toBeNull();
      expect(h.input.getAttribute("aria-expanded")).toBe("false");
      expect(h.input.value).toBe("missing");
      await h.type("alp");
      expect(h.popup()?.querySelector(".fce-search-suggestion")?.textContent).toBe("alpha");
      expect(h.popup()?.querySelector(".fce-search-history-clear")?.textContent).toBe(language === "en" ? "Clear history" : "清空历史");
      await h.type("missing again");
      expect(h.popup()).toBeNull();
      expect(h.input.getAttribute("aria-controls")).toBeNull();
      h.target.querySelector<HTMLButtonElement>(".fce-search-clear")!.click(); await tick();
      expect(h.resets).toEqual(["clear-button"]);
      expect(h.commands).toEqual([]);
      expect(h.input.value).toBe("");
      const toggle = h.target.querySelector<HTMLButtonElement>(`button[aria-label="${getUiStrings(language).toolbar.actions.toggleSearch}"]`)!;
      h.input.dispatchEvent(new Event("compositionstart", { bubbles: true }));
      toggle.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); toggle.click(); await tick();
      expect(h.resets).toEqual(["clear-button", "collapse"]);
      expect(h.target.querySelector(".fce-search-input")).toBeNull();
      toggle.click(); await tick(); await tick();
      expect(h.target.querySelector<HTMLInputElement>(".fce-search-input")!.value).toBe("");
      const reopened = h.target.querySelector<HTMLInputElement>(".fce-search-input")!;
      reopened.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); await tick();
      expect(reopened.getAttribute("aria-activedescendant")).not.toBeNull();
    } finally { await unmount(h.component); }
  });

  it("hides an empty collection and uses independent ARIA IDs across view instances", async () => {
    const a = await historyHarness([]), b = await historyHarness(["alpha"], "a");
    try {
      expect(a.popup()).toBeNull();
      expect(a.input.id).not.toBe(b.input.id);
      expect(b.input.getAttribute("aria-controls")).toBe(b.popup()?.id);
      b.panelModel.mutate((draft) => { draft.search = { ...draft.search, history: ["another"] }; }); await tick();
      expect(b.popup()?.querySelector(".fce-search-suggestion")?.textContent).toBe("another");
      expect(b.input.value).toBe("a"); expect(a.input.value).toBe("");
    } finally { await unmount(a.component); await unmount(b.component); }
  });

  it("supports keyboard deletion and clearing without selecting or recording the draft", async () => {
    const h = await historyHarness(["alpha", "alphabet"], "alp");
    try {
      const remove = h.popup()!.querySelector<HTMLButtonElement>(".fce-search-history-delete")!;
      remove.focus();
      remove.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await tick();
      expect(h.commands).toEqual([{ command: "delete", query: "alpha" }]);
      expect(h.input.value).toBe("alp");
      expect(document.activeElement).toBe(h.input);
      await h.key("End"); await h.key("Enter");
      expect(h.commands).toEqual([{ command: "delete", query: "alpha" }, { command: "clear" }]);
      expect(h.input.value).toBe("alp");
      expect(h.popup()).toBeNull();
    } finally { await unmount(h.component); }
  });

  it("keeps native selection when a search-status publication copies unchanged history", async () => {
    const h = await historyHarness(["alpha", "alphabet"], "alp");
    try {
      await h.key("ArrowDown");
      const selected = h.input.getAttribute("aria-activedescendant");
      h.panelModel.mutate((draft) => {
        draft.search = { ...draft.search, status: "building", history: [...draft.search.history] };
      });
      await tick();
      expect(h.input.getAttribute("aria-activedescendant")).toBe(selected);
      await h.key("Enter");
      expect(h.commands).toEqual([{ command: "select", query: "alphabet" }]);
    } finally { await unmount(h.component); }
  });

  it("keeps dismissed history closed on shared updates and disposes the body popup on unmount", async () => {
    const h = await historyHarness(["alpha"], "alp");
    await h.key("Escape");
    h.panelModel.mutate((draft) => { draft.search = { ...draft.search, history: ["alphabet"] }; });
    await tick();
    expect(h.popup()).toBeNull();
    await h.type("alph");
    const staleRow = h.popup()!.querySelector<HTMLElement>(".fce-search-suggestion")!;
    await unmount(h.component);
    expect(h.popup()).toBeNull();
    staleRow.click();
    h.input.dispatchEvent(new FocusEvent("focus"));
    h.input.dispatchEvent(new Event("input"));
    expect(h.commands).toEqual([]);
    expect(h.popup()).toBeNull();
  });

  it("returns focus to the draft when Escape dismisses a focused history action", async () => {
    const h = await historyHarness(["alpha"], "alp");
    try {
      const remove = h.popup()!.querySelector<HTMLButtonElement>(".fce-search-history-delete")!;
      remove.focus();
      remove.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      await tick();
      expect(document.activeElement).toBe(h.input);
      expect(h.input.value).toBe("alp");
      expect(h.popup()).toBeNull();
      expect(h.commands).toEqual([]);
    } finally { await unmount(h.component); }
  });

  it("measures pending rows, reports real visible bounds and shrinks after hydration", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState(); state.search = { ...state.search, query: "needle", committedQuery: "needle" };
    state.cards.records = Array.from({ length: 40 }, (_, index) => {
      const card = createCard(`pending/${index}.md`, `Pending ${index}`);
      return { ...card, hydrated: false, searchPreview: { query: "needle", revision: 1, mtime: card.mtime,
        previewLines: 5, snippetLimit: 2, status: "pending" as const, expectedSnippetCount: 2, snippets: [] } };
    });
    let rowHeight = 100;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
      const height = this.classList.contains("fce-wall-row") ? rowHeight : 0;
      return { height, width: 600, left: 0, right: 600, top: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) };
    });
    const model = createPanelModel(state), onHydrateViewport = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel: model, onHydrateViewport } });
    await tick(); await new Promise(resolve => setTimeout(resolve, 25)); await tick();
    let request = onHydrateViewport.mock.calls.at(-1)![0];
    expect(request.visibleStart).toBe(0); expect(request.visibleEnd).toBe(3);
    expect(request.end).toBeGreaterThan(request.visibleEnd);
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 100; list.dispatchEvent(new Event("scroll")); await tick();
    request = onHydrateViewport.mock.calls.at(-1)![0];
    expect(request.visibleStart).toBe(1); expect(request.visibleEnd).toBe(4);
    rowHeight = 50;
    model.mutate(draft => { draft.cards = { ...draft.cards, records: draft.cards.records.map(card => ({ ...card,
      hydrated: true, searchPreview: { ...card.searchPreview!, status: "title-only", expectedSnippetCount: undefined } })) }; });
    await tick(); ResizeObserverStub.trigger(); await new Promise(resolve => setTimeout(resolve, 25)); await tick();
    request = onHydrateViewport.mock.calls.at(-1)![0];
    expect(request.visibleEnd - request.visibleStart).toBeGreaterThan(3);
    expect(target.querySelector(".fce-search-pending")).toBeNull();
    await unmount(component);
  });

  it("anchors asynchronous snippet commands to the selected card and releases the interaction after measurement", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ font: "", measureText: (text: string) => ({ width: text.length * 7 }) } as unknown as CanvasRenderingContext2D);
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState(); state.search = { ...state.search, query: "needle", committedQuery: "needle" };
    state.cards.records = Array.from({ length: 40 }, (_, index) => {
      const card = createCard(`search/${index}.md`, `Search ${index}`);
      return { ...card, searchPreview: { query: "needle", revision: 1, mtime: card.mtime, previewLines: 5, snippetLimit: 2,
        status: "hits" as const, totalSnippets: 45, snippets: [{ id: `snippet-${index}`, text: "needle", highlights: [{ start: 0, end: 6 }], location: { from: { line: 0, ch: 0 }, to: { line: 0, ch: 6 }, offset: 0, text: "needle", before: "", after: "" } }] } };
    });
    let precedingHeight = ESTIMATED_ROW_HEIGHT;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
      const height = this.classList.contains("fce-wall-row")
        ? this.querySelector("h4")?.textContent === "Search 3" ? precedingHeight : ESTIMATED_ROW_HEIGHT : 0;
      return { height, width: 600, left: 0, right: 600, top: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) };
    });
    const model = createPanelModel(state), onSearchSnippetsCommand = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel: model, onSearchSnippetsCommand } });
    await tick(); await new Promise(resolve => setTimeout(resolve, 25)); await tick();
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 700; list.dispatchEvent(new Event("scroll")); await tick();
    const selected = Array.from(target.querySelectorAll<HTMLElement>(".fce-card")).find(card => card.querySelector("h4")?.textContent === "Search 4")!;
    selected.querySelector<HTMLButtonElement>(".fce-search-snippets-toggle")!.click();
    expect(onSearchSnippetsCommand).toHaveBeenCalledExactlyOnceWith({ path: "search/4.md", command: "expand" });
    // A later host publication changes the preceding visible row while the selected card appends.
    await new Promise(resolve => setTimeout(resolve, 1)); precedingHeight += 200;
    model.mutate(draft => { draft.cards = { ...draft.cards, records: draft.cards.records.map((card, index) => index !== 4 ? card : {
      ...card, searchPreview: { ...card.searchPreview!, expanded: true, requestedSnippetCount: 22,
        snippets: Array.from({ length: 22 }, (_, snippet) => ({ ...card.searchPreview!.snippets[0], id: `expanded-${snippet}` })) },
    }) }; });
    await tick(); ResizeObserverStub.trigger(); await new Promise(resolve => setTimeout(resolve, 25)); await tick();
    expect(list.scrollTop).toBe(900);
    // Subsequent automatic geometry changes use the viewport anchor again.
    precedingHeight += 100; ResizeObserverStub.trigger(); await new Promise(resolve => setTimeout(resolve, 25)); await tick();
    expect(list.scrollTop).toBe(900);
    await unmount(component);
  });

  it("retains the viewport anchor when a reference list above it expands", async () => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState();
    state.cards.records = Array.from({ length: 40 }, (_, index) => createCard(`flat/${index}.md`, `Flat ${index}`));
    const panelModel = createPanelModel(state);
    let firstRowHeight = ESTIMATED_ROW_HEIGHT;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
      const height = this.classList.contains("fce-wall-row")
        ? this.querySelector("h4")?.textContent === "Flat 0" ? firstRowHeight : ESTIMATED_ROW_HEIGHT : 0;
      return { height, width: 600, left: 0, right: 600, top: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) };
    });
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();
    await new Promise((resolve) => setTimeout(resolve, 25)); await tick();
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 700; list.dispatchEvent(new Event("scroll")); await tick();
    firstRowHeight += 300;
    panelModel.mutate((draft) => {
      draft.cards = { ...draft.cards, records: draft.cards.records.map((card, index) => index !== 0 ? card : { ...card,
        referenceCount: 5, linkPreview: { direction: "backlinks", expanded: true, status: "ready", sourcePath: card.path,
          sourceMtime: 1, sourceRevision: 0, contextKey: "context", totalSnippets: 5,
          snippets: Array.from({ length: 5 }, (_, reference) => ({ id: `reference-${reference}`, text: `Context ${reference}`, html: `<p>Context ${reference}</p>`, mode: "text" as const,
            referenceCount: 1, location: { line: reference, identity: `${reference}` } })),
        },
      }) };
    });
    await tick(); ResizeObserverStub.trigger();
    await new Promise((resolve) => setTimeout(resolve, 25)); await tick();
    expect(list.scrollTop).toBe(1000);
    expect(target.querySelectorAll(".fce-reference-snippet")).toHaveLength(5);
    await unmount(component);
  });

  it.each(["right", "inline"] as const)("preserves the leading row at a padded boundary when switching from %s images", async (mode) => {
    const target = document.createElement("div"); document.body.appendChild(target);
    target.innerHTML = "<style>.fce-list { padding-top: 12px; }</style>";
    const state = createInitialPanelState();
    state.cards.records = Array.from({ length: 100 }, (_, index) => createCard(`notes/${index}.md`, `${index}`));
    state.appearance = { ...state.appearance, cardImageMode: mode };
    const panelModel = createPanelModel(state);
    let rowHeight = ESTIMATED_ROW_HEIGHT;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
      const height = this.classList.contains("fce-wall-row") ? rowHeight : 0;
      return { height, width: 600, left: 0, right: 600, top: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) };
    });
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick(); await new Promise((resolve) => setTimeout(resolve, 25)); await tick();
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    // Row 3 starts at 708px including padding, so row 2 still intersects the top.
    list.scrollTop = 702; list.dispatchEvent(new Event("scroll")); await tick();
    const delta = mode === "right" ? 100 : -100;
    rowHeight += delta;
    panelModel.mutate((draft) => { draft.appearance = { ...draft.appearance, cardImageMode: mode === "right" ? "inline" : "right" }; });
    await tick(); ResizeObserverStub.trigger();
    await new Promise((resolve) => setTimeout(resolve, 25)); await tick();
    expect(list.scrollTop).toBe(702 + 2 * delta);
    await unmount(component);
  });

  it("limits image demand to visible rows plus one while text uses five rows", async () => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState();
    state.cards.records = Array.from({ length: 100 }, (_, i) => createCard(`notes/${i}.md`, `${i}`));
    state.appearance = { ...state.appearance, cardImageMode: "right" };
    const panelModel = createPanelModel(state), onImageViewport = vi.fn(), onHydrateViewport = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel, onImageViewport, onHydrateViewport } });
    await tick();
    expect(onImageViewport).toHaveBeenCalled();
    expect(onImageViewport.mock.calls.at(-1)![0].paths.length).toBeLessThan(onHydrateViewport.mock.calls.at(-1)![0].paths.length);
    const cards = panelModel.getState().cards, nav = panelModel.getState().nav;
    panelModel.mutate((draft) => { draft.images = { byPath: { "notes/0.md": { status: "loading" } }, requestVersion: 0 }; });
    await tick(); expect(panelModel.getState().cards).toBe(cards); expect(panelModel.getState().nav).toBe(nav);
    const requests = onImageViewport.mock.calls.length;
    panelModel.mutate((draft) => { draft.appearance = { ...draft.appearance, cardImageFit: "contain" }; });
    await tick(); expect(onImageViewport).toHaveBeenCalledTimes(requests);
    panelModel.mutate((draft) => { draft.appearance = { ...draft.appearance, previewLines: 0 }; });
    await tick(); expect(target.querySelector(".fce-card-image")).not.toBeNull();
    expect(onImageViewport.mock.calls.at(-1)![0].paths).toContain("notes/0.md");
    panelModel.mutate((draft) => { draft.appearance = { ...draft.appearance, previewLines: 5 }; });
    await tick();
    expect(target.querySelector(".fce-card-image")).not.toBeNull();
    await unmount(component);
  });

  it.each(["right", "inline"] as const)("uses the full card for search context in %s image mode", async (cardImageMode) => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const target = document.createElement("div");
    document.body.appendChild(target);
    const state = createInitialPanelState();
    const note = createCard("notes/note.md", "Note");
    const diagram = { ...createCard("notes/needle.canvas", "needle"), fileKind: "canvas" as const };
    state.cards.records = [note, diagram];
    state.appearance = { ...state.appearance, cardImageMode };
    state.images = { byPath: { [note.path]: { status: "ready", url: "blob:thumbnail" } }, requestVersion: 0 };
    const onImageViewport = vi.fn();
    const resolveImagePlaceholder = vi.fn(() => ({ status: "loading" as const }));
    const panelModel = createPanelModel(state);
    const component = mount(FolderCardPanel, { target, props: { panelModel, onImageViewport, resolveImagePlaceholder } });
    await tick();
    expect(target.querySelectorAll(".fce-card-image")).toHaveLength(2);
    panelModel.mutate((draft) => { draft.search = { ...draft.search, query: "needle" }; });
    await tick();
    expect(target.querySelectorAll(".fce-card-image")).toHaveLength(2);

    resolveImagePlaceholder.mockClear();
    panelModel.mutate((draft) => {
      draft.search = { ...draft.search, committedQuery: "needle" };
      draft.cards = { ...draft.cards, records: [{ ...note, searchPreview: {
        query: "needle", revision: 1, mtime: note.mtime, previewLines: 5, snippetLimit: 2, status: "hits",
        snippets: [{
          id: "match", text: "A needle in context", highlights: [{ start: 2, end: 8 }],
          location: { from: { line: 0, ch: 2 }, to: { line: 0, ch: 8 }, offset: 2, text: "needle", before: "A ", after: " in context" },
        }],
      } }, diagram] };
    });
    await tick();
    expect(target.querySelector(".fce-card-image, .has-right-image")).toBeNull();
    expect(target.querySelector(".fce-search-snippet mark")?.textContent).toBe("needle");
    expect(resolveImagePlaceholder).not.toHaveBeenCalled();
    expect(onImageViewport).toHaveBeenLastCalledWith(expect.objectContaining({ paths: [] }));

    panelModel.mutate((draft) => { draft.search = { ...draft.search, committedQuery: "", query: "" }; });
    await tick();
    expect(target.querySelectorAll(".fce-card-image")).toHaveLength(2);
    expect(onImageViewport).toHaveBeenLastCalledWith(expect.objectContaining({ paths: [note.path, diagram.path] }));
    await unmount(component);
  });

  it("reserves images in mounted overscan before demand and reuses the region on completion", async () => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState();
    state.cards.records = Array.from({ length: 100 }, (_, i) => createCard(`notes/${i}.md`, `${i}`));
    state.appearance = { ...state.appearance, cardImageMode: "inline" };
    const panelModel = createPanelModel(state), onImageViewport = vi.fn();
    const resolveImagePlaceholder = vi.fn(() => ({ status: "loading" as const }));
    const component = mount(FolderCardPanel, { target, props: { panelModel, onImageViewport, resolveImagePlaceholder } });
    await tick();
    const regions = Array.from(target.querySelectorAll(".fce-card-image"));
    expect(regions.length).toBeGreaterThan(onImageViewport.mock.calls.at(-1)![0].paths.length);
    expect(resolveImagePlaceholder.mock.calls.length).toBeLessThan(100);
    expect(target.querySelector("img")).toBeNull();
    panelModel.mutate((draft) => { draft.images = { byPath: { "notes/0.md": { status: "ready", url: "blob:thumbnail" } }, requestVersion: 0 }; });
    await tick();
    expect(target.querySelector(".fce-card-image")).toBe(regions[0]);
    expect(target.querySelector("img")?.classList.contains("is-loaded")).toBe(false);
    const oldImage = target.querySelector("img")!;
    let finishDecode!: () => void;
    oldImage.decode = vi.fn(() => new Promise<void>((resolve) => { finishDecode = resolve; }));
    oldImage.dispatchEvent(new Event("load"));
    panelModel.mutate((draft) => { draft.images = { byPath: { "notes/0.md": { status: "ready", url: "blob:replacement" } }, requestVersion: 0 }; });
    await tick();
    const replacement = target.querySelector("img")!;
    expect(replacement).not.toBe(oldImage);
    finishDecode(); oldImage.dispatchEvent(new Event("error")); await tick();
    expect(target.querySelector("img")).toBe(replacement);
    expect(replacement.classList.contains("is-loaded")).toBe(false);
    replacement.dispatchEvent(new Event("load")); await tick();
    expect(replacement.classList.contains("is-loaded")).toBe(true);
    await unmount(component);
  });

  it.each(["right", "inline"] as const)("keeps a decoded %s image mounted through note preview refreshes", async (mode) => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState();
    state.cards.records = [createCard("notes/a.md", "A note")];
    state.appearance = { ...state.appearance, cardImageMode: mode };
    state.images = { byPath: { "notes/a.md": { status: "ready", url: "blob:thumbnail" } }, requestVersion: 0 };
    const panelModel = createPanelModel(state), onImageReveal = vi.fn(() => true);
    const component = mount(FolderCardPanel, { target, props: { panelModel, onImageReveal } });
    await tick();
    const image = target.querySelector("img")!;
    image.dispatchEvent(new Event("load")); await tick();
    expect(image.classList.contains("is-loaded")).toBe(true);
    for (const hydrated of [false, true]) {
      panelModel.mutate((draft) => {
        draft.cards = { ...draft.cards, records: draft.cards.records.map((card) => ({
          ...card, mtime: card.mtime + 1, hydrated, previewHtml: "<p>Edited text</p>",
        })) };
        draft.images = { ...draft.images, byPath: { ...draft.images.byPath } };
      });
      await tick();
      expect(target.querySelector("img")).toBe(image);
      expect(image.classList.contains("is-loaded")).toBe(true);
    }
    expect(target.querySelector(".fce-excerpt")?.textContent).toBe("Edited text");
    expect(onImageReveal).toHaveBeenCalledOnce();
    await unmount(component);
  });

  it("does not replay image fade after a card leaves and reenters the virtual window", async () => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState();
    state.cards.records = Array.from({ length: 100 }, (_, i) => createCard(`notes/${i}.md`, `${i}`));
    state.appearance = { ...state.appearance, cardImageMode: "right" };
    state.images = { byPath: { "notes/0.md": { status: "ready", url: "blob:thumbnail" } }, requestVersion: 0 };
    const onImageReveal = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const panelModel = createPanelModel(state);
    const component = mount(FolderCardPanel, { target, props: { panelModel, onImageReveal } });
    await tick();
    const first = target.querySelector("img")!;
    first.dispatchEvent(new Event("load")); await tick();
    expect(first.classList.contains("is-revealing")).toBe(true);
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 5000; list.dispatchEvent(new Event("scroll")); await tick();
    expect(first.isConnected).toBe(false);
    list.scrollTop = 0; list.dispatchEvent(new Event("scroll")); await tick();
    const second = target.querySelector("img")!;
    expect(second).not.toBe(first);
    second.dispatchEvent(new Event("load")); await tick();
    expect(second.classList.contains("is-loaded")).toBe(true);
    expect(second.classList.contains("is-revealing")).toBe(false);
    expect(onImageReveal).toHaveBeenCalledTimes(2);
    expect(onImageReveal).toHaveBeenLastCalledWith({ path: "notes/0.md", url: "blob:thumbnail" });
    await unmount(component);
  });

  it("clears image demand when the card pane is hidden without resetting its layout", async () => {
    const target = document.createElement("div"); document.body.appendChild(target);
    const state = createInitialPanelState(); state.cards.records = Array.from({ length: 30 }, (_, i) => createCard(`notes/${i}.md`, `${i}`));
    state.appearance = { ...state.appearance, cardImageMode: "right" };
    const panelModel = createPanelModel(state), onImageViewport = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel, onImageViewport } }); await tick();
    expect(onImageViewport.mock.calls.at(-1)![0].paths.length).toBeGreaterThan(0);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(0); ResizeObserverStub.trigger(); await tick();
    expect(onImageViewport.mock.calls.at(-1)![0].paths).toEqual([]);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600); ResizeObserverStub.trigger(); await tick();
    expect(onImageViewport.mock.calls.at(-1)![0].paths.length).toBeGreaterThan(0); await unmount(component);
  });

  it("renders empty state, populated list, and emits an identity-bearing viewport request", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const hydrateEvents: Array<{ generation: number; hydrationRevision: number; start: number; end: number; paths: readonly string[] }> = [];

    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onHydrateViewport: (detail: HydrateViewportRequest) => {
          hydrateEvents.push(detail);
        },
      },
    });

    await tick();
    expect(target.textContent).toContain("No supported files found in this folder.");

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/runtime.md", "Runtime note")],
        generation: 1,
      };
      state.scope = {
        ...state.scope,
        emptyStateMessage: "No supported files found in this folder.",
        displayPath: "notes",
      };
    });
    await tick();

    const listEl = target.querySelector<HTMLDivElement>(".fce-list");
    expect(listEl).not.toBeNull();
    expect(target.querySelector(".fce-nav-pane")).not.toBeNull();
    expect(target.querySelector(".fce-main-pane")).not.toBeNull();
    expect(target.textContent).toContain("Runtime note");

    expect(hydrateEvents.length).toBeGreaterThan(0);
    const event = hydrateEvents[hydrateEvents.length - 1];
    expect(typeof event?.start).toBe("number");
    expect(typeof event?.end).toBe("number");
    expect(event?.paths).toEqual(["notes/runtime.md"]);

    await unmount(component);
  });

  it("keeps the previous scope rows and scroll visible during a cross-folder load", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const oldCards = Array.from({ length: 20 }, (_, index) =>
      createCard(`folder-a/${index}.md`, `Folder A card ${index}`),
    );
    panelModel.mutate((state) => {
      state.scope = {
        ...state.scope,
        displayPath: "Folder A",
        sourceIdentity: "folder:folder-a:true",
      };
      state.cards = {
        ...state.cards,
        records: oldCards,
        generation: 1,
        sequenceRevision: 1,
      };
      state.nav = {
        ...state.nav,
        query: "Folder A navigation",
      };
    });
    const hydrateRequests: HydrateViewportRequest[] = [];
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onHydrateViewport: (request: HydrateViewportRequest) => hydrateRequests.push(request),
      },
    });
    await tick();

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 900;
    list.dispatchEvent(new Event("scroll"));
    await tick();
    const oldRow = target.querySelector(".fce-wall-row");
    const priorRequestCount = hydrateRequests.length;
    expect(oldRow).not.toBeNull();
    expect(list.scrollTop).toBe(900);
    expect(target.querySelector(".fce-toolbar-scope-text")?.textContent).toBe("Folder A");

    panelModel.mutate((state) => {
      state.cards = { ...state.cards, loading: true, generation: 2 };
    });
    await tick();

    expect(list.getAttribute("aria-busy")).toBe("true");
    expect(list.scrollTop).toBe(900);
    expect(target.querySelector(".fce-wall-row")).toBe(oldRow);
    expect(target.textContent).toContain("Folder A card");
    expect(target.querySelector(".fce-toolbar-scope-text")?.textContent).toBe("Folder A");
    expect(target.textContent).not.toContain("Folder B");
    expect(target.textContent).not.toContain(getUiStrings("en").panel.loadingCards);
    expect(hydrateRequests).toHaveLength(priorRequestCount);

    const newCards = [
      createCard("folder-b/first.md", "Folder B first"),
      createCard("folder-b/second.md", "Folder B second"),
    ];
    panelModel.batch((state) => {
      state.scope = {
        ...state.scope,
        displayPath: "Folder B",
        sourceIdentity: "folder:folder-b:true",
      };
      state.cards = {
        ...state.cards,
        records: newCards,
        loading: false,
        generation: 3,
        sequenceRevision: 2,
      };
      state.projection = {
        ...state.projection,
        availableTags: ["folder-b-tag"],
      };
      state.nav = {
        ...state.nav,
        query: "Folder B navigation",
      };
    });
    await tick();

    expect(list.scrollTop).toBe(0);
    expect(target.querySelector(".fce-toolbar-scope-text")?.textContent).toBe("Folder B");
    expect(target.textContent).toContain("Folder B first");
    expect(target.textContent).not.toContain("Folder A card");
    expect(hydrateRequests.filter((request) => request.generation === 3)).toHaveLength(1);

    await unmount(component);
  });

  it("starts at the top when switching between tag and property filters", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_, index) => createCard(`tag/${index}.md`, `Tag ${index}`)),
        sequenceRevision: 1,
      };
      state.projection = { ...state.projection, activeFilterTags: ["work"] };
    });
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 900;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_, index) => createCard(`property/${index}.md`, `Property ${index}`)),
        sequenceRevision: 2,
      };
      state.projection = { ...state.projection, activeFilterTags: [] };
      state.nav = { ...state.nav, propertyFilterCount: 1 };
    });
    await tick();
    expect(list.scrollTop).toBe(0);
    expect(target.textContent).toContain("Property 0");

    list.scrollTop = 900;
    list.dispatchEvent(new Event("scroll"));
    await tick();
    panelModel.mutate((state) => {
      state.cards = { ...state.cards, sequenceRevision: 3 };
    });
    await tick();
    expect(list.scrollTop).toBe(900);

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_, index) => createCard(`tag-again/${index}.md`, `Tag again ${index}`)),
        sequenceRevision: 4,
      };
      state.projection = { ...state.projection, activeFilterTags: ["personal"] };
      state.nav = { ...state.nav, propertyFilterCount: 0 };
    });
    await tick();
    expect(list.scrollTop).toBe(0);

    await unmount(component);
  });

  it("shows the normal loading state when the initial card snapshot is empty", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelState = createInitialPanelState();
    panelState.cards = { ...panelState.cards, loading: true };
    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel: createPanelModel(panelState) },
    });
    await tick();

    expect(target.textContent).toContain(getUiStrings("en").panel.loadingCards);
    expect(target.querySelector(".fce-wall-row")).toBeNull();

    await unmount(component);
  });

  it("updates only the hydrated card while preserving its keyed sibling DOM", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const targetCard = {
      ...createCard("notes/target.md", "Target note"),
      hydrated: false,
      previewHtml: "",
    };
    const siblingCard = createCard("notes/sibling.md", "Sibling note");
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [targetCard, siblingCard],
        generation: 1,
      };
    });

    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel },
    });
    await tick();

    const findCard = (title: string): Element | undefined =>
      Array.from(target.querySelectorAll(".fce-card")).find((card) =>
        card.querySelector("h4")?.textContent?.includes(title),
      );
    const siblingElement = findCard("Sibling note");
    expect(siblingElement).toBeDefined();
    expect(findCard("Target note")?.textContent).toContain("Loading preview");

    const hydratedTarget = {
      ...targetCard,
      hydrated: true,
      previewHtml: "<p>Hydrated target preview</p>",
    };
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [hydratedTarget, siblingCard],
        hydrationRevision: 1,
      };
    });
    await tick();

    expect(findCard("Target note")?.textContent).toContain("Hydrated target preview");
    expect(findCard("Sibling note")).toBe(siblingElement);

    await unmount(component);
  });

  it("reuses row structure on preview completion and updates positions only from a resized row", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const project = vi.spyOn(rowProjection, "projectPanelRows");
    const position = vi.spyOn(virtualLayout, "buildRowPositions");
    let previewHeight = ESTIMATED_ROW_HEIGHT;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
      const height = this.classList.contains("fce-wall-row")
        ? this.querySelector("h4")?.textContent === "Card 1" ? previewHeight : ESTIMATED_ROW_HEIGHT : 0;
      return new DOMRect(0, 0, 300, height);
    });
    const state = createInitialPanelState();
    state.cards.records = Array.from({ length: 40 }, (_, i) => ({
      ...createCard(`notes/${i}.md`, `Card ${i}`), hydrated: i !== 1,
    }));
    const panelModel = createPanelModel(state);
    const target = document.createElement("div");
    document.body.appendChild(target);
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    async function settleMeasurement() {
      await tick();
      await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
      await tick();
    }
    function publishPreview(text: string) {
      panelModel.mutate(draft => {
        draft.cards = { ...draft.cards, records: draft.cards.records.map((card, i) =>
          i === 1 ? { ...card, hydrated: true, previewHtml: `<p>${text}</p>` } : card) };
      });
    }
    try {
      await settleMeasurement();
      expect(project).toHaveBeenCalled();
      expect(position).toHaveBeenCalled();
      const list = target.querySelector<HTMLDivElement>(".fce-list")!;
      list.scrollTop = 700;
      list.dispatchEvent(new Event("scroll"));
      await settleMeasurement();
      project.mockClear(); position.mockClear();

      publishPreview("Same height");
      await settleMeasurement();
      expect(target.textContent).toContain("Same height");
      expect(project).not.toHaveBeenCalled();
      expect(position).not.toHaveBeenCalled();

      for (const delta of [70, -25]) {
        previewHeight = ESTIMATED_ROW_HEIGHT + delta;
        publishPreview(`Height ${previewHeight}`);
        await settleMeasurement();
        expect(project).not.toHaveBeenCalled();
        expect(position.mock.calls.map(call => call[4])).toEqual([1]);
        expect(list.scrollTop).toBe(700 + delta);
        position.mockClear();
      }

      panelModel.mutate(draft => {
        draft.cards = { ...draft.cards, records: [...draft.cards.records].reverse(),
          sequenceRevision: draft.cards.sequenceRevision + 1 };
      });
      await settleMeasurement();
      expect(project).toHaveBeenCalledTimes(1);
      expect(position.mock.calls[0]?.[4]).toBe(0);
      expect(target.querySelector("h4")?.textContent).toBe("Card 39");
    } finally { await unmount(component); }
  });

  it("reports a settled user scroll once and ignores scroll events from restoring an anchor", async () => {
    vi.useFakeTimers();
    const target = document.createElement("div");
    document.body.appendChild(target);
    const state = createInitialPanelState();
    state.cards.records = Array.from({ length: 40 }, (_, i) => createCard(`notes/${i}.md`, `Card ${i}`));
    const panelModel = createPanelModel(state);
    const onReadingPositionChange = vi.fn();
    const onReadingPosition = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel, onReadingPositionChange, onReadingPosition } });
    try {
      await tick();
      const list = target.querySelector<HTMLDivElement>(".fce-list")!;
      list.scrollTop = 700;
      list.dispatchEvent(new Event("scroll"));
      await vi.advanceTimersByTimeAsync(100);
      list.scrollTop = 710;
      list.dispatchEvent(new Event("scroll"));
      await vi.advanceTimersByTimeAsync(179);
      expect(onReadingPositionChange).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(onReadingPositionChange).toHaveBeenCalledOnce();

      const bridge = onReadingPosition.mock.lastCall![0];
      bridge.restore({ ref: { kind: "card-index", index: 2 }, offset: 0 }, state.scope.sourceIdentity);
      await tick(); await tick();
      expect(list.scrollTop).toBe(ESTIMATED_ROW_HEIGHT);
      list.dispatchEvent(new Event("scroll"));
      panelModel.mutate(draft => { draft.cards = { ...draft.cards, records: [...draft.cards.records] }; });
      await tick();
      await vi.advanceTimersByTimeAsync(200);
      expect(onReadingPositionChange).toHaveBeenCalledOnce();
    } finally {
      await unmount(component);
      vi.useRealTimers();
    }
  });

  it("keeps the list scrollable inside the main pane and survives scroll events", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 40 }, (_unused, index) =>
          createCard(`notes/card-${index}.md`, `Card ${index}`),
        ),
        generation: 1,
      };
    });
    await tick();

    const listEl = target.querySelector<HTMLDivElement>(".fce-main-pane .fce-list");
    expect(listEl).not.toBeNull();

    listEl?.dispatchEvent(new Event("scroll", { bubbles: true }));
    listEl?.dispatchEvent(new Event("wheel", { bubbles: true }));
    await tick();

    expect(target.querySelector(".fce-nav-pane")).not.toBeNull();
    expect(target.querySelector(".fce-main-pane .fce-list")).not.toBeNull();

    await unmount(component);
  });

  it("resets cross-scope scroll and clamps same-scope replacements", async () => {
    let width = 600;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.scope = { ...state.scope, displayPath: "/" };
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_, index) => createCard(`root/${index}.md`, `Root ${index}`)),
        generation: 1,
        sequenceRevision: 1,
      };
    });
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 900;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    panelModel.mutate((state) => {
      state.scope = { ...state.scope, displayPath: "short" };
      state.cards = {
        ...state.cards,
        records: [createCard("short/first.md", "Short first")],
        loading: false,
        generation: 2,
        sequenceRevision: 2,
      };
    });
    await tick();
    expect(list.scrollTop).toBe(0);
    expect(target.textContent).toContain("Short first");
    expect(target.textContent).not.toContain("Root 0");

    panelModel.mutate((state) => {
      state.scope = { ...state.scope, displayPath: "/" };
      state.cards = {
        ...state.cards,
        records: [createCard("root/returned.md", "Root returned")],
        generation: 3,
        sequenceRevision: 3,
      };
    });
    await tick();
    expect(list.scrollTop).toBe(0);
    expect(target.textContent).toContain("Root returned");
    expect(target.textContent).not.toContain("Short first");

    panelModel.mutate((state) => {
      state.scope = { ...state.scope, displayPath: "short" };
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_, index) => createCard(`short/${index}.md`, `Short ${index}`)),
        generation: 4,
        sequenceRevision: 4,
      };
    });
    await tick();
    list.scrollTop = 900;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    const rowBeforeMaintenance = target.querySelector(".fce-wall-row");
    panelModel.mutate((state) => {
      state.cards = { ...state.cards, generation: 5 };
    });
    await tick();
    expect(list.scrollTop).toBe(900);
    expect(target.querySelector(".fce-wall-row")).toBe(rowBeforeMaintenance);
    panelModel.mutate((state) => {
      state.cards = { ...state.cards, hydrationRevision: 1 };
    });
    await tick();
    expect(list.scrollTop).toBe(900);
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: state.cards.records.map((card, index) => index === 0
          ? { ...card, previewHtml: "<p>Updated</p>" }
          : card),
      };
    });
    await tick();
    expect(list.scrollTop).toBe(900);
    expect(target.querySelector(".fce-wall-row")).toBe(rowBeforeMaintenance);

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [...state.cards.records].reverse(),
        sequenceRevision: 5,
      };
    });
    await tick();
    // R10: with no segments the anchor stays positional, so a reorder holds the
    // viewport exactly where it was rather than chasing the card that moved.
    expect(list.scrollTop).toBe(900);
    width = 900;
    ResizeObserverStub.trigger();
    await tick();
    expect(list.scrollTop).toBe(668);

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 4 }, (_, index) => createCard(`short/new-${index}.md`, `New ${index}`)),
        generation: 6,
        sequenceRevision: 6,
      };
    });
    await tick();
    expect(list.scrollTop).toBe(164);
    expect(target.querySelectorAll(".fce-wall-row").length).toBeGreaterThan(0);
    for (const spacer of Array.from(target.querySelectorAll<HTMLElement>(".fce-virtual-spacer"))) {
      expect(Number.parseFloat(spacer.style.height)).toBeGreaterThanOrEqual(0);
    }
    await unmount(component);
  });

  it("resets scroll for every effective sort and group configuration change", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_, index) =>
          createCard(`notes/${index}.md`, `Card ${index}`),
        ),
        generation: 1,
        sequenceRevision: 1,
      };
    });
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    const arrangements: Array<{
      sortField: PanelModelState["projection"]["sortField"];
      sortDirection: PanelModelState["projection"]["sortDirection"];
      group: PanelModelState["projection"]["group"];
    }> = [
      {
        sortField: "mtime",
        sortDirection: "asc",
        group: { dimension: "none", orderBy: "default", orderDirection: "asc" },
      },
      {
        sortField: "name",
        sortDirection: "asc",
        group: { dimension: "none", orderBy: "default", orderDirection: "asc" },
      },
      {
        sortField: "name",
        sortDirection: "asc",
        group: { dimension: "folder", orderBy: "default", orderDirection: "asc" },
      },
      {
        sortField: "name",
        sortDirection: "asc",
        group: { dimension: "folder", orderBy: "name", orderDirection: "asc" },
      },
      {
        sortField: "name",
        sortDirection: "asc",
        group: { dimension: "folder", orderBy: "name", orderDirection: "desc" },
      },
    ];

    for (const [index, arrangement] of arrangements.entries()) {
      list.scrollTop = 900;
      list.dispatchEvent(new Event("scroll"));
      await tick();

      panelModel.mutate((state) => {
        state.projection = { ...state.projection, ...arrangement };
        state.cards = {
          ...state.cards,
          records: [...state.cards.records.slice(1), state.cards.records[0]!],
          sequenceRevision: index + 2,
        };
      });
      await tick();

      expect(list.scrollTop).toBe(0);
    }

    await unmount(component);
  });

  it("emits stable viewport demand by generation, hydration revision, and ordered paths", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const requests: Array<{ generation: number; hydrationRevision: number; paths: readonly string[] }> = [];
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/a.md", "A"), createCard("notes/b.md", "B")],
        generation: 1,
        sequenceRevision: 1,
      };
    });
    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel, onHydrateViewport: (request: HydrateViewportRequest) => requests.push(request) },
    });
    await tick();
    expect(requests).toHaveLength(1);

    panelModel.mutate((state) => {
      state.cards = { ...state.cards, records: [...state.cards.records] };
    });
    await tick();
    expect(requests).toHaveLength(1);

    panelModel.mutate((state) => {
      state.cards = { ...state.cards, loading: true };
    });
    await tick();
    expect(requests).toHaveLength(1);
    expect(target.querySelector(".fce-list")?.getAttribute("aria-busy")).toBe("true");
    expect(target.textContent).toContain("A");
    panelModel.mutate((state) => {
      state.cards = { ...state.cards, loading: false };
    });
    await tick();
    expect(requests).toHaveLength(2);

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/c.md", "C"), createCard("notes/d.md", "D")],
        sequenceRevision: 2,
      };
    });
    await tick();
    expect(requests.at(-1)?.paths).toEqual(["notes/c.md", "notes/d.md"]);
    panelModel.mutate((state) => {
      state.cards = { ...state.cards, hydrationRevision: 1 };
    });
    await tick();
    expect(requests.at(-1)?.hydrationRevision).toBe(1);
    panelModel.mutate((state) => {
      state.cards = { ...state.cards, generation: 2 };
    });
    await tick();
    expect(requests.at(-1)?.generation).toBe(2);
    expect(requests).toHaveLength(5);
    await unmount(component);
  });

  it("retains hidden geometry and emits once when first becoming visible", async () => {
    let width = 0;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/visible.md", "Visible")],
        generation: 1,
        sequenceRevision: 1,
      };
    });
    const requests: unknown[] = [];
    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel, onHydrateViewport: (request: HydrateViewportRequest) => requests.push(request) },
    });
    await tick();
    expect(requests).toHaveLength(0);
    width = 600;
    ResizeObserverStub.trigger();
    await tick();
    expect(requests).toHaveLength(1);
    ResizeObserverStub.trigger();
    await tick();
    expect(requests).toHaveLength(1);
    await unmount(component);
  });

  it("applies card corner radius classes from panel state", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
      },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/runtime.md", "Runtime note")],
        generation: 1,
      };
      state.appearance = { ...state.appearance, cardCornerRadius: "rounded" };
    });
    await tick();

    expect(target.querySelector(".fce-card")?.classList.contains("fce-card-radius-rounded")).toBe(true);

    await unmount(component);
  });

  it("publishes presentation presets on the shell and keeps the reading row when they change", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_, index) => createCard(`notes/${index}.md`, `Note ${index}`)),
        generation: 1,
        sequenceRevision: 1,
      };
    });
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();
    const shell = target.querySelector<HTMLElement>(".fce-shell")!;
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    expect([shell.dataset.fceFontSize, shell.dataset.fceDensity, shell.dataset.fceCardStyle]).toEqual(["default", "default", "default"]);
    expect(target.querySelector(".fce-wall-row")?.classList.contains("is-first")).toBe(true);

    // Row 3 starts at 3 * 232; the viewport sits 204px into it.
    list.scrollTop = 900;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    panelModel.mutate((state) => { state.appearance = { ...state.appearance, uiFontSize: "large" }; });
    await tick();
    expect(shell.dataset.fceFontSize).toBe("large");
    expect(list.scrollTop).toBe(3 * 255 + 204);

    panelModel.mutate((state) => { state.appearance = { ...state.appearance, uiDensity: "compact", cardStyle: "list" }; });
    await tick();
    expect([shell.dataset.fceDensity, shell.dataset.fceCardStyle]).toEqual(["compact", "list"]);
    expect(list.scrollTop).toBe(3 * 237 + 204);

    await unmount(component);
  });

  it("supports base canvas and excalidraw cards", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onHydrateViewport: () => {
          return;
        },
      },
    });

    await tick();
    expect(target.textContent).toContain("No supported files found in this folder.");

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [
          createCard("notes/reference.base", "reference.base", "base"),
          createCard("notes/flow.canvas", "flow.canvas", "canvas"),
          createCard("notes/sketch.excalidraw", "sketch.excalidraw", "excalidraw"),
        ],
        generation: 2,
      };
      state.scope = {
        ...state.scope,
        emptyStateMessage: "No supported files found in this folder.",
        displayPath: "notes",
      };
    });
    await tick();

    expect(target.textContent).toContain("reference.base");
    expect(target.textContent).toContain("flow.canvas");
    expect(target.textContent).toContain("sketch.excalidraw");

    await unmount(component);
  });

  it("delegates card context menu actions with updated shape", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const contextEvents: Array<unknown> = [];

    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onCardContextMenu: (payload: unknown) => {
          contextEvents.push(payload);
        }
      },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/action.md", "Action note")],
        generation: 1,
      };
    });
    await tick();

    const moreActionsBtn = target.querySelector<HTMLButtonElement>(".fce-more-actions-btn");
    
    const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = () => ({
      bottom: 100, height: 20, left: 50, right: 70, top: 80, width: 20, x: 50, y: 80, toJSON: () => {}
    });

    moreActionsBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(contextEvents).toEqual([
      {
        path: "notes/action.md",
        trigger: "button",
        position: { x: 50, y: 100 },
      }
    ]);

    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    await unmount(component);
  });

  it("renders search empty-state copy for folder scope and tags", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onHydrateViewport: () => {
          return;
        },
      },
    });

    await tick();
    panelModel.mutate((state) => {
      state.search = { ...state.search, query: "  query  ", committedQuery: "  query  " };
      state.projection = { ...state.projection, activeFilterTags: ["tag-a"] };
      state.cards = { ...state.cards, records: [], generation: 1 };
      state.scope = {
        ...state.scope,
        emptyStateMessage: "No results for “query” in current folder and tag scope.",
      };
    });
    await tick();

    expect(target.textContent).toContain("No results for “query” in current folder and tag scope.");

    panelModel.mutate((state) => {
      state.scope = {
        ...state.scope,
        emptyStateMessage: "No results for “query” in current folder.",
      };
    });
    await tick();

    expect(target.textContent).toContain("No results for “query” in current folder.");

    await unmount(component);
  });

  it("renders search blocked state explicitly with index status", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
      },
    });

    await tick();
    panelModel.mutate((state) => {
      state.search = {
        ...state.search,
        query: "blocked query",
        committedQuery: "blocked query",
        status: "building",
        readiness: "restoring",
      };
      state.cards = { ...state.cards, records: [], generation: 1 };
      state.scope = { ...state.scope, emptyStateMessage: "This should not be shown" };
    });
    await tick();

    expect(target.textContent).toContain("Search is currently blocked");
    expect(target.textContent).toContain("Index status: Restoring index");
    expect(target.textContent).not.toContain("This should not be shown");

    panelModel.mutate((state) => {
      state.search = {
        ...state.search,
        status: "rebuild-required",
        rebuildReason: "corrupt",
      };
    });
    await tick();

    expect(target.textContent).toContain("Index status: Rebuild required (corrupted)");

    await unmount(component);
  });

  it("rebuilds directly and forgets the success message on navigation collapse or remount", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const onToolbarAction = vi.fn();
    const component = mount(FolderCardPanel, { target, props: { panelModel, onToolbarAction } });
    panelModel.mutate(state => {
      state.nav = { ...state.nav, visible: true };
      state.search = { ...state.search, status: "rebuild-required", rebuildReason: "auto-build-suspended" };
    });
    await tick();
    expect(target.textContent).toContain("Automatic index rebuild paused");
    expect(target.textContent).not.toContain("folder changed");
    target.querySelector<HTMLButtonElement>(".fce-rebuild-index")!.click();
    expect(onToolbarAction).toHaveBeenCalledWith({ action: "rebuild-search-index" });
    panelModel.mutate(state => { state.search = { ...state.search, status: "building", rebuildReason: null }; });
    await tick();
    expect(target.querySelector(".fce-rebuild-index")).toBeNull();
    panelModel.mutate(state => { state.search = { ...state.search, status: "ready", manualRebuildRevision: 1 }; });
    await tick();
    expect(target.textContent).toContain("Search index rebuilt");
    for (const visible of [false, true]) {
      panelModel.mutate(state => { state.nav = { ...state.nav, visible }; });
      await tick();
      expect(target.textContent).not.toContain("Search index rebuilt");
    }
    await unmount(component);
    const next = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();
    expect(target.textContent).not.toContain("Search index rebuilt");
    await unmount(next);
  });

  it("renders search hit match badge", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [
          createCard("notes/singular.md", "Singular note"),
          createCard("notes/plural.md", "Plural note"),
          createCard("notes/zero.md", "Zero note"),
          createCard("notes/missing.md", "Missing note"),
        ],
        searchMatchCountsByPath: {
          "notes/singular.md": 1,
          "notes/plural.md": 3,
          "notes/zero.md": 0,
        },
        generation: 1,
      };
      state.search = { ...state.search, query: "test", committedQuery: "test" };
    });
    await tick();

    const singularCard = Array.from(target.querySelectorAll(".fce-card")).find((c: Element) => c.textContent?.includes("Singular note"));
    const singularBadge = singularCard?.querySelector(".fce-card-search-count");
    expect(singularBadge).not.toBeNull();
    expect(singularBadge?.textContent?.trim()).toBe("1 match");
    expect(singularBadge?.getAttribute("aria-label")).toBe("1 match in this note");

    const pluralCard = Array.from(target.querySelectorAll(".fce-card")).find((c: Element) => c.textContent?.includes("Plural note"));
    const pluralBadge = pluralCard?.querySelector(".fce-card-search-count");
    expect(pluralBadge).not.toBeNull();
    expect(pluralBadge?.textContent?.trim()).toBe("3 matches");
    expect(pluralBadge?.getAttribute("aria-label")).toBe("3 matches in this note");

    const zeroCard = Array.from(target.querySelectorAll(".fce-card")).find((c: Element) => c.textContent?.includes("Zero note"));
    expect(zeroCard?.querySelector(".fce-card-search-count")).toBeNull();

    const missingCard = Array.from(target.querySelectorAll(".fce-card")).find((c: Element) => c.textContent?.includes("Missing note"));
    expect(missingCard?.querySelector(".fce-card-search-count")).toBeNull();

    panelModel.mutate((state) => {
      state.search = { ...state.search, query: "   ", committedQuery: "   " };
    });
    await tick();
    expect(target.querySelectorAll(".fce-card-search-count").length).toBe(0);

    await unmount(component);
  });

  it("keeps card highlighting on the committed query while the toolbar draft advances", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/alpha-beta.md", "Alpha Beta")],
        sequenceRevision: 1,
      };
      state.search = {
        ...state.search,
        query: "beta",
        committedQuery: "alpha",
        status: "ready",
      };
    });
    await tick();

    expect(Array.from(target.querySelectorAll("h4 mark.fce-search-hit"), (mark) => mark.textContent))
      .toEqual(["Alpha"]);

    await unmount(component);
  });

  it("suppresses search badges for blocked, unavailable, and cleared states even if count metadata is present", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("notes/blocked.md", "Blocked note")],
        searchMatchCountsByPath: { "notes/blocked.md": 6 },
        generation: 1,
      };
      state.search = {
        ...state.search,
        query: "alpha",
        committedQuery: "alpha",
        status: "building",
        readiness: "restoring",
      };
    });
    await tick();

    expect(target.querySelector(".fce-card-search-count")).toBeNull();

    panelModel.mutate((state) => {
      state.search = { ...state.search, status: "unavailable", readiness: "ready" };
      state.cards = {
        ...state.cards,
        searchMatchCountsByPath: { "notes/blocked.md": 6 },
      };
    });
    await tick();

    expect(target.querySelector(".fce-card-search-count")).toBeNull();

    panelModel.mutate((state) => {
      state.search = { ...state.search, status: "ready", query: "   ", committedQuery: "   " };
      state.cards = {
        ...state.cards,
        searchMatchCountsByPath: { "notes/blocked.md": 6 },
      };
    });
    await tick();

    expect(target.querySelector(".fce-card-search-count")).toBeNull();

    await unmount(component);
  });

  it("renders structured header content per grouping dimension", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, { target, props: { panelModel } });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("e.md", "Echo")],
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [
          { ...createSegment("tag:set", "#project/alpha #read", 0, 1, true), header: { kind: "tags", tags: ["project/alpha", "read"] } },
          { ...createSegment("folder:x", "c", 0, 1, true), header: { kind: "folder", name: "c", path: "a/b/c" } },
          { ...createSegment("p:list", "x, y", 0, 1, true), header: { kind: "property", keyLabel: "topics", values: [{ kind: "text", label: "x" }, { kind: "text", label: "y" }] } },
          { ...createSegment("p:flag", "Yes", 0, 1, true), header: { kind: "property", keyLabel: "done", values: [{ kind: "boolean", value: true, label: "Yes" }] } },
          { ...createSegment("p:none", "Unassigned", 0, 1, true), header: { kind: "property", keyLabel: "topics", values: [] }, isMissingBucket: true },
          { ...createSegment("task:incomplete", "Incomplete tasks", 0, 1, true), header: { kind: "task", text: "Incomplete tasks" } },
          { ...createSegment("rule:r0", "Active", 0, 1), header: { kind: "box-rule", text: "Active" } },
        ],
        groupRevision: 1,
      };
    });
    await tick();

    const headers = Array.from(target.querySelectorAll<HTMLButtonElement>(".fce-card-group-header"));
    expect(headers).toHaveLength(7);

    expect(headers.map(groupDimensionOf)).toEqual(["Tag", "Folder", "topics", "done", "topics", "Task status", "Card box rule"]);
    expect(headers.every((header) => header.querySelector(".fce-card-group-divider") !== null)).toBe(true);

    expect(groupValuesOf(headers[0])).toEqual(["project/alpha", "read"]);
    expect(headers[0].querySelector(".fce-card-group-value-prefix")?.textContent).toBe("project/");
    expect(headers[0].getAttribute("aria-label")).toBe("#project/alpha #read, 1 card");

    expect(groupValuesOf(headers[1])).toEqual(["c"]);
    expect(headers[1].querySelector(".fce-card-group-value")?.getAttribute("title")).toBe("a/b/c");

    expect(groupValuesOf(headers[2])).toEqual(["x", "y"]);

    expect(groupValuesOf(headers[3])).toEqual(["Yes"]);
    expect(headers[3].querySelector(".fce-card-group-value-icon")).not.toBeNull();

    expect(headers[4].classList.contains("is-missing")).toBe(true);
    expect(groupValuesOf(headers[4])).toEqual(["Unassigned"]);

    expect(groupValuesOf(headers[5])).toEqual(["Incomplete tasks"]);
    expect(groupValuesOf(headers[6])).toEqual(["Active"]);

    const groupRows = Array.from(target.querySelectorAll(".fce-wall-group-row"));
    expect(groupRows.map((row) => row.classList.contains("is-following"))).toEqual([false, true, true, true, true, true, true]);

    await unmount(component);
  });

  it("labels every card row with its own group header and omits the labelling when ungrouped", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, { target, props: { panelModel } });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [
          createCard("g1/a.md", "Alpha"),
          createCard("g1/b.md", "Bravo"),
          createCard("g2/c.md", "Charlie"),
          createCard("g2/d.md", "Delta"),
        ],
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [
          { ...createSegment("folder:g1", "g1", 0, 2), detail: "g1" },
          createSegment("folder:g2", "g2", 2, 2),
        ],
        groupRevision: 1,
      };
    });
    await tick();

    const headers = Array.from(target.querySelectorAll<HTMLButtonElement>(".fce-card-group-header"));
    expect(headers).toHaveLength(2);
    expect(headers.map((header) => header.getAttribute("aria-expanded"))).toEqual(["true", "true"]);
    expect(headers[0].textContent).toContain("g1");
    expect(headers[0].textContent).toContain("2");
    expect(headers[0].querySelector(".fce-card-group-detail")).toBeNull();
    expect(headers[0].querySelector(".fce-card-group-label")?.textContent).toBe("g1");
    expect(headers.map((header) => header.getAttribute("aria-label"))).toEqual([
      "g1, 2 cards",
      "g2, 2 cards",
    ]);

    const cardRows = Array.from(target.querySelectorAll<HTMLElement>(".fce-wall-row"));
    expect(cardRows).toHaveLength(2);
    for (const [index, row] of cardRows.entries()) {
      expect(row.getAttribute("role")).toBe("group");
      expect(row.hasAttribute("aria-label")).toBe(false);
      const rowLabel = document.getElementById(row.getAttribute("aria-labelledby")!);
      expect(rowLabel?.classList.contains("fce-sr-only")).toBe(true);
      expect(rowLabel?.textContent?.trim()).toBe(index === 0 ? "g1, 2 cards" : "g2, 2 cards");
    }

    panelModel.mutate((state) => {
      state.cards = { ...state.cards, groupSegments: [], groupRevision: 2, sequenceRevision: 2 };
    });
    await tick();

    expect(target.querySelector(".fce-card-group-header")).toBeNull();
    expect(target.querySelector(".fce-sticky-group-header")).toBeNull();
    for (const row of Array.from(target.querySelectorAll<HTMLElement>(".fce-wall-row"))) {
      expect(row.hasAttribute("role")).toBe(false);
      expect(row.hasAttribute("aria-labelledby")).toBe(false);
      expect(row.hasAttribute("aria-label")).toBe(false);
    }

    await unmount(component);
  });

  it("pins the current group header until the next header reaches the top", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const collapseEvents: Array<{ command: string; key?: string }> = [];
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onGroupCollapseCommand: (payload: { command: string; key?: string }) => {
          collapseEvents.push(payload);
        },
      },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 8 }, (_unused, index) =>
          createCard(`g${Math.floor(index / 4)}/${index}.md`, `Card ${index}`),
        ),
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [
          createSegment("folder:g1", "Group One", 0, 4),
          createSegment("folder:g2", "Group Two", 4, 4),
        ],
        groupRevision: 1,
      };
    });
    await tick();

    expect(target.querySelector(".fce-sticky-group-header")).toBeNull();

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 300;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    const pinned = target.querySelector<HTMLButtonElement>(".fce-sticky-group-header .fce-card-group-header");
    expect(pinned?.textContent).toContain("Group One");
    expect(pinned?.getAttribute("aria-expanded")).toBe("true");
    expect(target.querySelector(".fce-wall-group-row.is-pinned-source .fce-card-group-header")?.textContent)
      .toContain("Group One");
    expect(target.querySelector(".fce-wall-group-row.is-pinned-source .fce-card-group-header")?.hasAttribute("id"))
      .toBe(false);
    expect(pinned?.id).not.toBe("");

    pinned?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    expect(collapseEvents).toEqual([{ command: "toggle", key: "folder:g1" }]);

    list.scrollTop = 800;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    expect(target.querySelector(".fce-sticky-group-header .fce-card-group-header")?.textContent).toContain("Group Two");
    expect(target.querySelector(".fce-wall-group-row.is-pinned-source .fce-card-group-header")?.textContent)
      .toContain("Group Two");

    await unmount(component);
  });

  it("names a virtualized card row without putting a tooltip-producing aria-label on it", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const component = mount(FolderCardPanel, { target, props: { panelModel } });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 40 }, (_unused, index) =>
          createCard(`big/${index}.md`, `Big ${index}`),
        ),
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [createSegment("folder:big", "Big group", 0, 40)],
        groupRevision: 1,
      };
    });
    await tick();
    expect(target.querySelector(".fce-card-group-header")).not.toBeNull();

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 2000;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    expect(target.querySelector(".fce-wall-group-row")).toBeNull();
    expect(target.querySelector(".fce-sticky-group-header .fce-card-group-header")?.getAttribute("aria-label"))
      .toBe("Big group, 40 cards");
    const row = target.querySelector<HTMLElement>(".fce-wall-row")!;
    expect(row.hasAttribute("aria-label")).toBe(false);
    expect(document.getElementById(row.getAttribute("aria-labelledby")!)?.textContent?.trim())
      .toBe("Big group, 40 cards");

    await unmount(component);
  });

  it("toggles from the header once and drops collapsed members from the DOM", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const collapseEvents: Array<{ command: string; key?: string }> = [];
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onGroupCollapseCommand: (payload: { command: string; key?: string }) => {
          collapseEvents.push(payload);
        },
      },
    });

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("g1/a.md", "Alpha"), createCard("g2/c.md", "Charlie")],
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [createSegment("folder:g1", "g1", 0, 1), createSegment("folder:g2", "g2", 1, 1)],
        groupRevision: 1,
      };
    });
    await tick();

    const firstHeader = target.querySelector<HTMLButtonElement>(".fce-card-group-header")!;
    firstHeader.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    expect(collapseEvents).toEqual([{ command: "toggle", key: "folder:g1" }]);

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("g2/c.md", "Charlie")],
        groupSegments: [
          createSegment("folder:g1", "g1", 0, 1, true),
          createSegment("folder:g2", "g2", 0, 1),
        ],
        groupRevision: 2,
        sequenceRevision: 2,
      };
    });
    await tick();

    const headers = Array.from(target.querySelectorAll<HTMLButtonElement>(".fce-card-group-header"));
    expect(headers).toHaveLength(2);
    expect(headers[0].getAttribute("aria-expanded")).toBe("false");
    expect(target.querySelectorAll(".fce-card")).toHaveLength(1);
    expect(target.textContent).not.toContain("Alpha");

    await unmount(component);
  });

  it("holds the toggled header in place when collapsing everything empties the card array", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const expanded = [0, 1, 2, 3].map((index) =>
      createSegment(`g:${index}`, `Group ${index}`, index * 2, 2),
    );
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 8 }, (_unused, index) =>
          createCard(`g${Math.floor(index / 2)}/${index}.md`, `Card ${index}`),
        ),
        generation: 1,
        sequenceRevision: 1,
        groupSegments: expanded,
        groupRevision: 1,
      };
    });

    const collapseEvents: Array<{ command: string; key?: string }> = [];
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onGroupCollapseCommand: (payload: { command: string; key?: string }) => {
          collapseEvents.push(payload);
          panelModel.mutate((state) => {
            state.cards = {
              ...state.cards,
              records: [],
              groupSegments: [0, 1, 2, 3].map((index) =>
                createSegment(`g:${index}`, `Group ${index}`, 0, 2, true),
              ),
              groupRevision: 2,
              sequenceRevision: 2,
            };
          });
        },
      },
    });
    await tick();

    // The third header's post-collapse row top must clear the 300px anchor offset,
    // or `applyScrollTop`'s zero floor would collapse the assertion to `0 === 0`.
    const collapsedHeaderRowIndex = 2;
    expect(collapsedHeaderRowIndex * ESTIMATED_ROW_HEIGHT).toBeGreaterThanOrEqual(300);

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 628;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    const headers = Array.from(target.querySelectorAll<HTMLButtonElement>(".fce-wall-group-row .fce-card-group-header"));
    expect(headers).toHaveLength(4);
    headers[2].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();

    expect(collapseEvents).toEqual([{ command: "toggle", key: "g:2" }]);
    expect(list.scrollTop).toBe(164);
    expect(target.querySelectorAll(".fce-wall-group-row .fce-card-group-header")).toHaveLength(4);
    expect(target.querySelectorAll(".fce-card")).toHaveLength(0);
    expect(target.textContent).not.toContain("No supported files found in this folder.");

    await unmount(component);
  });

  it("parks a pinned group header at the top of the viewport when that group is collapsed", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const records = [
      ...[0, 1].map((index) => createCard(`g0/${index}.md`, `Above ${index}`)),
      ...[0, 1, 2, 3].map((index) => createCard(`g1/${index}.md`, `Middle ${index}`)),
      ...[0, 1].map((index) => createCard(`g2/${index}.md`, `Below ${index}`)),
    ];
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records,
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [
          createSegment("g:0", "Group 0", 0, 2),
          createSegment("g:1", "Group 1", 2, 4),
          createSegment("g:2", "Group 2", 6, 2),
        ],
        groupRevision: 1,
      };
    });

    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onGroupCollapseCommand: () => {
          panelModel.mutate((state) => {
            state.cards = {
              ...state.cards,
              records: [...records.slice(0, 2), ...records.slice(6, 8)],
              groupSegments: [
                createSegment("g:0", "Group 0", 0, 2),
                createSegment("g:1", "Group 1", 2, 4, true),
                createSegment("g:2", "Group 2", 2, 2),
              ],
              groupRevision: 2,
              sequenceRevision: 2,
            };
          });
        },
      },
    });
    await tick();

    // Two columns pack Group 0 into a header plus one card row, so Group 1 starts on row 2.
    const pinnedHeaderTop = 2 * ESTIMATED_ROW_HEIGHT;
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = pinnedHeaderTop + ESTIMATED_ROW_HEIGHT + 40;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    const pinned = target.querySelector<HTMLButtonElement>(".fce-sticky-group-header .fce-card-group-header");
    expect(pinned?.textContent).toContain("Group 1");
    pinned?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();

    expect(list.scrollTop).toBe(pinnedHeaderTop);
    expect(target.querySelector(".fce-sticky-group-header")).toBeNull();
    expect(target.textContent).not.toContain("Middle");

    await unmount(component);
  });

  it("clears an unresolvable group anchor instead of replaying it on a later publish", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 8 }, (_unused, index) =>
          createCard(`g${Math.floor(index / 2)}/${index}.md`, `Card ${index}`),
        ),
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [0, 1, 2, 3].map((index) =>
          createSegment(`g:${index}`, `Group ${index}`, index * 2, 2),
        ),
        groupRevision: 1,
      };
    });

    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onGroupCollapseCommand: () => {
          panelModel.mutate((state) => {
            state.cards = {
              ...state.cards,
              records: [],
              groupSegments: [0, 1, 2, 3].map((index) =>
                createSegment(`x:${index}`, `Other ${index}`, 0, 2, true),
              ),
              groupRevision: 2,
              sequenceRevision: 2,
            };
          });
        },
      },
    });
    await tick();

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 628;
    list.dispatchEvent(new Event("scroll"));
    await tick();

    const headers = Array.from(target.querySelectorAll<HTMLButtonElement>(".fce-wall-group-row .fce-card-group-header"));
    headers[2].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    expect(list.scrollTop).toBe(628);

    // `g:2` returns at row 0. A stale anchor would resolve to -300 and floor to 0.
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("g1/2.md", "Card 2"), createCard("g1/3.md", "Card 3")],
        groupSegments: [createSegment("g:2", "Group 2", 0, 2)],
        groupRevision: 3,
        sequenceRevision: 3,
      };
    });
    await tick();
    expect(list.scrollTop).toBe(164);

    await unmount(component);
  });

  it("keeps scroll and row nodes across an ungrouped hydration republish", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: Array.from({ length: 20 }, (_unused, index) =>
          createCard(`flat/${index}.md`, `Flat ${index}`),
        ),
        generation: 1,
        sequenceRevision: 1,
      };
    });
    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();

    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 700;
    list.dispatchEvent(new Event("scroll"));
    await tick();
    const rowBefore = target.querySelector(".fce-wall-row");

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: state.cards.records.map((card) => ({ ...card, previewHtml: "<p>Refreshed</p>" })),
        hydrationRevision: 1,
      };
    });
    await tick();

    expect(list.scrollTop).toBe(700);
    expect(target.querySelector(".fce-wall-row")).toBe(rowBefore);

    await unmount(component);
  });

  it("requests hydration only for the paths of expanded groups", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const requests: HydrateViewportRequest[] = [];
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("g1/a.md", "Alpha"), createCard("g3/e.md", "Echo")],
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [
          createSegment("folder:g1", "g1", 0, 1),
          createSegment("folder:g2", "g2", 1, 4, true),
          createSegment("folder:g3", "g3", 1, 1),
        ],
        groupRevision: 1,
      };
    });
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onHydrateViewport: (request: HydrateViewportRequest) => requests.push(request),
      },
    });
    await tick();

    expect(requests.at(-1)?.paths).toEqual(["g1/a.md", "g3/e.md"]);
    expect(target.querySelectorAll(".fce-card-group-header")).toHaveLength(3);

    await unmount(component);
  });

  it("anchors a grouped-to-flat transition on card identity, not position", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const grouped = [
      "g1/a.md", "g1/b.md", "g1/c.md", "g1/d.md",
      "g2/e.md", "g2/f.md", "g2/g.md", "g2/h.md",
    ].map((path) => createCard(path, path));

    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: grouped,
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [
          createSegment("folder:g1", "g1", 0, 4),
          createSegment("folder:g2", "g2", 4, 4),
        ],
        groupRevision: 1,
      };
    });

    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();

    const list = target.querySelector<HTMLDivElement>(".fce-main-pane .fce-list");
    expect(list).not.toBeNull();
    // Two columns and two headers put g2/e.md's row at 928.
    list!.scrollTop = 950;
    list!.dispatchEvent(new Event("scroll"));
    await tick();

    // Search pause: grouping drops out and relevance reorders the sequence.
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [grouped[4], ...grouped.slice(0, 4), ...grouped.slice(5)],
        sequenceRevision: 2,
        groupSegments: [],
        groupRevision: 2,
      };
    });
    await tick();

    // The anchor was captured from a layout containing headers, so it must name
    // the card. Deciding from the incoming (empty) segments would capture a
    // positional ref and land on 486 instead.
    expect(list!.scrollTop).toBe(22);

    await unmount(component);
  });

  /**
   * The only case that drives the real Toolbar through the mounted panel. The
   * native sort & group menu is proven against a directly mounted Toolbar
   * elsewhere and the pass-through against a stub in
   * panel-toolbar-forwarding.svelte.test.ts; neither proves the two halves
   * together. This file is deliberately `vi.mock`-free, which is what lets the
   * real Toolbar render here with the shared obsidian mock's Menu.
   */
  it("routes a native sort & group menu collapse-all through to the host callback", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const received: Array<{ command: string; key?: string }> = [];
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: [createCard("g1/a.md", "Alpha"), createCard("g2/b.md", "Bravo")],
        generation: 1,
        sequenceRevision: 1,
        groupSegments: [createSegment("folder:g1", "g1", 0, 1), createSegment("folder:g2", "g2", 1, 1)],
        groupRevision: 1,
      };
      state.projection = {
        ...state.projection,
        group: { ...DEFAULT_GROUP_SPEC, dimension: "folder" },
        groupSegmentCount: 2,
      };
    });

    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onGroupCollapseCommand: (payload: { command: string; key?: string }) => {
          received.push(payload);
        },
      },
    });
    await tick();

    const trigger = document.querySelector<HTMLButtonElement>(".fce-toolbar-actions button.fce-sort-trigger");
    expect(trigger).not.toBeNull();
    trigger?.click();
    await tick();

    // The native Menu is captured by the shared obsidian mock rather than
    // mounted as DOM inside `target`.
    const menu = getObsidianMenuInstances().at(-1);
    expect(menu).toBeDefined();
    const collapseAll = menu!.items.find(
      (item) => (typeof item.title === "string" ? item.title : item.title.textContent) === "Collapse all",
    );
    expect(collapseAll).toBeDefined();
    expect(collapseAll?.disabled).toBe(false);

    collapseAll?.onClick?.(new MouseEvent("click"));

    expect(received).toEqual([{ command: "collapse-all" }]);

    await unmount(component);
  });

  it("forwards the choose-visible property command from the navigation pane", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const commands: Array<{ command: "choose-visible" | "clear-filters" }> = [];
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.nav = { ...state.nav, projection: propertiesNavProjection(), propertyFilterCount: 0 };
    });

    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel, onPropertyCommand: (payload: { command: "choose-visible" | "clear-filters" }) => commands.push(payload) },
    });
    await tick();

    const choose = target.querySelector<HTMLButtonElement>(".fce-nav-section-choose");
    expect(choose).not.toBeNull();
    choose?.click();
    await tick();

    expect(commands).toEqual([{ command: "choose-visible" }]);
    await unmount(component);
  });

  it("forwards the clear-filters property command when filters are active", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const commands: Array<{ command: "choose-visible" | "clear-filters" }> = [];
    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.nav = { ...state.nav, projection: propertiesNavProjection(), propertyFilterCount: 2 };
    });

    const component = mount(FolderCardPanel, {
      target,
      props: { panelModel, onPropertyCommand: (payload: { command: "choose-visible" | "clear-filters" }) => commands.push(payload) },
    });
    await tick();

    const clear = target.querySelector<HTMLButtonElement>(".fce-nav-section-clear");
    expect(clear).not.toBeNull();
    clear?.click();
    await tick();

    expect(commands).toEqual([{ command: "clear-filters" }]);
    await unmount(component);
  });

  it("renders the links section header and two leaves from the projected nav group", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.nav = { ...state.nav, projection: propertiesNavProjection() };
    });

    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();

    expect(target.querySelector('[data-nav-row-id="section:links"]')?.textContent).toContain("Links");
    expect(target.querySelector('[data-nav-row-id="links:outgoing"]')?.textContent).toContain("Outgoing links");
    expect(target.querySelector('[data-nav-row-id="links:backlinks"]')?.textContent).toContain("Backlinks");

    await unmount(component);
  });

  it("renders the property-filter empty message when no cards match the active filters", async () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const panelModel = createPanelModel(createInitialPanelState());
    panelModel.mutate((state) => {
      state.scope = { ...state.scope, emptyStateMessage: "No notes match the current property filters." };
    });

    const component = mount(FolderCardPanel, { target, props: { panelModel } });
    await tick();

    expect(target.textContent).toContain("No notes match the current property filters.");
    await unmount(component);
  });

  it("limits virtual extent to materialized records even when a larger legacy extent is present", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(createInitialPanelState());
    const paths = ["notes/a.md", "notes/b.md"];
    panelModel.mutate((state) => {
      state.cards = {
        ...state.cards,
        records: paths.map((path, index) => createCard(path, `Card ${index}`)),
        extentCount: 5,
        loading: false,
        generation: 1,
        sequenceRevision: 1,
      };
    });
    const hydratePaths: string[][] = [];
    const component = mount(FolderCardPanel, {
      target,
      props: {
        panelModel,
        onHydrateViewport: (detail: HydrateViewportRequest) => {
          hydratePaths.push([...detail.paths]);
        },
      },
    });
    await tick();

    expect(target.querySelectorAll(".fce-wall-row").length).toBe(2);
    const spacers = target.querySelectorAll<HTMLElement>(".fce-list .fce-virtual-spacer");
    const initialSpacerHeights = Array.from(spacers, (spacer) => Number.parseFloat(spacer.style.height || "0"));
    expect(initialSpacerHeights[0]).toBe(0);
    expect(initialSpacerHeights[1]).toBe(0);
    expect(hydratePaths.length).toBeGreaterThan(0);
    for (const requested of hydratePaths) expect(requested).toEqual(paths);

    panelModel.mutate((state) => {
      state.cards = { ...state.cards, extentCount: 1 };
    });
    await tick();
    const afterExtentChange = target.querySelectorAll<HTMLElement>(".fce-list .fce-virtual-spacer");
    expect(Array.from(afterExtentChange, (spacer) => Number.parseFloat(spacer.style.height || "0")))
      .toEqual(initialSpacerHeights);
    await unmount(component);
  });
});

function createTask(filePath: string, line: number, text: string, completed = false): TaskCardRecord {
  return {
    kind: "task",
    path: `${filePath}::L${line}`,
    filePath,
    file: {} as never,
    fileTitle: filePath.replace(/^.*\//, "").replace(/\.md$/, ""),
    fileOrder: 0,
    line,
    lineText: `- [${completed ? "x" : " "}] ${text}`,
    text,
    completed,
    statusChar: completed ? "x" : " ",
    dates: { created: null, done: null, due: null },
    children: [],
  };
}

function createTaskPanelState(tasks: TaskCardRecord[], taskStatus: "idle" | "building" | "ready" = "ready"): PanelModelState {
  const state = createInitialPanelState();
  state.cards = { ...state.cards, streamMode: "tasks", records: [], taskRecords: tasks, taskStatus, sequenceRevision: 1 };
  state.projection = {
    ...state.projection,
    viewMode: "tasks",
    taskViewAvailable: true,
    taskSort: { field: "due", direction: "asc" },
    taskGroup: { dimension: "none" },
  };
  return state;
}

describe("FolderCardPanel.svelte task stream", () => {
  const strings = getUiStrings("en");

  beforeEach(() => {
    document.body.innerHTML = "";
    ResizeObserverStub.reset();
    resetObsidianMenuInstances();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
    (globalThis as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver =
      ResizeObserverStub as never;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
  });

  function mountPanel(state: PanelModelState, props: Record<string, unknown> = {}) {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const panelModel = createPanelModel(state);
    const component = mount(FolderCardPanel, { target, props: { panelModel, ...props } });
    return { target, panelModel, component };
  }

  it("temporarily closes task guidance until re-entry and offers a separate opt-out", async () => {
    const onDismissTaskEditingTip = vi.fn();
    const state = createTaskPanelState([]);
    state.appearance.taskEditingTip = { editing: true, created: true, done: true };
    const { target, panelModel, component } = mountPanel(state, { onDismissTaskEditingTip });
    await tick();
    const tip = () => target.querySelector(".fce-task-editing-tip");
    expect(tip()?.textContent).toContain("Settings → Card Workspace → Tasks");
    expect(tip()?.textContent).toContain("Enhanced task editing");
    expect(tip()?.textContent).toContain("creation and completion dates");
    expect(tip()?.nextElementSibling?.classList.contains("fce-list-frame")).toBe(true);
    tip()!.querySelector<HTMLButtonElement>(".clickable-icon")!.click();
    await tick();
    expect(tip()).toBeNull();
    expect(onDismissTaskEditingTip).not.toHaveBeenCalled();
    panelModel.mutate(draft => { draft.cards = createInitialPanelState().cards; });
    await tick();
    expect(tip()).toBeNull();
    panelModel.mutate(draft => { draft.cards = createTaskPanelState([]).cards; });
    await tick();
    tip()!.querySelector<HTMLButtonElement>(".fce-task-tip-dismiss")!.click();
    await tick();
    expect(onDismissTaskEditingTip).toHaveBeenCalledOnce();
    expect(tip()).toBeNull();
    await unmount(component);
  });

  it("reflects just the missing task options as settings change", async () => {
    const { target, panelModel, component } = mountPanel(createTaskPanelState([]));
    await tick();
    const tip = () => target.querySelector(".fce-task-editing-tip");
    expect(tip()).toBeNull();
    for (const key of ["editing", "created", "done"] as const) {
      const taskEditingTip = { editing: false, created: false, done: false, [key]: true };
      panelModel.mutate(draft => { draft.appearance = { ...draft.appearance, taskEditingTip }; });
      await tick();
      expect(tip()?.textContent?.includes("Enhanced task editing")).toBe(key === "editing");
      expect(tip()?.textContent?.includes("creation dates")).toBe(key === "created");
      expect(tip()?.textContent?.includes("completion dates")).toBe(key === "done");
    }
    panelModel.mutate(draft => { draft.appearance = { ...draft.appearance, taskEditingTip: undefined }; });
    await tick();
    expect(tip()).toBeNull();
    await unmount(component);
  });

  it("updates date colors from appearance without requesting note hydration", async () => {
    const onHydrateViewport = vi.fn();
    const { target, panelModel, component } = mountPanel(createTaskPanelState([createTask("notes/a.md", 2, "Ship it")]), { onHydrateViewport });
    await tick();
    panelModel.mutate(state => {
      state.appearance = { ...state.appearance, taskDateColors: { created: "pink", done: "cyan", due: "yellow", overdue: "purple" } };
    });
    await tick();
    const shell = target.querySelector<HTMLElement>(".fce-shell")!;
    expect(shell.style.getPropertyValue("--fce-task-created-color")).toBe("var(--color-pink)");
    expect(shell.style.getPropertyValue("--fce-task-overdue-color")).toBe("var(--color-purple)");
    expect(onHydrateViewport).not.toHaveBeenCalled();
    await unmount(component);
  });

  it("renders task cards in virtual rows without hydration or image demand", async () => {
    const state = createTaskPanelState(Array.from({ length: 40 }, (_, i) => createTask(`notes/${i}.md`, i, `Task ${i}`)));
    state.appearance = { ...state.appearance, cardImageMode: "right" };
    const onHydrateViewport = vi.fn();
    const onImageViewport = vi.fn();
    const { target, component } = mountPanel(state, { onHydrateViewport, onImageViewport });
    await tick();
    const cards = target.querySelectorAll(".fce-task-card");
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.length).toBeLessThan(40);
    expect(target.querySelector(".fce-list")?.classList.contains("is-task-stream")).toBe(true);
    expect(target.querySelector(".fce-card:not(.fce-task-card)")).toBeNull();
    expect(target.querySelector(".fce-task-text")?.textContent).toBe("Task 0");
    expect(onHydrateViewport).not.toHaveBeenCalled();
    expect(onImageViewport).not.toHaveBeenCalled();
    await unmount(component);
  });

  it("shows a building state while the scope tasks are read", async () => {
    const { target, component } = mountPanel(createTaskPanelState([], "building"));
    await tick();
    const building = target.querySelector(".fce-task-building");
    expect(building?.textContent).toContain(strings.tasks.view.building);
    expect(building?.getAttribute("role")).toBe("status");
    expect(target.querySelector(".fce-list")?.getAttribute("aria-busy")).toBe("true");
    expect(target.textContent).not.toContain(strings.panel.loadingCards);
    await unmount(component);
  });

  it("distinguishes an empty scope from tasks hidden by search or filters", async () => {
    const { target, panelModel, component } = mountPanel(createTaskPanelState([]));
    await tick();
    expect(target.querySelector(".fce-task-empty")?.getAttribute("data-empty-reason")).toBe("scope");
    expect(target.textContent).toContain(strings.tasks.view.emptyScope);
    expect(target.textContent).not.toContain("No supported files found in this folder.");

    panelModel.mutate((draft) => { draft.search = { ...draft.search, query: "zzz", committedQuery: "zzz", status: "ready" }; });
    await tick();
    expect(target.textContent).toContain(strings.tasks.view.emptyFiltered);

    const onToolbarAction = vi.fn();
    await unmount(component);
    const filtered = createTaskPanelState([]);
    filtered.scope = {
      ...filtered.scope,
      browseFilterState: { tagCount: 1, propertyValueCount: 0, items: [{ kind: "tag", tag: "#work", label: "#work" } as never], canClearEmptyResult: true },
    };
    const second = mountPanel(filtered, { onToolbarAction });
    await tick();
    expect(second.target.querySelector(".fce-task-empty")?.getAttribute("data-empty-reason")).toBe("filtered");
    second.target.querySelector<HTMLButtonElement>(".fce-task-empty button")?.click();
    expect(onToolbarAction).toHaveBeenCalledWith({ action: "clear-browse-filters" });
    await unmount(second.component);
  });

  it("keeps the requested checkbox state while the host publishes the id as pending", async () => {
    const task = createTask("notes/a.md", 2, "Ship it");
    let model: ReturnType<typeof createPanelModel> | null = null;
    const onTaskToggle = vi.fn(({ id }: { id: string }) => {
      model?.mutate((draft) => { draft.cards = { ...draft.cards, pendingTaskIds: [id] }; });
    });
    const { target, panelModel, component } = mountPanel(createTaskPanelState([task]), { onTaskToggle });
    model = panelModel;
    await tick();
    const project = vi.spyOn(rowProjection, "projectPanelRows");
    const check = () => target.querySelector<HTMLButtonElement>(".fce-task-check")!;
    check().click();
    await tick();
    expect(onTaskToggle).toHaveBeenCalledWith(expect.objectContaining({ id: "notes/a.md::L2", completed: false }));
    expect(check().getAttribute("aria-checked")).toBe("true");
    expect(target.querySelector(".fce-task-row")?.classList.contains("is-pending")).toBe(true);

    // The index refresh replaces the content under the same id, then the host clears pending.
    panelModel.mutate((draft) => {
      draft.cards = { ...draft.cards, taskRecords: [createTask("notes/a.md", 2, "Shipped", true)], pendingTaskIds: [] };
    });
    await tick();
    expect(check().getAttribute("aria-checked")).toBe("true");
    expect(target.querySelector(".fce-task-row")?.classList.contains("is-pending")).toBe(false);
    expect(target.querySelector(".fce-task-row")?.classList.contains("is-completed")).toBe(true);
    expect(target.querySelector(".fce-task-text")?.textContent).toBe("Shipped");
    expect(project).not.toHaveBeenCalled();
    await unmount(component);
  });

  it("routes task open intents and the toolbar view switcher", async () => {
    const onTaskOpen = vi.fn();
    const onViewModeChange = vi.fn();
    const { target, component } = mountPanel(createTaskPanelState([createTask("notes/a.md", 2, "Ship it")]), { onTaskOpen, onViewModeChange });
    await tick();
    target.querySelector<HTMLElement>(".fce-task-text")!.click();
    expect(onTaskOpen).toHaveBeenCalledWith({ filePath: "notes/a.md", line: 2, lineText: "- [ ] Ship it" });
    target.querySelector<HTMLButtonElement>('.fce-view-mode-option[data-mode="cards"]')!.click();
    expect(onViewModeChange).toHaveBeenCalledWith({ mode: "cards" });
    await unmount(component);
  });

  it("routes More, right-click and keyboard actions from normal and sticky task group headers", async () => {
    const state = createTaskPanelState(Array.from({ length: 8 }, (_, i) => createTask("notes/a.md", i, `Task ${i}`)));
    state.cards.groupSegments = [createSegment("open", "Incomplete", 0, 8)];
    state.cards.taskGroupCounts = { open: 10 };
    const onToolbarAction = vi.fn(), onGroupCollapseCommand = vi.fn();
    const { target, component } = mountPanel(state, { onToolbarAction, onGroupCollapseCommand });
    await tick();
    const header = target.querySelector<HTMLButtonElement>(".fce-card-group-header")!;
    const more = target.querySelector<HTMLButtonElement>(".fce-group-more")!;
    more.click();
    expect(onToolbarAction).toHaveBeenLastCalledWith({ action: "task-group-menu", groupKey: "open", anchor: more, position: undefined });
    const rightClick = new MouseEvent("contextmenu", { clientX: 140, clientY: 80, bubbles: true, cancelable: true });
    header.dispatchEvent(rightClick);
    expect(rightClick.defaultPrevented).toBe(true);
    expect(onToolbarAction).toHaveBeenLastCalledWith({ action: "task-group-menu", groupKey: "open", anchor: more, position: { x: 140, y: 80 } });
    header.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
    expect(onToolbarAction).toHaveBeenLastCalledWith({ action: "task-group-menu", groupKey: "open", anchor: more, position: undefined });
    expect(onGroupCollapseCommand).not.toHaveBeenCalled();
    const list = target.querySelector<HTMLDivElement>(".fce-list")!;
    list.scrollTop = 20; list.dispatchEvent(new Event("scroll")); await tick();
    const pinned = target.querySelector<HTMLButtonElement>(".fce-sticky-group-header .fce-group-more")!;
    expect(pinned).not.toBeNull(); pinned.click();
    expect(onToolbarAction).toHaveBeenLastCalledWith({ action: "task-group-menu", groupKey: "open", anchor: pinned, position: undefined });
    expect(target.querySelector(".fce-wall-group-row.is-pinned-source")?.getAttribute("aria-hidden")).toBe("true");
    await unmount(component);
  });

  it("uses one column on phones and marks task cards as touch", async () => {
    const tasks = Array.from({ length: 6 }, (_, i) => createTask(`notes/${i}.md`, i, `Task ${i}`));
    const { target, component } = mountPanel(createTaskPanelState(tasks), { runtimeDevice: "phone" });
    await tick();
    expect(target.querySelector<HTMLElement>(".fce-wall-row-grid")?.getAttribute("style")).toContain("--fce-column-count: 1");
    expect(target.querySelector(".fce-task-card")?.classList.contains("is-touch")).toBe(true);
    await unmount(component);
  });

  it("returns to card rendering when the stream switches back", async () => {
    const { target, panelModel, component } = mountPanel(createTaskPanelState([createTask("notes/a.md", 2, "Ship it")]));
    await tick();
    expect(target.querySelector(".fce-task-card")).not.toBeNull();
    expect(target.querySelector(`button[aria-label="${strings.toolbar.actions.newNoteTitle}"]`)).toBeNull();
    panelModel.mutate((draft) => {
      draft.cards = { ...draft.cards, streamMode: "cards", taskRecords: [], records: [createCard("notes/a.md", "A note")], sequenceRevision: 2 };
      draft.projection = { ...draft.projection, viewMode: "cards" };
    });
    await tick();
    expect(target.querySelector(".fce-task-card")).toBeNull();
    expect(target.textContent).toContain("A note");
    expect(target.querySelector(`button[aria-label="${strings.toolbar.actions.newNoteTitle}"]`)).not.toBeNull();
    expect(target.querySelector(`button[aria-label="${strings.tasks.tools.status}"]`)).toBeNull();
    await unmount(component);
  });
});
