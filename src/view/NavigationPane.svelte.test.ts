import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, tick, unmount } from "svelte";
import { getUiStrings, type UiStrings } from "../i18n";
import { defaultNavSectionOrder } from "../navigation-section-order";
import type { PropertyFilterClause } from "../property-filter-settings";
import type { PanelNavState, PanelScopeState } from "./panel-model";
import {
  navigationPropertyId,
  navigationPropertyValueId,
  type NavigationIntent,
} from "./navigation-model";
import { resolveNavigationKey, resolveSeparatorWidth } from "./navigation-keyboard";
import { projectNavigation } from "./navigation-projection";
import type { PropertyFacet } from "./property-facets";
import { DragSession } from "./drag-session";
import type { CardDropTarget } from "./card-drop";
import NavigationPane from "./NavigationPane.svelte";
import NavigationPaneHarness from "../__mocks__/NavigationPaneHarness.svelte";
import type { NavContextMenuPayload } from "./types";

const components: Array<Record<string, unknown>> = [];
const originalRect = HTMLElement.prototype.getBoundingClientRect;
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

function projection(
  query = "",
  sectionOrder = defaultNavSectionOrder(),
  linksDisabled = true,
  browseFiltersDisabled = false,
  icons: Pick<Parameters<typeof projectNavigation>[0], "iconDefaults" | "iconOverrides"> = {},
) {
  return projectNavigation({
    ...icons,
    query,
    scope: browseFiltersDisabled
      ? { kind: "box", boxId: "box-1" }
      : { kind: "folder", path: "notes", includeSubfolders: true },
    activeTags: ["work"], selectedPath: "notes/A.md",
    favorites: [{ kind: "file", ref: "notes/A.md", label: "A", icon: "file-text", count: 0, missing: false }],
    folders: [
      { name: "/", path: "/", depth: 0, directCount: 1, recursiveCount: 4, recursiveFolderCount: 2, children: [] },
      { name: "notes", path: "notes", depth: 0, directCount: 2, recursiveCount: 3, recursiveFolderCount: 1,
        children: [{ name: "child", path: "notes/child", depth: 1, directCount: 1, recursiveCount: 1, recursiveFolderCount: 0, children: [] }] },
    ],
    tags: [{ label: "work", displayTag: "Work", tag: "work", depth: 0, synthetic: false, children: [] }],
    boxes: [{ id: "box-1", name: "Inbox", cardCount: 2 }], tagCounts: { work: 2 },
    includeSubfolders: true,
    tagsDisabled: browseFiltersDisabled, propertiesDisabled: browseFiltersDisabled,
    sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
    sectionOrder,
    sectionLabels: {
      favorites: { label: "Favorites", emptyLabel: "No favorites yet — right-click an item to add one" },
      folders: { label: "Folders", emptyLabel: null }, tags: { label: "Tags", emptyLabel: null },
      properties: { label: "Properties", emptyLabel: "No properties selected — choose which properties to show" },
      boxes: { label: "Collections", emptyLabel: "No collections yet — right-click to create one" },
      templates: { label: "Templates", emptyLabel: "No templates yet" },
  links: { label: "Links", emptyLabel: null },
    },
    rootFolderLabel: "Root /",
    linksLeafLabels: { backlinks: "Backlinks", outgoing: "Outgoing links" }, linksDisabled,
    expansion: {
      folders: { manual: ["notes"], reveal: [], query: [], suppressed: [] },
      tags: { manual: [], reveal: [], query: [], suppressed: [] }, queryCollapsedSections: [],
    },
  });
}

function propertyFacet(overrides: Partial<PropertyFacet> = {}): PropertyFacet {
  return {
    key: "status",
    label: "Status",
    valuedCount: 2,
    missingCount: 1,
    values: [
      { ref: { kind: "text", value: "Open" }, label: "Open", count: 2 },
      { ref: { kind: "text", value: "Closed" }, label: "Closed", count: 1 },
      { ref: { kind: "missing" }, label: "Unassigned", count: 1 },
    ],
    ...overrides,
  };
}

function propertyProjection(options: {
  query?: string;
  clauses?: PropertyFilterClause[];
  facets?: PropertyFacet[];
} = {}) {
  return projectNavigation({
    query: options.query ?? "",
    scope: { kind: "folder", path: "notes", includeSubfolders: true },
    activeTags: ["work"], selectedPath: "notes/A.md",
    favorites: [{ kind: "file", ref: "notes/A.md", label: "A", icon: "file-text", count: 0, missing: false }],
    folders: [
      { name: "/", path: "/", depth: 0, directCount: 1, recursiveCount: 4, recursiveFolderCount: 2, children: [] },
      { name: "notes", path: "notes", depth: 0, directCount: 2, recursiveCount: 3, recursiveFolderCount: 1,
        children: [{ name: "child", path: "notes/child", depth: 1, directCount: 1, recursiveCount: 1, recursiveFolderCount: 0, children: [] }] },
    ],
    tags: [{ label: "work", displayTag: "Work", tag: "work", depth: 0, synthetic: false, children: [] }],
    boxes: [{ id: "box-1", name: "Inbox", cardCount: 2 }], tagCounts: { work: 2 },
    includeSubfolders: true, tagsDisabled: false, propertiesDisabled: false,
    sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
    sectionOrder: defaultNavSectionOrder(),
    sectionLabels: {
      favorites: { label: "Favorites", emptyLabel: "No favorites yet — right-click an item to add one" },
      folders: { label: "Folders", emptyLabel: null }, tags: { label: "Tags", emptyLabel: null },
      properties: { label: "Properties", emptyLabel: "No properties selected — choose which properties to show" },
      boxes: { label: "Collections", emptyLabel: "No collections yet — right-click to create one" },
      templates: { label: "Templates", emptyLabel: "No templates yet" },
  links: { label: "Links", emptyLabel: null },
    },
    rootFolderLabel: "Root /",
    linksLeafLabels: { backlinks: "Backlinks", outgoing: "Outgoing links" }, linksDisabled: true,
    expansion: {
      folders: { manual: ["notes"], reveal: [], query: [], suppressed: [] },
      tags: { manual: [], reveal: [], query: [], suppressed: [] }, queryCollapsedSections: [],
      properties: { manual: ["status", "priority"], reveal: [], query: [], suppressed: [] },
    },
    properties: options.facets ?? [propertyFacet()],
    propertyClauses: options.clauses ?? [],
  });
}

function nav(overrides: Partial<PanelNavState> = {}): PanelNavState {
  return {
    folderTree: [], favorites: [], boxSummaries: [], paneWidth: 240, layoutMode: "dual", visible: true,
    sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false }, showItemCounts: true,
    filterVisible: true, tooltipSide: "right", propertyFilterCount: 0, projection: projection(), query: "", focusId: "section:favorites",
    focusRequest: null, revealRequest: null,
    ...overrides,
  };
}

const scope: PanelScopeState = {
  displayPath: "notes", includeSubfolders: true, activeBoxId: null, activeBoxName: null,
  boxExcludedCount: 0, emptyStateMessage: "",
  sourceIdentity: "folder:notes:true", browseTagFilterEnabled: true,
  browsePropertyFilterEnabled: true, supportsIncludeSubfolders: true, supportsBoxRuleSeeding: true,
};

const boxScopeState: PanelScopeState = {
  ...scope,
  activeBoxId: "box-1",
  sourceIdentity: "box:box-1", browseTagFilterEnabled: true,
  browsePropertyFilterEnabled: true, supportsIncludeSubfolders: false, supportsBoxRuleSeeding: false,
};

function render(options: {
  viewMode?: "cards" | "tasks";
  onViewModeChange?: (payload: { mode: "cards" | "tasks" }) => void;
  dragSession?: DragSession;
  onDropCards?: (target: CardDropTarget, paths: string[]) => void;
  nav?: PanelNavState;
  scope?: PanelScopeState;
  activeFilterTags?: string[];
  strings?: UiStrings;
  onIntent?: (intent: NavigationIntent) => void;
  onMenu?: (payload: NavContextMenuPayload) => void;
  onPropertyCommand?: (payload: { command: "choose-visible" | "clear-filters" }) => void;
  onResize?: (width: number) => void;
  newStreamGesture?: boolean;
} = {}) {
  const target = document.createElement("div");
  target.className = "folder-card-view";
  document.body.appendChild(target);
  const component = mount(NavigationPane, { target, props: {
    viewMode: options.viewMode, onViewModeChange: options.onViewModeChange,
    strings: options.strings ?? getUiStrings("en"), nav: options.nav ?? nav(), scope: options.scope ?? scope,
    activeFilterTags: options.activeFilterTags ?? ["work"], onNavigationIntent: options.onIntent,
    onNavContextMenu: options.onMenu, onPropertyCommand: options.onPropertyCommand,
    onNavPaneResize: options.onResize, dragSession: options.dragSession, onDropCards: options.onDropCards,
    newStreamGesture: options.newStreamGesture,
  } });
  components.push(component);
  return component;
}

function renderHarness(initialNav: PanelNavState, onIntent: (intent: NavigationIntent) => void) {
  const target = document.createElement("div");
  target.className = "folder-card-view";
  document.body.appendChild(target);
  const component = mount(NavigationPaneHarness, {
    target,
    props: { initialNav, scope, activeFilterTags: ["work"], onIntent },
  });
  components.push(component);
  return component as typeof component & { setNav: (next: PanelNavState) => void };
}

function row(id: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-nav-row-id="${id}"]`)!;
}

/** Property row IDs embed JSON-encoded text (quotes/brackets); find them by value, not CSS selector. */
function findRow(id: string): HTMLElement {
  const match = Array.from(document.querySelectorAll<HTMLElement>("[data-nav-row-id]"))
    .find((node) => node.dataset.navRowId === id);
  if (!match) throw new Error(`navigation row not found: ${id}`);
  return match;
}

describe("NavigationPane projected ARIA tree", () => {
  beforeEach(() => { document.body.innerHTML = ""; });
  afterEach(async () => {
    await Promise.all(components.splice(0).map((component) => unmount(component)));
    document.body.innerHTML = "";
    HTMLElement.prototype.getBoundingClientRect = originalRect;
    if (originalScrollIntoView) HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    vi.useRealTimers();
  });

  it.each(["en", "zh"] as const)("switches the global expansion button with projected section state (%s)", async (language) => {
    const intents: NavigationIntent[] = [];
    const strings = getUiStrings(language);
    render({ strings, onIntent: (intent) => intents.push(intent) });
    await tick();
    const button = document.querySelector<HTMLButtonElement>(".fce-nav-toggle-all")!;
    expect(button.getAttribute("aria-label")).toBe(strings.toolbar.navPane.collapseAll);
    button.click();
    expect(intents).toContainEqual({ type: "toggle-all-navigation" });
    await unmount(components.pop()!);
    const collapsed = projection();
    collapsed.sections = collapsed.sections.map((section) => ({ ...section, expanded: false }));
    collapsed.rows = collapsed.rows.filter((row) => row.kind === "section").map((row) => ({ ...row, expanded: false }));
    render({ strings, nav: nav({ projection: collapsed }), onIntent: (intent) => intents.push(intent) });
    await tick();
    const expand = document.querySelector<HTMLButtonElement>(".fce-nav-toggle-all")!;
    expect(expand.getAttribute("aria-label")).toBe(strings.toolbar.navPane.expandAll);
    expand.click();
    expect(intents.filter((intent) => intent.type === "toggle-all-navigation")).toHaveLength(2);
  });

  it("disables global expansion when no navigation sections are shown", async () => {
    render({ nav: nav({ projection: { ...projection(), sections: [], rows: [], allSectionsHidden: true } }) });
    await tick();
    expect(document.querySelector<HTMLButtonElement>(".fce-nav-toggle-all")!.disabled).toBe(true);
  });

  it("defines every tree key without handling Tab or unrelated host keys", () => {
    const rows = projection().rows;
    const command = (key: string, rowId: string, shiftKey = false) =>
      resolveNavigationKey({ key, shiftKey }, rows, rowId);
    expect(command("ArrowDown", "section:favorites")).toEqual({ type: "focus", rowId: "favorite:file:notes/A.md" });
    expect(command("ArrowUp", "favorite:file:notes/A.md")).toEqual({ type: "focus", rowId: "section:favorites" });
    expect(command("Home", "box:box-1")).toEqual({ type: "focus", rowId: "section:favorites" });
    expect(command("End", "section:favorites")).toEqual({ type: "focus", rowId: "section:templates" });
    expect(command("ArrowRight", "section:favorites")).toEqual({ type: "focus", rowId: "favorite:file:notes/A.md" });
    expect(command("ArrowRight", "folder:notes")).toEqual({ type: "focus", rowId: "folder:notes/child" });
    expect(command("ArrowLeft", "folder:notes/child")).toEqual({ type: "focus", rowId: "folder:notes" });
    expect(command("ArrowLeft", "folder:notes")).toEqual({ type: "expand", rowId: "folder:notes", expanded: false });
    expect(command("Enter", "tag:work")).toEqual({ type: "activate", rowId: "tag:work", mode: "ordinary" });
    expect(command(" ", "tag:work")).toEqual({ type: "activate", rowId: "tag:work", mode: "additive" });
    expect(command("ContextMenu", "tag:work")).toEqual({ type: "menu", rowId: "tag:work" });
    expect(command("F10", "tag:work", true)).toEqual({ type: "menu", rowId: "tag:work" });
    expect(command("Tab", "tag:work")).toBeNull();
    expect(resolveSeparatorWidth("ArrowRight", 240, false, true)).toBe(232);
    expect(resolveSeparatorWidth("ArrowLeft", 160, false, false)).toBeNull();
  });

  it("renders one flat tree with one roving target and no sequential embedded controls", () => {
    render();
    expect(document.querySelectorAll('[role="tree"]')).toHaveLength(1);
    const items = Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    expect(items.filter((item) => item.tabIndex === 0).map((item) => item.dataset.navRowId)).toEqual(["section:favorites"]);
    expect(Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"] button')).every((button) => button.tabIndex === -1)).toBe(true);
    expect(row("folder:notes").getAttribute("aria-current")).toBe("page");
    expect(row("tag:work").getAttribute("aria-checked")).toBe("true");
    expect(row("favorite:file:notes/A.md").hasAttribute("aria-current")).toBe(false);
    expect(row("favorite:file:notes/A.md").hasAttribute("aria-checked")).toBe(false);
    expect(row("folder:notes/child").hasAttribute("aria-expanded")).toBe(false);
    expect(row("folder:").querySelector(".fce-tree-label")?.textContent).toBe("Root /");
    expect(row("folder:notes").querySelector(".fce-tree-label")?.textContent).toBe("notes");
    expect(document.querySelector('[role="tree"]')?.hasAttribute("aria-label")).toBe(false);
    expect(document.querySelector('[role="tree"]')?.hasAttribute("aria-labelledby")).toBe(true);
  });

  it("restores 1.1.5 item hover tooltips instead of the pane accessible name", async () => {
    render();
    await tick();
    expect(row("folder:").getAttribute("data-tooltip")).toBe("4 files, 2 folders");
    expect(row("folder:notes").getAttribute("data-tooltip")).toBe("3 files, 1 folder");
    expect(row("tag:work").getAttribute("data-tooltip")).toBe("2 files, 0 subtags");
    expect(row("box:box-1").getAttribute("data-tooltip")).toBe("2 files");
    expect(row("favorite:file:notes/A.md").getAttribute("data-tooltip")).toBe("A");
    expect(row("section:favorites").getAttribute("data-tooltip")).toBeNull();
  });

  it.each([true, false])("shows zero note counts only when counts are enabled=%s", async (enabled) => {
    const projected = projection();
    const properties = propertyProjection().rows.filter(row => row.kind === "property" || row.kind === "property-value");
    projected.rows = [...projected.rows, ...properties].map(row => ({ ...row, count: 0 }));
    render({ nav: nav({ projection: projected, showItemCounts: enabled }) });
    await tick();
    for (const id of ["folder:notes", "tag:work", "box:box-1", navigationPropertyId("status"),
      navigationPropertyValueId("status", { kind: "text", value: "Open" })]) {
      const item = Array.from(document.querySelectorAll<HTMLElement>("[data-nav-row-id]")).find(node => node.dataset.navRowId === id)!;
      expect(item.querySelector(".fce-nav-row-count")?.textContent ?? null).toBe(enabled ? "0" : null);
    }
    // Direction/template leaves have no note count; section summaries mean active filters.
    expect(row("links:backlinks").querySelector(".fce-nav-row-count")).toBeNull();
    expect(row("section:properties").querySelector(".fce-nav-row-count")).toBeNull();
    expect(row("section:tags").querySelector(".fce-nav-row-count")?.textContent).toBe("1");
  });

  it("keeps count tooltips when the visible count badges are hidden", async () => {
    render({ nav: nav({ showItemCounts: false }) });
    await tick();
    expect(row("folder:notes").querySelector(".fce-nav-row-count")).toBeNull();
    expect(row("folder:notes").getAttribute("data-tooltip")).toBe("3 files, 1 folder");
    expect(row("tag:work").getAttribute("data-tooltip")).toBe("2 files, 0 subtags");
  });

  it("groups collapse, search and send above the next-line input", async () => {
    render();
    await tick();
    const filter = document.querySelector<HTMLElement>(".fce-nav-filter")!;
    expect(Array.from(filter.children).map((child) => child.tagName)).toEqual(["LABEL", "INPUT"]);
    expect(filter.classList.contains("fce-toolbar-search")).toBe(true);
    expect(filter.parentElement?.classList.contains("fce-toolbar-search-row")).toBe(true);
    expect(filter.querySelector("input")?.classList.contains("fce-search-input")).toBe(true);
    expect(filter.querySelector("input")?.getAttribute("role")).not.toBe("combobox");
    const actions = document.querySelector<HTMLElement>(".fce-nav-pane-header-group")!;
    expect(Array.from(actions.children).map((button) => button.getAttribute("data-icon"))).toEqual([null, "chevrons-down-up", "search", "send"]);
    expect(document.querySelector<HTMLElement>(".fce-nav-search-toggle")?.dataset.icon).toBe("search");
    expect(filter.querySelector(".fce-nav-filter-clear")).toBeNull();

    render({ nav: nav({ query: "work", projection: projection("work") }) });
    await tick();
    const populatedFilter = document.querySelectorAll<HTMLElement>(".fce-nav-filter")[1]!;
    expect(Array.from(populatedFilter.children).map((child) => child.tagName)).toEqual(["LABEL", "INPUT", "BUTTON"]);
    expect(populatedFilter.querySelector<HTMLButtonElement>(".fce-nav-filter-clear")?.getAttribute("aria-label")).toBe("Clear navigation filter");
  });

  it.each(["en", "zh"] as const)("only offers new template creation on the %s section header", (language) => {
    const intents: NavigationIntent[] = [];
    render({ strings: getUiStrings(language), onIntent: (intent) => intents.push(intent) });
    const buttons = row("section:templates").querySelectorAll<HTMLButtonElement>(".fce-nav-section-create");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute("aria-label")).toBe(getUiStrings(language).noteInput.newTemplate);
    buttons[0]?.click();
    expect(intents).toEqual([{ type: "template-command", command: "new" }]);
  });

  it("toggles the hidden filter, focuses it after host publication, and sends the owning window", async () => {
    const intents: NavigationIntent[] = [];
    let current = nav({ filterVisible: false });
    const component = renderHarness(current, (intent) => {
      intents.push(intent);
      if (intent.type === "filter-toggle") {
        current = { ...current, filterVisible: !current.filterVisible, query: "" };
        component.setNav(current);
      }
    });
    await tick();
    expect(document.querySelector(".fce-nav-filter-input")).toBeNull();
    document.querySelector<HTMLButtonElement>(".fce-nav-search-toggle")!.click();
    await tick(); await tick();
    expect(document.activeElement).toBe(document.querySelector(".fce-nav-filter-input"));
    document.querySelector<HTMLButtonElement>(".fce-nav-search-toggle")!.click();
    await tick();
    expect(document.querySelector(".fce-nav-filter-input")).toBeNull();
    const send = document.querySelector<HTMLButtonElement>(".fce-nav-quick-input")!;
    send.click();
    expect(intents).toContainEqual({ type: "quick-input", win: send.ownerDocument.defaultView });
    expect(send.dataset.icon).toBe("send");
  });

  it("expands a hidden filter before acknowledging menu focus return", async () => {
    const intents: NavigationIntent[] = [];
    let current = nav({ filterVisible: false, focusRequest: { token: 10, rowId: "navigation-filter" } });
    const component = renderHarness(current, (intent) => {
      intents.push(intent);
      if (intent.type === "filter-show") { current = { ...current, filterVisible: true }; component.setNav(current); }
    });
    await tick(); await tick(); await tick();
    expect(document.activeElement).toBe(document.querySelector(".fce-nav-filter-input"));
    expect(intents).toContainEqual({ type: "filter-show" });
    expect(intents.filter((intent) => intent.type === "focus-return-consumed")).toEqual([{ type: "focus-return-consumed", token: 10 }]);
  });

  it("prefers a restored visible current range when the tree is entered for the first time", async () => {
    const intents: NavigationIntent[] = [];
    const restored = projection();
    const loading = {
      ...restored,
      rows: restored.rows.filter((candidate) => candidate.kind === "section" || candidate.section !== "folders"),
    };
    const component = renderHarness(
      nav({ focusId: null, projection: loading }),
      (intent) => intents.push(intent),
    );
    await tick(); await tick();
    expect(row("section:favorites").tabIndex).toBe(0);
    expect(intents).not.toContainEqual(expect.objectContaining({ type: "focus" }));

    component.setNav(nav({ focusId: null, projection: restored }));
    await tick(); await tick();
    expect(row("section:favorites").tabIndex).toBe(-1);
    expect(row("folder:notes").tabIndex).toBe(0);
    expect(intents).not.toContainEqual(expect.objectContaining({ type: "focus" }));

    const input = document.querySelector<HTMLInputElement>('input[aria-label="Filter navigation"]')!;
    input.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    input.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(row("folder:notes"));
    expect(intents).toContainEqual({ type: "focus", rowId: "folder:notes" });
  });

  it("keeps forward filter Tab inside its own mounted navigation instance", async () => {
    const firstIntents: NavigationIntent[] = [];
    const secondIntents: NavigationIntent[] = [];
    render({ nav: nav({ focusId: null }), onIntent: (intent) => firstIntents.push(intent) });
    render({ nav: nav({ layoutMode: "single", focusId: "box:box-1" }), onIntent: (intent) => secondIntents.push(intent) });
    await tick();
    const [firstView, secondView] = Array.from(document.querySelectorAll<HTMLElement>(".folder-card-view"));
    const firstInput = firstView.querySelector<HTMLInputElement>('input[aria-label="Filter navigation"]')!;
    const localCurrent = firstView.querySelector<HTMLElement>('[data-nav-row-id="folder:notes"]')!;
    const foreignBack = secondView.querySelector<HTMLButtonElement>(".fce-nav-header-button")!;
    foreignBack.focus(); firstInput.focus();

    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    firstInput.dispatchEvent(tab);

    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(localCurrent);
    expect(document.activeElement).not.toBe(foreignBack);
    expect(firstIntents).toContainEqual({ type: "focus", rowId: "folder:notes" });
    expect(secondIntents).toEqual([]);
  });

  it("uses the local fallback but leaves backward, hidden, and no-result Tab native", async () => {
    const base = projection();
    const withoutCurrent = { ...base, rows: base.rows.filter((candidate) => candidate.kind !== "folder") };
    render({ nav: nav({ focusId: null, projection: withoutCurrent }) });
    render({ nav: nav({ visible: false, focusId: null }) });
    render({ nav: nav({ focusId: null, query: "missing", projection: projection("missing") }) });
    await tick();
    const [fallbackView, hiddenView, emptyView] = Array.from(document.querySelectorAll<HTMLElement>(".folder-card-view"));
    const fallbackInput = fallbackView.querySelector<HTMLInputElement>('input[aria-label="Filter navigation"]')!;
    const fallback = fallbackView.querySelector<HTMLElement>('[data-nav-row-id="section:favorites"]')!;
    fallbackInput.focus();
    const forward = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    fallbackInput.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(fallback);

    fallbackInput.focus();
    const backward = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    fallbackInput.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(false);
    const hiddenTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    hiddenView.querySelector<HTMLInputElement>('input[aria-label="Filter navigation"]')!.dispatchEvent(hiddenTab);
    expect(hiddenTab.defaultPrevented).toBe(false);
    const emptyTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    emptyView.querySelector<HTMLInputElement>('input[aria-label="Filter navigation"]')!.dispatchEvent(emptyTab);
    expect(emptyTab.defaultPrevented).toBe(false);
  });

  it("keeps current range, checked filter, and active file semantics independent", () => {
    render();
    const range = row("folder:notes");
    const checked = row("tag:work");
    const file = row("favorite:file:notes/A.md");
    expect(range.classList.contains("is-current-range")).toBe(true);
    expect(range.classList.contains("is-checked-filter")).toBe(false);
    expect(range.hasAttribute("aria-checked")).toBe(false);
    expect(checked.classList.contains("is-checked-filter")).toBe(true);
    expect(checked.classList.contains("is-current-range")).toBe(false);
    expect(checked.hasAttribute("aria-current")).toBe(false);
    expect(checked.querySelector(".fce-tree-button")?.hasAttribute("aria-checked")).toBe(false);
    expect(file.classList.contains("is-active-file")).toBe(true);
    expect(file.classList.contains("is-current-range")).toBe(false);
    expect(file.classList.contains("is-checked-filter")).toBe(false);
    expect(file.hasAttribute("aria-current")).toBe(false);
    expect(file.hasAttribute("aria-checked")).toBe(false);
    expect(document.querySelector(".fce-tree-row.is-selected")).toBeNull();
  });

  it("renders occupied blank-query section copy in order and hides it for query no-results", async () => {
    const base = projection();
    const emptyRows = base.rows.filter((candidate) => candidate.kind === "section" || candidate.section === "folders");
    render({
      nav: nav({ projection: { ...base, rows: emptyRows } }),
      scope: boxScopeState,
      activeFilterTags: [],
    });
    expect(Array.from(document.querySelectorAll<HTMLElement>("[data-nav-empty-section]")).map((node) => [
      node.dataset.navEmptySection, node.textContent?.trim(),
    ])).toEqual([
      ["favorites", "No favorites yet — right-click an item to add one"],
      ["tags", "No tags found"],
      ["properties", "No properties selected — choose which properties to show"],
      ["boxes", "No collections yet — right-click to create one"],
      ["templates", "No templates yet"],
    ]);
    await unmount(components.pop()!);
    render({ nav: nav({ projection: { ...base, rows: emptyRows } }), activeFilterTags: [] });
    expect(document.querySelector('[data-nav-empty-section="tags"]')?.textContent?.trim()).toBe("No tags found");
    await unmount(components.pop()!);
    const noMatch = projection("does-not-exist");
    render({ nav: nav({ query: "does-not-exist", projection: noMatch }) });
    expect(document.querySelector(".fce-nav-no-results")?.textContent).toBe("No navigation items found");
    expect(document.querySelector("[data-nav-empty-section]")).toBeNull();
  });

  it("keeps ordinary empty copy instead of a pending metadata presentation", async () => {
    const strings = getUiStrings("en");
    const base = projection();
    const emptyRows = base.rows.filter((candidate) => candidate.kind === "section" || candidate.section === "folders");
    render({
      nav: nav({ projection: { ...base, rows: emptyRows } }),
      activeFilterTags: [],
    });
    expect(document.querySelector('[data-nav-empty-section="tags"]')?.textContent?.trim()).toBe("No tags found");
    expect(document.querySelector('[data-nav-empty-section="properties"]')?.textContent?.trim())
      .toBe(strings.property.sectionEmpty);
    await unmount(components.pop()!);
  });

  it("retains muted metadata rows and keeps their filters dormant in a links scope", async () => {
    render({
      nav: nav({ projection: projection("", defaultNavSectionOrder(), true, true) }),
      scope: { ...boxScopeState, activeBoxId: null, sourceIdentity: "links:notes/a.md:backlinks", browseTagFilterEnabled: false, browsePropertyFilterEnabled: false },
      activeFilterTags: ["work"],
    });

    expect(document.querySelector('[data-nav-row-id="tag:work"]')?.getAttribute("aria-disabled")).toBe("true");
    expect(document.querySelector('[data-nav-row-id="tag:work"]')?.classList.contains("is-muted")).toBe(true);
    expect(document.querySelector("[data-nav-row-id^=\"property:\"]")).toBeNull();
    expect(document.querySelector('[data-nav-empty-section="tags"]')).toBeNull();
    expect(document.querySelector('[data-nav-empty-section="properties"]')?.textContent?.trim())
      .toBe("No properties selected — choose which properties to show");
    // Dormant tag filters keep the header clear button as the explicit escape hatch.
    expect(document.querySelector(".fce-tag-menu .fce-nav-section-clear")).not.toBeNull();
    expect(document.querySelector("[data-nav-row-id=\"section:tags\"]")).not.toBeNull();
    expect(document.querySelector("[data-nav-row-id=\"section:properties\"]")).not.toBeNull();
  });

  it("keeps the first visible section as the tree's first child so filtered sections drop their separator", () => {
    render();
    const tree = document.querySelector<HTMLElement>('[role="tree"]')!;
    expect(tree.firstElementChild?.getAttribute("data-nav-row-id")).toBe("section:favorites");
    unmount(components.pop()!);
    document.body.innerHTML = "";
    const filtered = projection("child");
    expect(filtered.rows.filter((candidate) => candidate.kind === "section").map((candidate) => candidate.id))
      .toEqual(["section:folders"]);
    render({ nav: nav({ query: "child", projection: filtered, focusId: "section:folders" }) });
    const filteredTree = document.querySelector<HTMLElement>('[role="tree"]')!;
    expect(filteredTree.firstElementChild?.getAttribute("data-nav-row-id")).toBe("section:folders");
    expect(filteredTree.firstElementChild?.classList.contains("is-section")).toBe(true);
  });

  it("keeps focus and section chrome when projected section order changes", async () => {
    const focusId = "folder:notes";
    const component = renderHarness(nav({ focusId, projection: projection() }), () => undefined);
    await tick();
    expect(row(focusId).tabIndex).toBe(0);

    const reordered = ["boxes", "tags", "folders", "favorites"] as const;
    component.setNav(nav({ focusId, projection: projection("", [...reordered]) }));
    await tick();

    // C2: the stored old four-section order gains Properties before Boxes.
    expect(document.querySelectorAll('[role="tree"]')).toHaveLength(1);
    const tree = document.querySelector<HTMLElement>('[role="tree"]')!;
    expect(tree.firstElementChild?.getAttribute("data-nav-row-id")).toBe("section:properties");
    const sectionRows = Array.from(document.querySelectorAll<HTMLElement>('[data-nav-row-id^="section:"]'));
    expect(sectionRows.map((node) => node.dataset.navRowId)).toEqual([
      "section:properties", "section:boxes", "section:tags", "section:folders", "section:favorites", "section:links", "section:templates",
    ]);
    expect(sectionRows.every((node) => node.classList.contains("is-section"))).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]'))
      .filter((item) => item.tabIndex === 0)
      .map((item) => item.dataset.navRowId)).toEqual([focusId]);
  });

  it("maps traversal, expansion, activation, additive Space, and keyboard menu keys", async () => {
    const intents: NavigationIntent[] = [];
    const menus: NavContextMenuPayload[] = [];
    render({ onIntent: (intent) => intents.push(intent), onMenu: (payload) => menus.push(payload) });
    const first = row("section:favorites");
    first.focus();
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    row("folder:notes").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    row("tag:work").dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    row("box:box-1").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    row("box:box-1").dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
    await tick();
    expect(intents).toContainEqual({ type: "focus", rowId: "favorite:file:notes/A.md" });
    expect(intents).toContainEqual({ type: "set-expanded", rowId: "folder:notes", expanded: false });
    expect(intents).toContainEqual({ type: "activate", rowId: "tag:work", mode: "additive" });
    expect(intents).toContainEqual({ type: "activate", rowId: "box:box-1", mode: "ordinary" });
    expect(menus[0]).toMatchObject({ section: "boxes", scope: "item", itemId: "box-1", originId: "box:box-1", trigger: { kind: "position" } });
  });

  it("moves focus to an ancestor before publishing its descendant-removing collapse", () => {
    const intents: NavigationIntent[] = [];
    render({ onIntent: (intent) => intents.push(intent) });
    row("folder:notes/child").focus();
    row("folder:notes").querySelector<HTMLButtonElement>(".fce-tree-item-disclosure")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(row("folder:notes"));
    expect(intents.slice(-2)).toEqual([
      { type: "focus", rowId: "folder:notes" },
      { type: "set-expanded", rowId: "folder:notes", expanded: false },
    ]);
  });

  it("does not restore stale logical focus over a mounted disclosure", async () => {
    render({ nav: nav({ projection: propertyProjection(), focusId: "section:favorites" }) });
    const keyId = navigationPropertyId("status");
    const disclosure = findRow(keyId).querySelector<HTMLButtonElement>(".fce-tree-item-disclosure")!;

    disclosure.focus();
    await tick(); await tick();

    expect(document.activeElement).toBe(disclosure);
  });

  it("gives a disclosure's owning row focus before publishing its toggle", () => {
    const intents: NavigationIntent[] = [];
    render({ nav: nav({ projection: propertyProjection() }), onIntent: (intent) => intents.push(intent) });
    const keyId = navigationPropertyId("status");
    const keyRow = findRow(keyId);
    const disclosure = keyRow.querySelector<HTMLButtonElement>(".fce-tree-item-disclosure")!;
    const focus = vi.spyOn(keyRow, "focus");

    disclosure.focus();
    disclosure.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

    expect(document.activeElement).toBe(keyRow);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(intents.slice(-2)).toEqual([
      { type: "focus", rowId: keyId },
      { type: "set-expanded", rowId: keyId, expanded: false },
    ]);
  });

  it("publishes filter input and keeps Escape focused without clearing, while respecting IME", async () => {
    const intents: NavigationIntent[] = [];
    render({ nav: nav({ query: "wor", projection: projection("wor") }), onIntent: (intent) => intents.push(intent) });
    await tick();
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Filter navigation"]')!;
    input.value = "work";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const composingEscape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    input.dispatchEvent(composingEscape);
    expect(composingEscape.defaultPrevented).toBe(false);
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    input.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(intents).toContainEqual({ type: "query-update", query: "work" });
    expect(intents.filter((intent) => intent.type === "query-clear")).toEqual([]);
  });

  it("uses equivalent pointer and positioned menu targets", () => {
    const menus: NavContextMenuPayload[] = [];
    render({ onMenu: (payload) => menus.push(payload) });
    const target = row("tag:work");
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 8, clientY: 9 }));
    target.querySelector<HTMLButtonElement>(".fce-nav-row-more")!.click();
    expect(menus.map(({ section, scope: menuScope, itemId, originId }) => ({ section, scope: menuScope, itemId, originId }))).toEqual([
      { section: "tags", scope: "item", itemId: "work", originId: "tag:work" },
      { section: "tags", scope: "item", itemId: "work", originId: "tag:work" },
    ]);
    expect(menus.map((payload) => payload.trigger.kind)).toEqual(["pointer", "position"]);
    expect(menus.every(Object.isFrozen)).toBe(true);
  });

  it("keeps owned section actions out of the tab order and omits the persistent Include control", () => {
    render({ scope: boxScopeState });
    expect(document.querySelector(".fce-nav-section-include")).toBeNull();
    expect(document.querySelector(".fce-favorites-menu .fce-nav-section-create")).toBeNull();
    expect(document.querySelector(".fce-folder-menu .fce-nav-section-create")).not.toBeNull();
    expect(document.querySelector(".fce-tag-menu .fce-nav-section-clear")).not.toBeNull();
    expect(document.querySelector(".fce-nav-box-menu .fce-nav-section-create")).not.toBeNull();
    expect(Array.from(document.querySelectorAll<HTMLElement>(".fce-nav-row-actions button"))
      .every((button) => button.tabIndex === -1)).toBe(true);
  });

  it("places counts and actions in one stable trailing slot", () => {
    render();
    const folder = row("folder:notes");
    const trailing = folder.querySelector<HTMLElement>(":scope > .fce-nav-row-trailing")!;
    const summary = trailing.querySelector<HTMLElement>(":scope > .fce-nav-row-summary")!;
    const actions = trailing.querySelector<HTMLElement>(":scope > .fce-nav-row-actions")!;

    expect(folder.querySelector(".fce-tree-button .fce-nav-row-count")).toBeNull();
    expect(summary.querySelector(".fce-nav-row-count")?.textContent).toBe("3");
    expect(actions.querySelector(".fce-nav-row-more")).not.toBeNull();
    expect(trailing.children).toEqual(expect.objectContaining({ length: 2 }));

    const tagHeader = row("section:tags");
    expect(tagHeader.querySelector(".fce-nav-row-summary .fce-nav-active-tag-count")?.textContent).toBe("1");
    expect(tagHeader.querySelector(".fce-nav-row-actions .fce-nav-section-clear")).not.toBeNull();
  });

  it("keeps expandable ancestors in hover affordance state while the pointer is in their subtree", async () => {
    render();
    await tick();
    const parent = row("folder:notes");
    const child = row("folder:notes/child");
    const identity = parent.querySelector(".fce-tree-item-identity");
    const chevron = parent.querySelector(".fce-tree-item-chevron");
    expect(identity).not.toBeNull();
    expect(chevron).not.toBeNull();
    expect(parent.classList.contains("is-subtree-hovered")).toBe(false);

    child.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    await tick();
    expect(parent.classList.contains("is-subtree-hovered")).toBe(true);
    expect(child.classList.contains("is-subtree-hovered")).toBe(true);
    expect(row("section:folders").classList.contains("is-subtree-hovered")).toBe(false);

    document.querySelector<HTMLElement>(".fce-nav-tree")?.dispatchEvent(new MouseEvent("pointerleave"));
    await tick();
    expect(parent.classList.contains("is-subtree-hovered")).toBe(false);
  });

  it("clears hover lineage when the filtered tree unmounts and remounts", async () => {
    const component = renderHarness(nav(), () => undefined);
    await tick();
    row("folder:notes/child").dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    await tick();
    expect(row("folder:notes").classList.contains("is-subtree-hovered")).toBe(true);

    component.setNav(nav({ query: "missing", projection: projection("missing") }));
    await tick();
    component.setNav(nav());
    await tick();
    expect(row("folder:notes").classList.contains("is-subtree-hovered")).toBe(false);
  });

  it("exposes and operates the keyboard separator including boundaries", () => {
    const widths: number[] = [];
    render({ onResize: (width) => widths.push(width) });
    const separator = document.querySelector<HTMLElement>('[role="separator"]')!;
    expect(separator.tabIndex).toBe(0);
    expect(separator.getAttribute("aria-valuemin")).toBe("160");
    expect(separator.getAttribute("aria-valuenow")).toBe("240");
    separator.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    separator.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true, cancelable: true }));
    separator.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    separator.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    separator.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(widths).toEqual([248, 216, 160, 480]);
  });

  it("cancels pointer resize without persisting the transient width", async () => {
    const widths: number[] = [];
    render({ onResize: (width) => widths.push(width) });
    const separator = document.querySelector<HTMLElement>('[role="separator"]')!;
    separator.setPointerCapture = vi.fn();
    separator.releasePointerCapture = vi.fn();
    const pointer = (type: string, clientX: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
      Object.defineProperty(event, "pointerId", { value: 7 });
      separator.dispatchEvent(event);
    };
    pointer("pointerdown", 100);
    pointer("pointermove", 180);
    await tick();
    expect(document.querySelector<HTMLElement>(".fce-nav-pane")?.style.width).toBe("320px");
    pointer("pointercancel", 180);
    await tick();
    expect(widths).toEqual([]);
    expect(document.querySelector<HTMLElement>(".fce-nav-pane")?.style.width).toBe("240px");
  });

  it("consumes a mounted reveal once without scrolling a fully visible row", async () => {
    const intents: NavigationIntent[] = [];
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    render({ nav: nav({ revealRequest: { token: 4, rowId: "folder:notes" } }), onIntent: (intent) => intents.push(intent) });
    await tick(); await tick();
    expect(scroll).not.toHaveBeenCalled();
    expect(intents).toContainEqual({ type: "reveal-consumed", token: 4 });
  });

  it.each(["en", "zh"])("shows the all-hidden recovery hint and returns menu focus to search in %s", async (language) => {
    const intents: NavigationIntent[] = [];
    const strings = getUiStrings(language);
    render({ strings, nav: nav({ focusId: null,
      projection: { normalizedQuery: "work", querying: true, sections: [], rows: [], noResults: true, allSectionsHidden: true },
      focusRequest: { token: 2, rowId: "navigation-filter" } }), onIntent: (intent) => intents.push(intent) });
    await tick(); await tick();
    expect(document.body.textContent).toContain(strings.navigationVisibility.allHidden);
    expect(document.activeElement).toBe(document.querySelector(".fce-nav-filter input"));
    expect(document.querySelector("[role=treeitem]")).toBeNull();
    expect(intents).toContainEqual({ type: "focus-return-consumed", token: 2 });
  });

  it("recovers a pending menu focus request after its row was hidden", async () => {
    render({ nav: nav({ focusId: "section:folders",
      projection: { ...projection(), rows: projection().rows.filter((row) => row.id !== "folder:notes") },
      focusRequest: { token: 3, rowId: "folder:notes" } }) });
    await tick(); await tick();
    expect(document.activeElement).toBe(row("section:folders"));
  });

  it("restores real DOM focus after a menu closes even when the tree no longer owns focus", async () => {
    const intents: NavigationIntent[] = [];
    render({
      nav: nav({ focusId: "tag:work", focusRequest: { token: 1, rowId: "tag:work" } }),
      onIntent: (intent) => intents.push(intent),
    });
    await tick(); await tick();
    expect(document.activeElement).toBe(row("tag:work"));
    expect(intents.filter((intent) => intent.type === "focus-return-consumed")).toEqual([
      { type: "focus-return-consumed", token: 1 },
    ]);
  });

  it("scrolls an out-of-bounds reveal nearest", async () => {
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.dataset.navRowId === "folder:notes") return { top: 120, bottom: 140, left: 0, right: 100 } as DOMRect;
      if (this.classList.contains("fce-nav-pane-sections")) return { top: 0, bottom: 100, left: 0, right: 100 } as DOMRect;
      return originalRect.call(this);
    };
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const consumed: NavigationIntent[] = [];
    render({ nav: nav({ revealRequest: { token: 5, rowId: "folder:notes" } }), onIntent: (intent) => consumed.push(intent) });
    await tick(); await tick();
    expect(scroll).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect(consumed).toContainEqual({ type: "reveal-consumed", token: 5 });
    expect(document.querySelector(".is-revealed")).toBeNull();
  });

  it.each([true, false])("centers and highlights an explicit folder reveal even when already visible=%s", async (visible) => {
    vi.useFakeTimers();
    const top = visible ? 70 : 170;
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.dataset.navRowId === "folder:notes/child") return { top, bottom: top + 20, height: 20, left: 0, right: 100 } as DOMRect;
      if (this.classList.contains("fce-nav-pane-sections")) return { top: 0, bottom: 100, height: 100, left: 0, right: 100 } as DOMRect;
      return originalRect.call(this);
    };
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const cardScroller = document.createElement("div");
    cardScroller.scrollTop = 88;
    document.body.append(cardScroller);
    const intents: NavigationIntent[] = [];
    const component = renderHarness(nav({ focusId: "folder:notes/child",
      focusRequest: { token: 1, rowId: "folder:notes/child" },
      revealRequest: { token: 1, rowId: "folder:notes/child", highlight: true } }),
      (intent) => intents.push(intent));
    await tick(); await tick();
    const target = row("folder:notes/child");
    expect(target.classList.contains("is-revealed")).toBe(true);
    expect(target.hasAttribute("aria-current")).toBe(false);
    expect(row("folder:notes").getAttribute("aria-current")).toBe("page");
    expect(document.activeElement).toBe(target);
    expect(document.querySelector<HTMLElement>(".fce-nav-pane-sections")!.scrollTop).toBe(top - 40);
    expect(cardScroller.scrollTop).toBe(88);
    expect(scroll).not.toHaveBeenCalled();
    expect(intents).toContainEqual({ type: "reveal-consumed", token: 1 });

    component.setNav(nav({ focusId: "folder:notes/child" }));
    await tick();
    vi.advanceTimersByTime(2000);
    await tick();
    expect(target.classList.contains("is-revealed")).toBe(true);
    component.setNav(nav({ focusId: "folder:notes/child",
      revealRequest: { token: 2, rowId: "folder:notes/child", highlight: true } }));
    await tick(); await tick();
    vi.advanceTimersByTime(400);
    await tick();
    expect(target.classList.contains("is-revealed")).toBe(true);
    vi.advanceTimersByTime(2000);
    await tick();
    expect(target.classList.contains("is-revealed")).toBe(false);
  });

  it("drops reveal emphasis and its timer when the target disappears or the pane unmounts", async () => {
    vi.useFakeTimers();
    const component = renderHarness(nav({ revealRequest: { token: 1, rowId: "folder:notes/child", highlight: true } }), () => undefined);
    await tick(); await tick();
    expect(row("folder:notes/child").classList.contains("is-revealed")).toBe(true);
    component.setNav(nav({ projection: { ...projection(), rows: projection().rows.filter((candidate) => candidate.id !== "folder:notes/child") } }));
    await tick(); await tick();
    expect(document.querySelector(".is-revealed")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    component.setNav(nav({ revealRequest: { token: 2, rowId: "folder:notes/child", highlight: true } }));
    await tick(); await tick();
    expect(row("folder:notes/child").classList.contains("is-revealed")).toBe(true);
    await unmount(components.pop()!);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("defers hidden reveal requests, consumes them once when visible, and rejects stale tokens", async () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const hidden: NavigationIntent[] = [];
    const component = renderHarness(
      nav({ visible: false, revealRequest: { token: 6, rowId: "folder:notes" } }),
      (intent) => hidden.push(intent),
    );
    await tick(); await tick();
    expect(hidden).not.toContainEqual({ type: "reveal-consumed", token: 6 });
    component.setNav(nav({ visible: true, revealRequest: { token: 6, rowId: "folder:notes" } }));
    await tick(); await tick();
    expect(hidden.filter((intent) => intent.type === "reveal-consumed")).toEqual([
      { type: "reveal-consumed", token: 6 },
    ]);
    component.setNav(nav({ visible: true, revealRequest: { token: 6, rowId: "folder:notes" } }));
    await tick(); await tick();
    expect(hidden.filter((intent) => intent.type === "reveal-consumed")).toHaveLength(1);
    component.setNav(nav({ visible: false, revealRequest: { token: 7, rowId: "folder:notes" } }));
    await tick(); await tick();
    component.setNav(nav({ visible: true, revealRequest: { token: 8, rowId: "folder:notes" } }));
    await tick(); await tick();
    expect(hidden).not.toContainEqual({ type: "reveal-consumed", token: 7 });
    expect(hidden.filter((intent) => intent.type === "reveal-consumed")).toEqual([
      { type: "reveal-consumed", token: 6 },
      { type: "reveal-consumed", token: 8 },
    ]);
  });

  it("omits the identity icon for rows whose content icon is none", async () => {
    render({ nav: nav({ projection: projection("", defaultNavSectionOrder(), true, false, {
      iconDefaults: { folder: { kind: "none", value: "" } },
    }) }) });
    await tick();

    expect(findRow("folder:notes").querySelector(".fce-tree-item-identity")).toBeNull();
    expect(findRow("folder:notes").querySelector(".fce-tree-label")?.textContent).toBe("notes");
    expect(findRow("tag:work").querySelector(".fce-tree-item-identity")).not.toBeNull();
  });

  it("renders property key and value rows inside the single navigation tree", async () => {
    const keyId = navigationPropertyId("status");
    const valueId = navigationPropertyValueId("status", { kind: "text", value: "Open" });
    render({ nav: nav({ projection: propertyProjection() }) });
    await tick();

    expect(document.querySelectorAll('[role="tree"]')).toHaveLength(1);
    expect(document.querySelectorAll(".fce-nav-pane-sections")).toHaveLength(1);

    const keyRow = findRow(keyId);
    expect(keyRow.getAttribute("aria-level")).toBe("2");
    expect(keyRow.classList.contains("fce-property-menu")).toBe(true);
    expect(keyRow.querySelector<HTMLElement>(".fce-tree-item-identity")?.dataset.icon).toBe("list");
    expect(keyRow.querySelector<HTMLButtonElement>("button.fce-tree-item-disclosure")).not.toBeNull();

    const valueRow = findRow(valueId);
    expect(valueRow.getAttribute("aria-level")).toBe("3");
    expect(valueRow.classList.contains("fce-property-menu")).toBe(true);
    expect(valueRow.querySelector<HTMLElement>(".fce-tree-item-identity")?.dataset.icon).toBe("dot");
    expect(valueRow.querySelector<HTMLButtonElement>("button.fce-tree-item-disclosure")).toBeNull();
    expect(valueRow.querySelectorAll(".fce-tree-item-disclosure.is-placeholder")).toHaveLength(1);
  });

  it("exposes aria-checked only on property value rows, keyed to checked-filter state", () => {
    const openId = navigationPropertyValueId("status", { kind: "text", value: "Open" });
    const closedId = navigationPropertyValueId("status", { kind: "text", value: "Closed" });
    const keyId = navigationPropertyId("status");
    render({
      nav: nav({
        propertyFilterCount: 1,
        projection: propertyProjection({ clauses: [{ key: "status", values: [{ kind: "text", value: "Open" }] }] }),
      }),
    });

    expect(findRow(openId).getAttribute("aria-checked")).toBe("true");
    expect(findRow(closedId).getAttribute("aria-checked")).toBe("false");
    expect(findRow(keyId).hasAttribute("aria-checked")).toBe(false);
    expect(row("section:properties").hasAttribute("aria-checked")).toBe(false);
  });

  it("summarizes the active property filter count on the section row", async () => {
    render({ nav: nav({ propertyFilterCount: 2, projection: propertyProjection() }) });
    const summary = row("section:properties").querySelector<HTMLElement>(".fce-nav-active-property-count");
    expect(summary?.textContent).toBe("2");
    expect(summary?.getAttribute("aria-label")).toBe("2 property filters active");

    await unmount(components.pop()!);
    render({ nav: nav({ propertyFilterCount: 0, projection: propertyProjection() }) });
    expect(row("section:properties").querySelector(".fce-nav-active-property-count")).toBeNull();
  });

  it("localizes the property filter summary for Chinese", () => {
    render({ nav: nav({ propertyFilterCount: 1, projection: propertyProjection() }), strings: getUiStrings("zh") });
    const summary = row("section:properties").querySelector<HTMLElement>(".fce-nav-active-property-count");
    expect(summary?.textContent).toBe("1");
    expect(summary?.getAttribute("aria-label")).toBe("已启用 1 个属性筛选");
  });

  it("renders the choose-visible header action when no property filter is active", async () => {
    const commands: Array<{ command: "choose-visible" | "clear-filters" }> = [];
    render({
      nav: nav({ propertyFilterCount: 0, projection: propertyProjection() }),
      onPropertyCommand: (payload) => commands.push(payload),
    });
    await tick();
    const choose = row("section:properties").querySelector<HTMLButtonElement>(".fce-nav-section-choose");
    expect(choose?.dataset.icon).toBe("settings-2");
    expect(choose?.getAttribute("aria-label")).toBe("Choose visible properties");
    expect(choose?.tabIndex).toBe(-1);
    expect(row("section:properties").querySelector(".fce-nav-section-clear")).toBeNull();
    choose?.click();
    await tick();
    expect(commands).toEqual([{ command: "choose-visible" }]);
  });

  it("renders the clear header action when property filters are active", async () => {
    const commands: Array<{ command: "choose-visible" | "clear-filters" }> = [];
    render({
      nav: nav({ propertyFilterCount: 2, projection: propertyProjection() }),
      onPropertyCommand: (payload) => commands.push(payload),
    });
    await tick();
    const clear = row("section:properties").querySelector<HTMLButtonElement>(".fce-nav-section-clear");
    expect(clear?.dataset.icon).toBe("filter-x");
    expect(clear?.getAttribute("aria-label")).toBe("Clear property filters");
    expect(clear?.tabIndex).toBe(-1);
    expect(row("section:properties").querySelector(".fce-nav-section-choose")).toBeNull();
    clear?.click();
    await tick();
    expect(commands).toEqual([{ command: "clear-filters" }]);
  });

  it("maps pointer additive selection on value rows and expansion toggling on key rows", () => {
    const intents: NavigationIntent[] = [];
    render({ nav: nav({ projection: propertyProjection() }), onIntent: (intent) => intents.push(intent) });
    const valueId = navigationPropertyValueId("status", { kind: "text", value: "Open" });
    const keyId = navigationPropertyId("status");
    const valueRow = findRow(valueId);

    valueRow.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: valueId, mode: "additive" });
    valueRow.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: valueId, mode: "additive" });
    valueRow.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: valueId, mode: "ordinary" });

    // A Ctrl-click on a key row still activates ordinarily — property keys are
    // never additive filter selection — and its disclosure toggles expansion.
    findRow(keyId).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
    expect(intents).not.toContainEqual({ type: "activate", rowId: keyId, mode: "additive" });
    expect(intents).toContainEqual({ type: "activate", rowId: keyId, mode: "ordinary" });
    findRow(keyId).querySelector<HTMLButtonElement>(".fce-tree-item-disclosure")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(intents).toContainEqual({ type: "set-expanded", rowId: keyId, expanded: false });
  });

  it("maps middle-click and non-filter Ctrl/Cmd-click to new streams only when the host supports them", () => {
    const intents: NavigationIntent[] = [];
    render({ onIntent: (intent) => intents.push(intent), newStreamGesture: true });
    row("folder:notes").dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    row("box:box-1").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
    row("tag:work").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
    row("tag:work").dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    row("folder:notes").dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 2 }));
    expect(intents.filter((intent) => intent.type === "activate")).toEqual([
      { type: "activate", rowId: "folder:notes", mode: "new-stream" },
      { type: "activate", rowId: "box:box-1", mode: "new-stream" },
      { type: "activate", rowId: "tag:work", mode: "additive" },
      { type: "activate", rowId: "tag:work", mode: "new-stream" },
    ]);
  });

  it("ignores middle-click and keeps Ctrl/Cmd-click ordinary without host stream support", () => {
    const intents: NavigationIntent[] = [];
    render({ onIntent: (intent) => intents.push(intent) });
    row("folder:notes").dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    row("folder:notes").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
    expect(intents.filter((intent) => intent.type === "activate")).toEqual([{ type: "activate", rowId: "folder:notes", mode: "ordinary" }]);
  });

  it("maps property keyboard activation and expansion keys", () => {
    const intents: NavigationIntent[] = [];
    render({ nav: nav({ projection: propertyProjection() }), onIntent: (intent) => intents.push(intent) });
    const valueId = navigationPropertyValueId("status", { kind: "text", value: "Open" });
    const keyId = navigationPropertyId("status");

    findRow(valueId).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: valueId, mode: "ordinary" });
    findRow(valueId).dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: valueId, mode: "additive" });

    // Enter on a key row emits an ordinary activate; the host converts it into
    // an expansion toggle (routeNavigationIntent), so no filter is selected.
    findRow(keyId).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: keyId, mode: "ordinary" });
    // ArrowLeft on the expanded key row collapses it through set-expanded.
    findRow(keyId).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    expect(intents).toContainEqual({ type: "set-expanded", rowId: keyId, expanded: false });
  });

  it("renders the localized empty copy for an expanded empty Properties section", () => {
    render({ nav: nav({ projection: propertyProjection({ facets: [] }) }) });
    expect(document.querySelector('[role="tree"]')).not.toBeNull();
    expect(row("section:properties")).not.toBeNull();
    const empty = document.querySelector<HTMLElement>('[data-nav-empty-section="properties"]');
    expect(empty?.textContent?.trim()).toBe("No properties selected — choose which properties to show");
    expect(document.querySelector('[data-nav-row-id^="property:"]')).toBeNull();
  });

  it("renders empty metadata copy with a clear action for active box filters", async () => {
    const base = projection();
    const emptyRows = base.rows.filter((candidate) => candidate.kind === "section" || candidate.section === "folders");
    const boxScope = boxScopeState;
    const commands: Array<{ command: "choose-visible" | "clear-filters" }> = [];
    render({
      nav: nav({ projection: { ...base, rows: emptyRows }, propertyFilterCount: 2 }),
      scope: boxScope,
      activeFilterTags: [],
      onPropertyCommand: (payload) => commands.push(payload),
    });
    await tick();
    expect(document.querySelector('[data-nav-empty-section="properties"]')?.textContent?.trim())
      .toBe("No properties selected — choose which properties to show");
    expect(row("section:properties").querySelector(".fce-nav-section-choose")).toBeNull();
    const choose = row("section:properties").querySelector<HTMLButtonElement>(".fce-nav-section-clear");
    expect(choose).not.toBeNull();
    choose?.click();
    await tick();
    expect(commands).toEqual([{ command: "clear-filters" }]);

    await unmount(components.pop()!);
    render({
      nav: nav({ projection: { ...base, rows: emptyRows } }),
      scope: boxScope,
      activeFilterTags: [],
      strings: getUiStrings("zh"),
    });
    expect(document.querySelector('[data-nav-empty-section="properties"]')?.textContent?.trim())
      .toBe(getUiStrings("zh").property.sectionEmpty);
  });

  it("keeps property key/value action slots limited to the shared more button", async () => {
    render({ nav: nav({ projection: propertyProjection() }) });
    await tick();
    const keyId = navigationPropertyId("status");
    const valueId = navigationPropertyValueId("status", { kind: "text", value: "Open" });

    for (const id of [keyId, valueId]) {
      const node = findRow(id);
      expect(node.querySelector(".fce-nav-section-choose")).toBeNull();
      expect(node.querySelector(".fce-nav-section-clear")).toBeNull();
      const actionButtons = node.querySelectorAll<HTMLButtonElement>(".fce-nav-row-actions button");
      expect(actionButtons).toHaveLength(1);
      expect(actionButtons[0].classList.contains("fce-nav-row-more")).toBe(true);
      expect(actionButtons[0].tabIndex).toBe(-1);
    }

    // The section header owns the single section action button alongside the more
    // button; value rows have no disclosure and no tabbable child other than the
    // row itself (its roving tab stop lives on the treeitem, not a nested control).
    const sectionButtons = row("section:properties").querySelectorAll<HTMLButtonElement>(".fce-nav-row-actions button");
    expect(sectionButtons).toHaveLength(2);
    const valueRow = findRow(valueId);
    expect(valueRow.querySelector("button.fce-tree-item-disclosure")).toBeNull();
    expect(Array.from(valueRow.querySelectorAll<HTMLElement>("*"))
      .filter((child) => child.tabIndex === 0)).toEqual([]);
  });
});

describe("NavigationPane favorites manual drag reorder", () => {
  const favorite = (kind: "folder" | "file" | "tag" | "box", ref: string, label: string) =>
    ({ kind, ref, label, icon: kind === "tag" ? "tag" : "star", count: 0, missing: false });

  function favoritesNav() {
    return nav({
      projection: projectNavigation({
        query: "",
        scope: { kind: "folder", path: "notes", includeSubfolders: true },
        activeTags: ["work"], selectedPath: "notes/A.md",
        favorites: [
          favorite("tag", "work", "work"),
          favorite("tag", "home", "home"),
          favorite("tag", "garden", "garden"),
          favorite("folder", "notes", "notes"),
        ],
        folders: [],
        tags: [],
        boxes: [], tagCounts: {},
        includeSubfolders: true, tagsDisabled: false, propertiesDisabled: false,
        sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
        sectionOrder: defaultNavSectionOrder(),
        sectionLabels: {
          favorites: { label: "Favorites", emptyLabel: null },
          folders: { label: "Folders", emptyLabel: null }, tags: { label: "Tags", emptyLabel: null },
          properties: { label: "Properties", emptyLabel: null },
          boxes: { label: "Collections", emptyLabel: null },
          templates: { label: "Templates", emptyLabel: "No templates yet" },
  links: { label: "Links", emptyLabel: null },
        },
        rootFolderLabel: "Root /",
        linksLeafLabels: { backlinks: "Backlinks", outgoing: "Outgoing links" }, linksDisabled: true,
        expansion: {
          folders: { manual: [], reveal: [], query: [], suppressed: [] },
          tags: { manual: [], reveal: [], query: [], suppressed: [] }, queryCollapsedSections: [],
        },
      }),
    });
  }

  function dragEvent(type: string, clientY: number): Event {
    return new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
  }

  beforeEach(() => { document.body.innerHTML = ""; });
  afterEach(async () => {
    await Promise.all(components.splice(0).map((component) => unmount(component)));
    document.body.innerHTML = "";
    HTMLElement.prototype.getBoundingClientRect = originalRect;
  });

  it("drags a favorite onto the upper/lower half of any row and emits a reorder intent", async () => {
    HTMLElement.prototype.getBoundingClientRect = function () {
      return { top: 200, height: 40, bottom: 240, left: 0, right: 240, width: 240, x: 0, y: 200, toJSON: () => ({}) } as DOMRect;
    };
    const intents: NavigationIntent[] = [];
    render({ nav: favoritesNav(), onIntent: (intent) => intents.push(intent) });

    const home = row("favorite:tag:home");
    const work = row("favorite:tag:work");
    const folderRow = row("favorite:folder:notes");
    expect(home.getAttribute("draggable")).toBe("true");
    expect(folderRow.getAttribute("draggable")).toBe("true");
    expect(row("section:favorites").getAttribute("draggable")).toBe("true");

    home.dispatchEvent(dragEvent("dragstart", 220));
    await tick();
    expect(home.classList.contains("is-favorite-dragging")).toBe(true);

    const upperHalf = dragEvent("dragover", 210);
    work.dispatchEvent(upperHalf);
    expect(upperHalf.defaultPrevented).toBe(true);
    await tick();
    expect(work.classList.contains("is-drop-before")).toBe(true);

    const lowerHalf = dragEvent("dragover", 230);
    work.dispatchEvent(lowerHalf);
    await tick();
    expect(work.classList.contains("is-drop-after")).toBe(true);

    const crossKind = dragEvent("dragover", 210);
    folderRow.dispatchEvent(crossKind);
    expect(crossKind.defaultPrevented).toBe(true);
    await tick();
    expect(folderRow.classList.contains("is-drop-before")).toBe(true);

    const ontoSelf = dragEvent("dragover", 210);
    home.dispatchEvent(ontoSelf);
    expect(ontoSelf.defaultPrevented).toBe(false);
    await tick();
    expect(home.classList.contains("is-drop-before")).toBe(false);

    // The drop reuses the position from the latest dragover; re-hover the upper half first.
    work.dispatchEvent(dragEvent("dragover", 210));
    const drop = dragEvent("drop", 210);
    work.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(intents).toContainEqual({
      type: "reorder-favorites",
      source: { kind: "tag", ref: "home" },
      target: { kind: "tag", ref: "work" },
      position: "before",
    });

    home.dispatchEvent(dragEvent("dragend", 210));
    await tick();
    expect(home.classList.contains("is-favorite-dragging")).toBe(false);
    expect(work.classList.contains("is-drop-before")).toBe(false);
    expect(work.classList.contains("is-drop-after")).toBe(false);
  });

  it("emits a cross-kind reorder but ignores a drop back onto the dragged row", () => {
    HTMLElement.prototype.getBoundingClientRect = function () {
      return { top: 200, height: 40, bottom: 240, left: 0, right: 240, width: 240, x: 0, y: 200, toJSON: () => ({}) } as DOMRect;
    };
    const intents: NavigationIntent[] = [];
    render({ nav: favoritesNav(), onIntent: (intent) => intents.push(intent) });

    const home = row("favorite:tag:home");
    const folderRow = row("favorite:folder:notes");
    home.dispatchEvent(dragEvent("dragstart", 220));

    const selfDrop = dragEvent("drop", 210);
    home.dispatchEvent(selfDrop);
    expect(selfDrop.defaultPrevented).toBe(false);
    expect(intents.filter((intent) => intent.type === "reorder-favorites")).toEqual([]);

    home.dispatchEvent(dragEvent("dragstart", 220));
    const crossKindDrop = dragEvent("drop", 210);
    folderRow.dispatchEvent(crossKindDrop);
    expect(crossKindDrop.defaultPrevented).toBe(true);
    expect(intents).toContainEqual({
      type: "reorder-favorites",
      source: { kind: "tag", ref: "home" },
      target: { kind: "folder", ref: "notes" },
      position: "before",
    });

    home.dispatchEvent(dragEvent("dragend", 220));
    expect(home.classList.contains("is-favorite-dragging")).toBe(false);
  });
});

describe("NavigationPane links section", () => {
  beforeEach(() => { document.body.innerHTML = ""; });
  afterEach(async () => {
    await Promise.all(components.splice(0).map((component) => unmount(component)));
    document.body.innerHTML = "";
  });

  function linksNav(language: "en" | "zh", linksDisabled = false) {
    const strings = getUiStrings(language);
    return nav({
      projection: projectNavigation({
        query: "",
        scope: { kind: "folder", path: "notes", includeSubfolders: true },
        activeTags: ["work"], selectedPath: "notes/A.md",
        favorites: [], folders: [], tags: [], boxes: [], tagCounts: {},
        includeSubfolders: true, tagsDisabled: false, propertiesDisabled: false,
        sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
        sectionOrder: defaultNavSectionOrder(),
        sectionLabels: {
          favorites: { label: "Favorites", emptyLabel: null },
          folders: { label: "Folders", emptyLabel: null }, tags: { label: "Tags", emptyLabel: null },
          properties: { label: "Properties", emptyLabel: null },
          boxes: { label: "Collections", emptyLabel: null },
          templates: { label: "Templates", emptyLabel: "No templates yet" },
  links: { label: strings.links.sectionLabel, emptyLabel: null },
        },
        rootFolderLabel: "Root /",
        linksLeafLabels: { backlinks: strings.links.directionBacklinks, outgoing: strings.links.directionOutgoing },
        linksDisabled,
        expansion: {
          folders: { manual: [], reveal: [], query: [], suppressed: [] },
          tags: { manual: [], reveal: [], query: [], suppressed: [] }, queryCollapsedSections: [],
        },
      }),
    });
  }

  it.each([
    ["en", "Links", "Outgoing links", "Backlinks"],
    ["zh", "双链", "出链", "反链"],
  ] as const)("renders the links section header and two leaves in %s", async (language, section, outgoing, backlinks) => {
    render({ strings: getUiStrings(language), nav: linksNav(language) });
    await tick();
    expect(findRow("section:links").querySelector(".fce-tree-label")?.textContent).toBe(section);
    expect(findRow("links:outgoing").querySelector(".fce-tree-label")?.textContent).toBe(outgoing);
    expect(findRow("links:backlinks").querySelector(".fce-tree-label")?.textContent).toBe(backlinks);
    expect(findRow("links:outgoing").querySelector<HTMLElement>(".fce-tree-item-identity")?.dataset.icon)
      .toBe("links-going-out");
    expect(findRow("links:backlinks").querySelector<HTMLElement>(".fce-tree-item-identity")?.dataset.icon)
      .toBe("links-coming-in");
  });

  it("emits an activate intent with the leaf row id on click", async () => {
    const intents: NavigationIntent[] = [];
    render({
      nav: nav({ projection: projection("", defaultNavSectionOrder(), false), focusId: "links:outgoing" }),
      onIntent: (intent) => intents.push(intent),
    });
    await tick();
    const outgoing = findRow("links:outgoing");
    expect(outgoing.classList.contains("is-disabled")).toBe(false);
    outgoing.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: "links:outgoing", mode: "ordinary" });
    findRow("links:backlinks").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(intents).toContainEqual({ type: "activate", rowId: "links:backlinks", mode: "ordinary" });
  });

  it("renders disabled leaves as aria-disabled and does not emit activation", async () => {
    const intents: NavigationIntent[] = [];
    render({
      nav: nav({ projection: projection(), focusId: "links:outgoing" }),
      onIntent: (intent) => intents.push(intent),
    });
    await tick();
    const outgoing = findRow("links:outgoing");
    expect(outgoing.classList.contains("is-disabled")).toBe(true);
    expect(outgoing.getAttribute("aria-disabled")).toBe("true");
    expect(findRow("links:backlinks").getAttribute("aria-disabled")).toBe("true");
    outgoing.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    findRow("links:backlinks").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(intents.filter((intent) => intent.type === "activate")).toEqual([]);
  });
});

describe("NavigationPane folder drag and drop", () => {
  function folderNav(query = "") {
    const base = projection();
    const folders = base.rows.filter((r) => r.kind === "folder");
    const template = folders.find((r) => r.id === "folder:notes")!;
    return nav({ query, projection: { ...base, rows: [
      ...base.rows,
      { ...template, id: "folder:other", label: "other", fullPath: "other", folderPath: "other",
        expanded: false, expandable: true, semanticState: "none", menuTarget: { section: "folders", scope: "item", itemId: "other" } },
    ] } });
  }
  function drag(type: string, clientY = 220): MouseEvent {
    return new MouseEvent(type, { bubbles: true, cancelable: true, clientY, clientX: 100 });
  }
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
    HTMLElement.prototype.getBoundingClientRect = function () {
      const top = this.classList.contains("fce-nav-pane-sections") ? 100 : 200;
      const height = this.classList.contains("fce-nav-pane-sections") ? 400 : 40;
      return { top, height, bottom: top + height, left: 0, right: 240, width: 240, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    };
  });
  afterEach(async () => {
    await Promise.all(components.splice(0).map((component) => unmount(component)));
    HTMLElement.prototype.getBoundingClientRect = originalRect;
    document.body.innerHTML = "";
    vi.restoreAllMocks(); vi.useRealTimers();
  });
  it("draws three distinct target states, ignores invalid edges, and emits only on drop", async () => {
    const intents: NavigationIntent[] = [];
    render({ nav: folderNav(), onIntent: (intent) => intents.push(intent) });
    await tick();
    expect(row("folder:").getAttribute("draggable")).toBeNull();
    expect(row("folder:notes").getAttribute("draggable")).toBe("true");
    row("folder:notes").dispatchEvent(drag("dragstart"));
    for (const [y, cls] of [[201, "is-drop-before"], [220, "is-drop-inside"], [239, "is-drop-after"]] as const) {
      row("folder:other").dispatchEvent(drag("dragover", y)); await tick();
      expect(row("folder:other").classList.contains(cls)).toBe(true);
    }
    for (let i = 0; i < 20; i++) row("folder:other").dispatchEvent(drag("dragover", 239));
    await tick();
    expect(intents).toEqual([]);
    row("folder:notes/child").dispatchEvent(drag("dragover", 220)); await tick();
    expect(row("folder:other").classList.contains("is-drop-after")).toBe(false);
    row("folder:other").dispatchEvent(drag("drop", 201)); await tick();
    expect(intents).toEqual([{ type: "clear-folder-drag" },
      { type: "reorder-folders", sourcePath: "notes", targetPath: "other", position: "before" }]);
    row("folder:other").click();
    expect(intents.some((i) => i.type === "activate")).toBe(false);
    expect(row("folder:notes").classList.contains("is-folder-dragging")).toBe(false);
  });
  it("moves into the center without activating the target and treats root as inside only", async () => {
    const intents: NavigationIntent[] = [];
    render({ nav: folderNav(), onIntent: (intent) => intents.push(intent) });
    await tick();
    row("folder:notes/child").dispatchEvent(drag("dragstart"));
    const invalid = drag("dragover", 201);
    row("folder:other").dispatchEvent(invalid); await tick();
    expect(invalid.defaultPrevented).toBe(false);
    row("folder:other").dispatchEvent(drag("drop", 220)); await tick();
    expect(intents).toContainEqual({ type: "move-folder", sourcePath: "notes/child", targetFolderPath: "other" });
    row("folder:notes/child").dispatchEvent(drag("dragstart"));
    row("folder:").dispatchEvent(drag("dragover", 201)); await tick();
    expect(row("folder:").classList.contains("is-drop-inside")).toBe(true);
    row("folder:").dispatchEvent(drag("drop", 201));
    expect(intents).toContainEqual({ type: "move-folder", sourcePath: "notes/child", targetFolderPath: "" });
    expect(intents.some((i) => i.type === "activate")).toBe(false);
  });
  it("expands after 600ms without restarting the timer for repeated over events", async () => {
    const intents: NavigationIntent[] = [];
    render({ nav: folderNav(), onIntent: (intent) => intents.push(intent) });
    await tick();
    row("folder:notes").dispatchEvent(drag("dragstart"));
    row("folder:other").dispatchEvent(drag("dragover"));
    vi.advanceTimersByTime(599);
    row("folder:other").dispatchEvent(drag("dragover"));
    expect(intents).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(intents).toEqual([{ type: "drag-expand-folder", path: "other" }]);
    document.dispatchEvent(drag("dragend")); await tick();
    expect(intents.at(-1)).toEqual({ type: "clear-folder-drag" });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("clears a departed target and its timer, then cleans an obsolete source", async () => {
    const intents: NavigationIntent[] = [];
    const initial = folderNav();
    const component = renderHarness(initial, (intent) => intents.push(intent));
    await tick();
    row("folder:notes").dispatchEvent(drag("dragstart"));
    row("folder:other").dispatchEvent(drag("dragover"));
    document.body.dispatchEvent(drag("dragover")); await tick();
    vi.advanceTimersByTime(600);
    expect(intents.some((i) => i.type === "drag-expand-folder")).toBe(false);
    expect(row("folder:other").classList.contains("is-drop-inside")).toBe(false);
    row("folder:other").dispatchEvent(drag("dragover"));
    component.setNav({ ...initial, projection: { ...initial.projection,
      rows: initial.projection.rows.filter((r) => r.id !== "folder:notes") } });
    await tick();
    expect(intents).toContainEqual({ type: "clear-folder-drag" });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("scrolls at most once per frame, recalculates the target, and stops at a boundary or on exit", async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.set(++nextFrame, callback); return nextFrame;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); });
    const intents: NavigationIntent[] = [];
    render({ nav: folderNav(), onIntent: (intent) => intents.push(intent) });
    await tick();
    const scroller = document.querySelector<HTMLElement>(".fce-nav-pane-sections")!;
    Object.defineProperty(scroller, "scrollHeight", { value: 1000 });
    Object.defineProperty(scroller, "clientHeight", { value: 400 });
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => row("folder:other") });
    row("folder:notes").dispatchEvent(drag("dragstart"));
    for (let i = 0; i < 20; i++) scroller.dispatchEvent(drag("dragover", 490));
    expect(frames.size).toBe(1);
    const runFrame = (time: number): void => {
      const [id, callback] = [...frames][0]; frames.delete(id); callback(time);
    };
    runFrame(100); await tick();
    expect(scroller.scrollTop).toBeCloseTo(5.28);
    expect(row("folder:other").classList.contains("is-drop-after")).toBe(true);
    expect(frames.size).toBe(1);
    scroller.scrollTop = 600;
    runFrame(116);
    expect(frames.size).toBe(0);
    scroller.scrollTop = 100;
    scroller.dispatchEvent(drag("dragover", 490));
    expect(frames.size).toBe(1);
    document.body.dispatchEvent(drag("dragover", 510));
    expect(frames.size).toBe(0);
    expect(intents).toEqual([]);
  });
  it("leaves no hover timer or frame after unmount, and ignores external drags", async () => {
    const intents: NavigationIntent[] = [];
    const component = render({ nav: folderNav(), onIntent: (intent) => intents.push(intent) });
    await tick();
    row("folder:other").dispatchEvent(drag("dragover"));
    row("folder:other").dispatchEvent(drag("drop"));
    expect(intents).toEqual([]);
    row("folder:notes").dispatchEvent(drag("dragstart"));
    row("folder:other").dispatchEvent(drag("dragover"));
    await unmount(component); components.splice(components.indexOf(component), 1);
    vi.advanceTimersByTime(1000);
    expect(intents).toEqual([{ type: "clear-folder-drag" }]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("NavigationPane tag and property drag sorting", () => {
  function drag(type: string, clientY = 210): MouseEvent {
    return new MouseEvent(type, { bubbles: true, cancelable: true, clientY, clientX: 100 });
  }
  function sortingNav(): PanelNavState {
    const projected = propertyProjection({ facets: [propertyFacet(), propertyFacet({ key: "priority", label: "Priority" })] });
    const tag = projected.rows.find((item) => item.kind === "tag")!;
    return nav({ projection: { ...projected, rows: [...projected.rows,
      { ...tag, id: "tag:home", tagPath: "home", label: "home", semanticState: "none", menuTarget: { section: "tags", scope: "item", itemId: "home" } },
      { ...tag, id: "tag:work/child", tagPath: "work/child", parentId: "tag:work", level: 3,
        menuTarget: { section: "tags", scope: "item", itemId: "work/child" } },
    ] } });
  }
  beforeEach(() => {
    document.body.innerHTML = "";
    HTMLElement.prototype.getBoundingClientRect = function () {
      const top = this.classList.contains("fce-nav-pane-sections") ? 100 : 200;
      const height = this.classList.contains("fce-nav-pane-sections") ? 400 : 40;
      return { top, height, bottom: top + height, left: 0, right: 240, width: 240, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    };
  });
  afterEach(async () => {
    await Promise.all(components.splice(0).map((component) => unmount(component)));
    HTMLElement.prototype.getBoundingClientRect = originalRect;
    document.body.innerHTML = "";
    vi.restoreAllMocks(); vi.useRealTimers();
  });
  it.each([
    ["tag:work", "tag:home"],
    [navigationPropertyId("status"), navigationPropertyId("priority")],
    [navigationPropertyValueId("status", { kind: "text", value: "Open" }), navigationPropertyValueId("status", { kind: "text", value: "Closed" })],
  ])("drags %s with insertion feedback and emits only its reorder on drop", async (sourceId, targetId) => {
    const intents: NavigationIntent[] = [];
    render({ nav: sortingNav(), onIntent: (intent) => intents.push(intent) });
    await tick();
    const source = findRow(sourceId), target = findRow(targetId);
    expect(source.getAttribute("draggable")).toBe("true");
    source.dispatchEvent(drag("dragstart"));
    target.dispatchEvent(drag("dragover")); await tick();
    expect(source.classList.contains("is-navigation-dragging")).toBe(true);
    expect(target.classList.contains("is-drop-before")).toBe(true);
    target.dispatchEvent(drag("dragover", 230)); await tick();
    expect(target.classList.contains("is-drop-after")).toBe(true);
    expect(intents).toEqual([]);
    target.dispatchEvent(drag("drop", 230)); await tick();
    expect(intents).toEqual([{ type: "reorder-navigation-items", sourceId, targetId, position: "after" }]);
    expect(source.classList.contains("is-navigation-dragging")).toBe(false);
    source.click();
    expect(intents.some((intent) => intent.type === "activate")).toBe(false);
  });
  it("rejects self, cross-parent, cross-property and Unassigned targets", async () => {
    const intents: NavigationIntent[] = [];
    render({ nav: sortingNav(), onIntent: (intent) => intents.push(intent) }); await tick();
    const open = navigationPropertyValueId("status", { kind: "text", value: "Open" });
    const missing = navigationPropertyValueId("status", { kind: "missing" });
    expect(findRow(missing).getAttribute("draggable")).toBeNull();
    for (const [sourceId, targetId] of [["tag:work", "tag:work"], ["tag:work", "tag:work/child"],
      [open, navigationPropertyValueId("priority", { kind: "text", value: "Closed" })], [open, missing]]) {
      findRow(sourceId).dispatchEvent(drag("dragstart"));
      const over = drag("dragover"); findRow(targetId).dispatchEvent(over); await tick();
      expect(over.defaultPrevented).toBe(false);
      expect(findRow(targetId).classList.contains("is-drop-before")).toBe(false);
      findRow(targetId).dispatchEvent(drag("drop")); await tick();
    }
    expect(intents).toEqual([]);
  });
  it("clears targets on outside drags/blur and cancels a stale source after projection changes", async () => {
    const intents: NavigationIntent[] = [];
    const initial = sortingNav();
    const component = renderHarness(initial, (intent) => intents.push(intent)); await tick();
    findRow("tag:work").dispatchEvent(drag("dragstart"));
    findRow("tag:home").dispatchEvent(drag("dragover")); await tick();
    document.body.dispatchEvent(drag("dragover")); await tick();
    expect(findRow("tag:home").classList.contains("is-drop-before")).toBe(false);
    window.dispatchEvent(new Event("blur")); await tick();
    expect(findRow("tag:work").classList.contains("is-navigation-dragging")).toBe(false);
    findRow("tag:work").dispatchEvent(drag("dragstart"));
    component.setNav({ ...initial, projection: { ...initial.projection, rows: initial.projection.rows.filter((item) => item.id !== "tag:work") } });
    await tick();
    findRow("tag:home").dispatchEvent(drag("drop"));
    expect(intents.some((intent) => intent.type === "reorder-navigation-items")).toBe(false);
  });
  it("scrolls tag drags once per frame, recalculates the insertion edge and cancels frames on unmount", async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.set(++nextFrame, callback); return nextFrame;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); });
    render({ nav: sortingNav() }); await tick();
    const scroller = document.querySelector<HTMLElement>(".fce-nav-pane-sections")!;
    Object.defineProperty(scroller, "scrollHeight", { value: 1000 });
    Object.defineProperty(scroller, "clientHeight", { value: 400 });
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => findRow("tag:home") });
    findRow("tag:work").dispatchEvent(drag("dragstart"));
    for (let index = 0; index < 20; index++) scroller.dispatchEvent(drag("dragover", 490));
    expect(frames.size).toBe(1);
    const [id, callback] = [...frames][0]; frames.delete(id); callback(100); await tick();
    expect(scroller.scrollTop).toBeCloseTo(5.28);
    expect(findRow("tag:home").classList.contains("is-drop-after")).toBe(true);
    expect(frames.size).toBe(1);
    await unmount(components.pop()!);
    expect(frames.size).toBe(0);
  });
});


describe("NavigationPane shared card and touch drops", () => {
  const sessions: DragSession[] = [];
  function event(type: string, y = 220) { return new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 100, clientY: y }); }
  function touch(type: string, y = 220) {
    const value = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(value, "touches", { value: type === "touchend" ? [] : [{ identifier: 1, clientX: 100, clientY: y }] }); return value;
  }
  function session() { const value = new DragSession(); sessions.push(value); return value; }
  beforeEach(() => {
    vi.useFakeTimers();
    HTMLElement.prototype.getBoundingClientRect = () => ({ top: 200, height: 40, bottom: 240, left: 0, right: 240, width: 240, x: 0, y: 200, toJSON: () => ({}) }) as DOMRect;
  });
  afterEach(async () => {
    for (const value of sessions.splice(0)) value.dispose();
    await Promise.all(components.splice(0).map((component) => unmount(component)));
    HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete (document as Partial<Document>).elementFromPoint;
    vi.runOnlyPendingTimers(); vi.useRealTimers(); document.body.replaceChildren();
  });
  it("accepts frozen cards on muted tags, highlights the whole row and keeps activation dormant", async () => {
    const dragSession = session(), onDropCards = vi.fn(), onIntent = vi.fn();
    render({ nav: nav({ projection: projection("", defaultNavSectionOrder(), true, true) }), scope: boxScopeState, dragSession, onDropCards, onIntent });
    await tick(); const tag = document.querySelector<HTMLElement>('[data-nav-row-id="tag:work"]')!;
    dragSession.begin({ kind: "cards", paths: ["A.md", "B.png"] }, document, "native", 100, 220);
    const over = event("dragover"); tag.dispatchEvent(over); await tick();
    expect(over.defaultPrevented).toBe(true); expect(tag.classList.contains("is-drop-inside")).toBe(true);
    tag.dispatchEvent(event("drop")); await tick();
    expect(onDropCards).toHaveBeenCalledExactlyOnceWith({ kind: "tag", tag: "work" }, ["A.md", "B.png"]);
    expect(onIntent.mock.calls.some(([intent]) => intent.type === "activate")).toBe(false);
    expect(dragSession.current).toBeNull();
  });
  it("preserves typed property targets and rejects missing values and section headers", async () => {
    const dragSession = session(), onDropCards = vi.fn();
    const facets = [propertyFacet({ values: [{ ref: { kind: "number", value: 7 }, label: "7", count: 1 }, { ref: { kind: "missing" }, label: "Unassigned", count: 1 }] })];
    render({ nav: nav({ projection: propertyProjection({ facets }) }), dragSession, onDropCards }); await tick();
    const find = (id: string) => document.querySelector<HTMLElement>(`[data-nav-row-id='${id}']`)!;
    for (const id of ["section:properties", navigationPropertyId("status"), navigationPropertyValueId("status", { kind: "missing" })]) {
      dragSession.begin({ kind: "cards", paths: ["A.md"] }, document, "native", 100, 220); find(id).dispatchEvent(event("drop"));
    }
    expect(onDropCards).not.toHaveBeenCalled();
    dragSession.begin({ kind: "cards", paths: ["A.md"] }, document, "native", 100, 220);
    find(navigationPropertyValueId("status", { kind: "number", value: 7 })).dispatchEvent(event("drop"));
    expect(onDropCards).toHaveBeenCalledExactlyOnceWith({ kind: "property", key: "status", value: { kind: "number", value: 7 } }, ["A.md"]);
  });
  it("uses long press and document touch movement to reorder sections with feedback after their last child", async () => {
    const dragSession = session(), intents: NavigationIntent[] = [];
    render({ dragSession, onIntent: (intent) => intents.push(intent) }); await tick();
    const source = document.querySelector<HTMLElement>('[data-nav-row-id="section:folders"]')!;
    const target = document.querySelector<HTMLElement>('[data-nav-row-id="section:tags"]')!;
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => target });
    source.dispatchEvent(touch("touchstart")); vi.advanceTimersByTime(500);
    document.dispatchEvent(touch("touchmove", 230)); await tick();
    expect(target.classList.contains("is-drop-after")).toBe(false);
    expect(document.querySelector('[data-nav-row-id="tag:work"]')?.classList.contains("is-drop-after")).toBe(true);
    document.dispatchEvent(touch("touchend", 230)); await tick();
    expect(intents).toContainEqual({ type: "reorder-navigation-items", sourceId: "section:folders", targetId: "section:tags", position: "after" });
  });
});

it.each(["cards", "tasks"] as const)("navigation mode button reflects %s and emits its opposite", async viewMode => {
  const change = vi.fn();
  const component = render({ viewMode, onViewModeChange: change });
  await tick();
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>(".fce-nav-pane-header .fce-view-mode-toggle")).at(-1)!;
  expect(button.getAttribute("aria-checked")).toBe(String(viewMode === "tasks"));
  button.click();
  expect(change).toHaveBeenCalledWith({ mode: viewMode === "tasks" ? "cards" : "tasks" });
  await unmount(component);
});
