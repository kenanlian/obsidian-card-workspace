import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmount } from "svelte";
import { tick } from "svelte";
import Toolbar from "./Toolbar.svelte";
import {
  getObsidianMenuInstances,
  resetObsidianMenuInstances,
  ObsidianMockMenu,
  type ObsidianMockMenuItem,
} from "../__mocks__/obsidian";
import { BULK_ADD_TO_BOX_ICON, BULK_REMOVE_FROM_BOX_ICON } from "../icons";
import { getUiStrings } from "../i18n";
import { buildBrowseFilterChips } from "./browse-filters";
import { resolveSourceCapabilities } from "./source-capabilities";
import { createBoxScope, createFolderScope } from "./scope";
import type { SearchResultSort, ToolbarActionPayload } from "./types";
import type { SearchFieldScope } from "../search";

interface SortChangePayload {
  field: string;
  direction: string;
}

interface GroupChangePayload {
  dimension: string;
  propertyKey?: string;
  orderBy: string;
  orderDirection: string;
}

interface GroupCollapseCommandPayload {
  command: string;
  key?: string;
}

interface SearchQueryChangePayload {
  query: string;
}

interface SearchQueryResetPayload {
  source: "clear-button" | "collapse";
}

interface BoxCommandPayload {
  command: string;
  boxId?: string;
}

const BOX_SUMMARIES = [
  { id: "box-1", name: "Reading", cardCount: 3 },
  { id: "box-2", name: "Plans", cardCount: 1 },
];

const AVAILABLE_FOLDER_DIMENSIONS = ["none", "folder", "tag", "task"];
const AVAILABLE_BOX_DIMENSIONS = ["none", "folder", "tag", "task", "box-rule"];

interface ToolbarCallbacks {
  onSortChange?: (payload: SortChangePayload) => void;
  onGroupChange?: (payload: GroupChangePayload) => void;
  onGroupCollapseCommand?: (payload: GroupCollapseCommandPayload) => void;
  onSearchQueryChange?: (payload: SearchQueryChangePayload) => void;
  onSearchQueryReset?: (payload: SearchQueryResetPayload) => void;
  onSearchFieldScopeChange?: (scope: SearchFieldScope) => void;
  onSearchSortChange?: (sort: SearchResultSort) => void;
  onToolbarAction?: (payload: ToolbarActionPayload) => void;
  onBoxCommand?: (payload: BoxCommandPayload) => void;
  onViewModeChange?: (payload: { mode: string }) => void;
  onTaskSortChange?: (payload: Record<string, unknown>) => void;
  onTaskGroupChange?: (payload: Record<string, unknown>) => void;
}

interface CapturedCallbacks {
  callbacks: ToolbarCallbacks;
  sortEvents: SortChangePayload[];
  groupChangeEvents: GroupChangePayload[];
  groupCollapseEvents: GroupCollapseCommandPayload[];
  searchQueryChangeEvents: SearchQueryChangePayload[];
  searchQueryResetEvents: SearchQueryResetPayload[];
  toolbarActionEvents: ToolbarActionPayload[];
  boxCommandEvents: BoxCommandPayload[];
}

let mountedComponents: Array<Record<string, unknown>> = [];

function createCapturedCallbacks(): CapturedCallbacks {
  const sortEvents: SortChangePayload[] = [];
  const groupChangeEvents: GroupChangePayload[] = [];
  const groupCollapseEvents: GroupCollapseCommandPayload[] = [];
  const searchQueryChangeEvents: SearchQueryChangePayload[] = [];
  const searchQueryResetEvents: SearchQueryResetPayload[] = [];
  const toolbarActionEvents: ToolbarActionPayload[] = [];
  const boxCommandEvents: BoxCommandPayload[] = [];
  return {
    callbacks: {
      onSortChange: (payload) => {
        sortEvents.push(payload);
      },
      onGroupChange: (payload) => {
        groupChangeEvents.push(payload);
      },
      onGroupCollapseCommand: (payload) => {
        groupCollapseEvents.push(payload);
      },
      onSearchQueryChange: (payload) => {
        searchQueryChangeEvents.push(payload);
      },
      onSearchQueryReset: (payload) => {
        searchQueryResetEvents.push(payload);
      },
      onToolbarAction: (payload) => {
        toolbarActionEvents.push(payload);
      },
      onBoxCommand: (payload) => {
        boxCommandEvents.push(payload);
      },
    },
    sortEvents,
    groupChangeEvents,
    groupCollapseEvents,
    searchQueryChangeEvents,
    searchQueryResetEvents,
    toolbarActionEvents,
    boxCommandEvents,
  };
}

function mountToolbar(
  props: Record<string, unknown> = {},
  callbacks: ToolbarCallbacks = {},
): { component: Record<string, unknown>; target: HTMLDivElement } {
  const target = document.createElement("div");
  target.className = "folder-card-view";
  document.body.appendChild(target);
  const values = props as Record<string, any>;
  const component = mount(Toolbar, {
    target,
    props: {
      strings: values.strings ?? getUiStrings("en"),
      stream: values.stream,
      runtimeDevice: values.runtimeDevice ?? "desktop",
      scope: {
        draw: values.draw,
        displayPath: values.folderPath ?? "notes",
        includeSubfolders: true,
        activeBoxId: values.activeBoxId ?? null,
        activeBoxName: values.activeBoxName ?? null,
        boxExcludedCount: 0,
        emptyStateMessage: "",
        sourceIdentity: values.activeBoxId
          ? `box:${values.activeBoxId}`
          : `folder:${values.folderPath ?? "notes"}:true`,
        browseTagFilterEnabled: !values.linksDirection,
        browsePropertyFilterEnabled: !values.linksDirection,
        browseFiltersPaused: values.filtersPaused ?? false,
        browseFilterState: values.browseFilterState,
        supportsIncludeSubfolders: !values.activeBoxId,
        supportsBoxRuleSeeding: values.supportsBoxRuleSeeding ?? !values.activeBoxId,
        linksDirection: values.linksDirection ?? null,
        linksNoteName: values.linksNoteName ?? null,
        linksPinned: values.linksPinned ?? false,
        linksLabel: values.linksLabel ?? null,
        supportsLinksSnapshot: values.supportsLinksSnapshot ?? false,
      },
      search: {
        history: values.searchHistory ?? [],
        query: values.searchQuery ?? "",
        committedQuery: values.searchQuery ?? "",
        status: values.searchStatus ?? "idle",
        readiness: values.searchIndexReadiness,
        persistence: values.searchIndexPersistence,
        rebuildReason: values.searchIndexRebuildReason,
        focusToken: values.searchFocusToken ?? 0,
      },
      projection: {
        sortField: values.sortField ?? "mtime",
        sortDirection: values.sortDirection ?? "desc",
        availableTags: [],
        tagCounts: {},
        activeFilterTags: values.activeFilterTags ?? [],
        pinnedPaths: [],
        group: values.group ?? { dimension: "none", orderBy: "default", orderDirection: "asc" },
        availableGroupDimensions: values.availableGroupDimensions ?? AVAILABLE_FOLDER_DIMENSIONS,
        groupSegmentCount: values.groupSegmentCount ?? 0,
        metadataStatus: "ready",
        viewMode: values.viewMode,
        queryConditionCount: values.queryConditionCount,
        taskViewAvailable: values.taskViewAvailable,
        taskSort: values.taskSort,
        taskGroup: values.taskGroup,
        taskFilters: values.taskFilters,
        taskDateLabel: values.taskDateLabel,
        taskDateTooltip: values.taskDateTooltip,
      },
      visibleGroupProperties: values.visibleGroupProperties ?? [],
      bulk: {
        bulkMode: values.bulkMode ?? false,
        selectedPaths: [],
        selectedCount: values.selectedCount ?? 0,
        bulkAnchorPath: values.bulkAnchorPath ?? null,
        canBulkSelectAll: values.canBulkSelectAll ?? false,
        canBulkClearSelection: values.canBulkClearSelection ?? false,
        canBulkMoveSelected: values.canBulkMoveSelected ?? false,
        canBulkEditTagsSelected: values.canBulkEditTagsSelected ?? false,
        canBulkEditPropertiesSelected: values.canBulkEditPropertiesSelected ?? false,
        canBulkDeleteSelected: values.canBulkDeleteSelected ?? false,
        canBulkMergeSelected: values.canBulkMergeSelected ?? false,
      },
      boxSummaries: values.boxSummaries ?? [],
      navVisible: values.navVisible ?? false,
      onToggleNavPane: values.onToggleNavPane,
      ...callbacks,
    },
  });
  mountedComponents.push(component);

  return { component, target };
}

async function disposeMountedComponent(component: Record<string, unknown>): Promise<void> {
  mountedComponents = mountedComponents.filter((candidate) => candidate !== component);
  await unmount(component);
}

function getSortButton(): HTMLButtonElement | null {
  // The static class is queryable immediately after mount; icon attributes
  // arrive only after Svelte runs the deferred `use:` actions.
  return document.querySelector<HTMLButtonElement>(".fce-toolbar-actions button.fce-sort-trigger");
}

async function openSortMenu(): Promise<ObsidianMockMenu> {
  const sortButton = getSortButton();
  expect(sortButton).not.toBeNull();
  // Flush mount effects (icon/capture actions) before clicking, matching a real
  // user who can only click a fully rendered toolbar.
  await tick();
  sortButton?.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 44, clientY: 12 }));
  await tick();
  const menu = getObsidianMenuInstances().at(-1);
  expect(menu).toBeDefined();
  return menu!;
}

function itemTitle(item: ObsidianMockMenuItem): string {
  if (typeof item.title === "string") {
    return item.title;
  }
  // Hinted titles are fragments of [label, hint]; the label is the first node.
  return item.title.firstElementChild?.textContent ?? item.title.textContent ?? "";
}

function findMenuItem(menu: ObsidianMockMenu, title: string): ObsidianMockMenuItem | undefined {
  return menu.items.find((item) => itemTitle(item) === title);
}

function clickMenuItem(menu: ObsidianMockMenu, title: string): void {
  const item = findMenuItem(menu, title);
  expect(item, `expected a "${title}" menu item`).toBeDefined();
  item?.onClick?.(new MouseEvent("click"));
}

function expectMenuItemDisabled(menu: ObsidianMockMenu, title: string): void {
  const item = findMenuItem(menu, title);
  expect(item, `expected a "${title}" menu item`).toBeDefined();
  expect(item?.disabled, `"${title}" should be disabled`).toBe(true);
  expect(item?.onClick, `disabled "${title}" must not register a click handler`).toBeNull();
}

function expectMenuItemEnabled(menu: ObsidianMockMenu, title: string): void {
  const item = findMenuItem(menu, title);
  expect(item, `expected a "${title}" menu item`).toBeDefined();
  expect(item?.disabled, `"${title}" should be enabled`).toBe(false);
  expect(item?.onClick, `enabled "${title}" must register a click handler`).not.toBeNull();
}

function getBoxPickerButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('button[aria-label="Card box"]');
}

async function clickBoxPickerButton(): Promise<ObsidianMockMenu> {
  const button = getBoxPickerButton();
  expect(button).not.toBeNull();
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 60, clientY: 12 }));
  await tick();
  const menu = getObsidianMenuInstances().at(-1);
  expect(menu).toBeDefined();
  return menu!;
}

describe("Toolbar.svelte", () => {
  beforeEach(() => {
    mountedComponents = [];
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
  });

  afterEach(async () => {
    await Promise.all(mountedComponents.map((component) => unmount(component)));
    mountedComponents = [];
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
    vi.restoreAllMocks();
  });

  async function openMoreMenu(): Promise<ObsidianMockMenu> {
    await tick();
    document.querySelector<HTMLButtonElement>(".fce-toolbar-more")?.click();
    await tick();
    const menu = getObsidianMenuInstances().at(-1);
    expect(menu).toBeDefined();
    return menu!;
  }

  it("keeps search visible and moves note creation to More in a narrow card stream", async () => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(280);
    const captured = createCapturedCallbacks();
    mountToolbar({ runtimeDevice: "phone", taskViewAvailable: true }, captured.callbacks);
    const menu = await openMoreMenu();
    expect(Array.from(document.querySelectorAll(".fce-toolbar-actions button"), b => b.getAttribute("aria-label")))
      .toEqual(["Toggle search", "More actions"]);
    clickMenuItem(menu, "Create note");
    expect(captured.toolbarActionEvents.at(-1)).toEqual({ action: "new-note" });
  });

  it.each([["phone", 280], ["tablet", 240]] as const)("retains task filters and search through More on %s", async (runtimeDevice, width) => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(width);
    const captured = createCapturedCallbacks();
    const tools = getUiStrings("en").tasks.tools;
    mountToolbar({ runtimeDevice, taskViewAvailable: true, viewMode: "tasks" }, captured.callbacks);
    const menu = await openMoreMenu();
    const anchor = document.querySelector(".fce-toolbar-more");
    expect(document.querySelector(".fce-toolbar-actions button")?.getAttribute("aria-label"))
      .toBe(width === 280 ? tools.status : "More actions");
    clickMenuItem(menu, tools.date);
    expect(captured.toolbarActionEvents.at(-1)).toEqual({ action: "task-date-filter", anchor });
    if (width === 240) {
      clickMenuItem(await openMoreMenu(), tools.status);
      expect(captured.toolbarActionEvents.at(-1)).toEqual({ action: "task-status", anchor });
    }
    clickMenuItem(await openMoreMenu(), "Toggle search");
    await tick();
    expect(document.activeElement).toBe(document.querySelector(".fce-search-input"));
  });

  it("keeps phone primary actions accessible and routes secondary folder actions through More", async () => {
    const captured = createCapturedCallbacks();
    mountToolbar({ runtimeDevice: "phone", boxSummaries: BOX_SUMMARIES }, captured.callbacks);
    await tick();
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".fce-toolbar-buttons button"));
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Expand navigation", "Create note", "Toggle search", "More actions",
    ]);
    buttons[1]?.click();
    expect(captured.toolbarActionEvents).toEqual([{ action: "new-note" }]);
    buttons[2]?.click();
    await tick();
    expect(document.activeElement).toBe(document.querySelector(".fce-search-input"));
    let menu = await openMoreMenu();
    expect(menu.items.map(itemTitle)).toEqual([
      "Sort & group", "Bulk actions", "Save current view as a card box", "Add current view as a card box rule",
    ]);
    clickMenuItem(menu, "Save current view as a card box");
    expect(captured.boxCommandEvents).toEqual([{ command: "save-scope-as-box" }]);
    menu = await openMoreMenu();
    clickMenuItem(menu, "Add current view as a card box rule");
    const picker = getObsidianMenuInstances().at(-1)!;
    expect(picker.items.map(itemTitle)).toEqual(["Reading", "Plans"]);
    clickMenuItem(picker, "Plans");
    expect(captured.boxCommandEvents.at(-1)).toEqual({ command: "add-scope-to-box", boxId: "box-2" });
    menu = await openMoreMenu();
    clickMenuItem(menu, "Sort & group");
    const sortMenu = getObsidianMenuInstances().at(-1)!;
    expect(sortMenu).not.toBe(menu);
    // Reuse the full sort/group surface and its original callbacks.
    clickMenuItem(sortMenu, "Filename");
    expect(captured.sortEvents).toEqual([{ field: "name", direction: "desc" }]);
    expect(sortMenu.positions).toEqual(menu.positions);
    menu = await openMoreMenu();
    clickMenuItem(menu, "Bulk actions");
    expect(captured.toolbarActionEvents.at(-1)).toEqual({ action: "bulk" });
  });

  it("provides a visible localized bulk exit without box configuration", async () => {
    const captured = createCapturedCallbacks();
    const strings = getUiStrings("zh");
    mountToolbar({ runtimeDevice: "phone", bulkMode: true, selectedCount: 2,
      activeBoxId: "box-1", activeBoxName: "Reading", strings }, captured.callbacks);
    await tick();
    const exit = document.querySelector<HTMLButtonElement>(`button[aria-label="${strings.toolbar.actions.exitBulk}"]`);
    expect(exit?.classList.contains("is-selected")).toBe(true);
    expect(document.querySelector(".fce-toolbar-bulk-summary")?.textContent).toContain(strings.toolbar.bulkSummary(2));
    const menu = await openMoreMenu();
    expect(findMenuItem(menu, strings.toolbar.actions.exitBulk)?.checked).toBe(true);
    expect(findMenuItem(menu, strings.box.saveScopeTitle)).toBeUndefined();
    expect(findMenuItem(menu, strings.box.configureTitle)).toBeUndefined();
    exit?.click();
    expect(captured.toolbarActionEvents).toEqual([{ action: "bulk" }]);
  });

  it("retains link pinning and snapshots in the compact menu without folder-only commands", async () => {
    const captured = createCapturedCallbacks();
    mountToolbar({ runtimeDevice: "phone", linksDirection: "outgoing", linksPinned: true,
      supportsLinksSnapshot: true, supportsBoxRuleSeeding: false }, captured.callbacks);
    const strings = getUiStrings("en");
    let menu = await openMoreMenu();
    expect(findMenuItem(menu, strings.box.saveScopeTitle)).toBeUndefined();
    expect(findMenuItem(menu, strings.links.resumeFollow)?.checked).toBe(true);
    clickMenuItem(menu, strings.links.resumeFollow);
    menu = await openMoreMenu();
    clickMenuItem(menu, strings.links.saveSnapshot);
    expect(captured.toolbarActionEvents).toEqual([{ action: "links-pin-toggle" }, { action: "links-save-snapshot" }]);
  });

  it("closes the compact menu when its toolbar is unmounted", async () => {
    const { component } = mountToolbar({ runtimeDevice: "phone" });
    const menu = await openMoreMenu();
    const hide = vi.spyOn(menu, "hide");
    await disposeMountedComponent(component);
    expect(hide).toHaveBeenCalledOnce();
  });

  it("keeps the search input closed while the focus token is zero", async () => {
    const { component } = mountToolbar({ searchFocusToken: 0 });
    await tick();

    expect(document.querySelector(".fce-search-input")).toBeNull();

    await disposeMountedComponent(component);
  });

  it("opens and focuses the search input when the focus token increments", async () => {
    const { component } = mountToolbar({ searchFocusToken: 1 });
    await tick();
    await tick();

    const input = document.querySelector<HTMLInputElement>(".fce-search-input");
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);

    await disposeMountedComponent(component);
  });

  it("does not render folder or tag controls", async () => {
    const { component } = mountToolbar();

    expect(document.querySelector('button[aria-label="Folder scope"]')).toBeNull();
    expect(document.querySelector('button[aria-label="Tag filter"]')).toBeNull();
    expect(document.querySelector('button[aria-label="Including subfolders"]')).toBeNull();

    await disposeMountedComponent(component);
  });

  it("renders first-row controls in the slim sequence", async () => {
    const { component } = mountToolbar();

    const buttonsRow = document.querySelector<HTMLDivElement>(".fce-toolbar-buttons");
    expect(buttonsRow).not.toBeNull();

    const buttons = Array.from(buttonsRow?.querySelectorAll("button") || []);
    const expectedLabels = [
      "Expand navigation",
      "Create note",
      "Sort & group",
      "Bulk actions",
      "Card box",
      "Toggle search",
    ];

    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(expectedLabels);

    await disposeMountedComponent(component);
  });

  it("combines saving and adding to existing boxes under one card-box button", async () => {
    let { component } = mountToolbar();

    expect(getBoxPickerButton()).not.toBeNull();
    const menu = await clickBoxPickerButton();
    expect(menu.items.map(itemTitle)).toEqual(["Save current view as a card box"]);
    expect(menu.separators).toBe(0);

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ boxSummaries: BOX_SUMMARIES }));

    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".fce-toolbar-buttons button"));
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Expand navigation",
      "Create note",
      "Sort & group",
      "Bulk actions",
      "Card box",
      "Toggle search",
    ]);

    await disposeMountedComponent(component);
  });

  it("hides add-current-view-to-box inside a card box", async () => {
    const { component } = mountToolbar({
      boxSummaries: BOX_SUMMARIES,
      activeBoxId: "box-1",
      activeBoxName: "Reading",
    });

    expect(getBoxPickerButton()).toBeNull();

    await disposeMountedComponent(component);
  });

  it("toggles an Obsidian DOM menu anchored below the card-box button", async () => {
    const { component } = mountToolbar({ boxSummaries: BOX_SUMMARIES });
    vi.spyOn(getBoxPickerButton()!, "getBoundingClientRect").mockReturnValue({ left: 40, bottom: 32 } as DOMRect);

    const menu = await clickBoxPickerButton();
    const hide = vi.spyOn(menu, "hide");
    expect(menu.useNativeMenu).toBe(false);
    expect(menu.positions).toEqual([{ x: 40, y: 32, overlap: true }]);
    expect(getBoxPickerButton()?.classList.contains("is-selected")).toBe(true);
    expect(getBoxPickerButton()?.getAttribute("aria-expanded")).toBe("true");

    await clickBoxPickerButton();
    expect(hide).toHaveBeenCalledOnce();
    expect(getBoxPickerButton()?.classList.contains("is-selected")).toBe(false);
    expect(getBoxPickerButton()?.getAttribute("aria-expanded")).toBe("false");

    await disposeMountedComponent(component);
  });

  it("adds the current view to the picked box and closes the popup", async () => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({ boxSummaries: BOX_SUMMARIES }, captured.callbacks);

    const menu = await clickBoxPickerButton();
    const hide = vi.spyOn(menu, "hide");
    expect(menu.items.map(itemTitle)).toEqual([
      "Save current view as a card box", "Add current view as a card box rule", "Reading", "Plans",
    ]);
    expect(menu.separators).toBe(1);
    expectMenuItemDisabled(menu, "Add current view as a card box rule");
    clickMenuItem(menu, "Plans");
    await tick();

    expect(captured.boxCommandEvents).toEqual([{ command: "add-scope-to-box", boxId: "box-2" }]);
    expect(hide).toHaveBeenCalledOnce();
    expect(getBoxPickerButton()?.getAttribute("aria-expanded")).toBe("false");

    await disposeMountedComponent(component);
  });

  it("resets after host dismissal and closes on sort or unmount", async () => {
    const { component } = mountToolbar({ boxSummaries: BOX_SUMMARIES });
    const onHide = vi.spyOn(ObsidianMockMenu.prototype, "onHide");

    await clickBoxPickerButton();
    // Obsidian dismisses the menu on outside click or Escape.
    onHide.mock.calls.at(-1)?.[0]();
    await tick();
    expect(getBoxPickerButton()?.getAttribute("aria-expanded")).toBe("false");

    const menu = await clickBoxPickerButton();
    const hide = vi.spyOn(menu, "hide");
    await openSortMenu();

    expect(hide).toHaveBeenCalledOnce();
    expect(getBoxPickerButton()?.getAttribute("aria-expanded")).toBe("false");
    expect(getObsidianMenuInstances()).toHaveLength(3);

    const reopened = await clickBoxPickerButton();
    const hideOnUnmount = vi.spyOn(reopened, "hide");
    await disposeMountedComponent(component);
    expect(hideOnUnmount).toHaveBeenCalledOnce();
  });

  it("toggles the navigation pane through a dedicated callback", async () => {
    const captured = createCapturedCallbacks();
    const onToggleNavPane = vi.fn();
    let { component } = mountToolbar({ navVisible: false, onToggleNavPane }, captured.callbacks);

    const expandButton = document.querySelector<HTMLButtonElement>('button[aria-label="Expand navigation"]');
    expect(expandButton).not.toBeNull();
    expandButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(onToggleNavPane).toHaveBeenCalledTimes(1);
    expect(captured.toolbarActionEvents).toEqual([]);

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ navVisible: true, onToggleNavPane }, captured.callbacks));

    const collapseButton = document.querySelector<HTMLButtonElement>('button[aria-label="Collapse navigation"]');
    expect(collapseButton).not.toBeNull();
    expect(collapseButton?.classList.contains("is-selected")).toBe(false);

    await disposeMountedComponent(component);
  });

  it("builds the DOM sort & group menu with four headed sections and trailing commands", async () => {
    const { component } = mountToolbar();

    const menu = await openSortMenu();

    expect(menu.items.map(itemTitle)).toEqual([
      "Sort by", "Edited time", "Created time", "Filename",
      "Order", "Ascending", "Descending",
      "Group by", "None", "Folder", "Tag", "Task status",
      "Group order", "Default", "Name", "Card count", "Ascending", "Descending",
      "Collapse all", "Expand all",
    ]);
    expect(menu.separators).toBe(5);

    await disposeMountedComponent(component);
  });

  it("decorates the DOM menu surface and marks the four section headings", async () => {
    const { component } = mountToolbar();

    const menu = await openSortMenu();

    expect(menu.classNames.has("fce-sort-group-menu")).toBe(true);
    expect(
      menu.items
        .filter((item) => item.classNames.has("fce-menu-section-title"))
        .map(itemTitle),
    ).toEqual(["Sort by", "Order", "Group by", "Group order"]);

    await disposeMountedComponent(component);
  });

  it("anchors the DOM menu under the sort trigger button", async () => {
    const { component } = mountToolbar();

    const sortButton = getSortButton();
    expect(sortButton).not.toBeNull();
    if (sortButton) {
      sortButton.getBoundingClientRect = () => ({ left: 40, top: 96, bottom: 124 }) as DOMRect;
    }

    const menu = await openSortMenu();

    expect(menu.positions).toEqual([{ x: 40, y: 124, overlap: true }]);

    await disposeMountedComponent(component);
  });

  it("marks the current selections as checked", async () => {
    const { component } = mountToolbar({
      sortField: "mtime",
      sortDirection: "desc",
      group: { dimension: "none", orderBy: "default", orderDirection: "asc" },
    });

    const menu = await openSortMenu();

    expect(
      menu.items.filter((item) => item.checked).map(itemTitle),
    ).toEqual(["Edited time", "Descending", "None", "Default", "Ascending"]);
    expect(menu.items.filter((item) => !item.checked)).toHaveLength(
      menu.items.length - 5,
    );

    await disposeMountedComponent(component);
  });

  it("emits sort-change for orthogonal field and direction picks", async () => {
    const captured = createCapturedCallbacks();
    let { component } = mountToolbar({ sortField: "mtime", sortDirection: "desc" }, captured.callbacks);

    let menu = await openSortMenu();
    clickMenuItem(menu, "Filename");

    expect(captured.sortEvents).toEqual([{ field: "name", direction: "desc" }]);

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ sortField: "name", sortDirection: "desc" }, captured.callbacks));

    menu = await openSortMenu();
    clickMenuItem(menu, "Ascending");

    expect(captured.sortEvents).toEqual([
      { field: "name", direction: "desc" },
      { field: "name", direction: "asc" },
    ]);

    await disposeMountedComponent(component);
  });

  it("does not emit when the already-selected field or direction is picked", async () => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({ sortField: "mtime", sortDirection: "desc" }, captured.callbacks);

    const menu = await openSortMenu();
    clickMenuItem(menu, "Edited time");
    clickMenuItem(menu, "Descending");

    expect(captured.sortEvents).toEqual([]);

    await disposeMountedComponent(component);
  });

  it("omits box-rule grouping outside box scope and routes it as the last option inside box scope", async () => {
    const captured = createCapturedCallbacks();
    let { component } = mountToolbar(
      { availableGroupDimensions: AVAILABLE_FOLDER_DIMENSIONS },
      captured.callbacks,
    );

    let menu = await openSortMenu();

    expect(findMenuItem(menu, "Card box rule")).toBeUndefined();
    expectMenuItemEnabled(menu, "Folder");

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({
      availableGroupDimensions: AVAILABLE_BOX_DIMENSIONS,
      activeBoxId: "box-1",
      activeBoxName: "Reading",
      group: { dimension: "none", orderBy: "count", orderDirection: "desc" },
    }, captured.callbacks));

    menu = await openSortMenu();

    expectMenuItemEnabled(menu, "Card box rule");
    const groupHeadingIndex = menu.items.findIndex((item) => itemTitle(item) === "Group by");
    expect(menu.items.slice(groupHeadingIndex + 1, groupHeadingIndex + 6).map(itemTitle)).toEqual([
      "None", "Folder", "Tag", "Task status", "Card box rule",
    ]);
    clickMenuItem(menu, "Card box rule");

    expect(captured.groupChangeEvents).toEqual([
      { dimension: "box-rule", orderBy: "count", orderDirection: "desc" },
    ]);

    await disposeMountedComponent(component);
  });

  it("routes a visible property selection with its normalized key", async () => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({
      availableGroupDimensions: [...AVAILABLE_FOLDER_DIMENSIONS, "property"],
      visibleGroupProperties: [{ key: "status", label: "Status" }],
    }, captured.callbacks);
    const menu = await openSortMenu();
    expect(findMenuItem(menu, "Property")?.disabled).toBe(true);
    clickMenuItem(menu, "Status");
    expect(captured.groupChangeEvents).toEqual([
      { dimension: "property", propertyKey: "status", orderBy: "default", orderDirection: "asc" },
    ]);
    await disposeMountedComponent(component);
  });

  it("gates group order and collapse rows on the active dimension and segment count", async () => {
    const captured = createCapturedCallbacks();
    let { component } = mountToolbar({ groupSegmentCount: 0 }, captured.callbacks);

    let menu = await openSortMenu();

    for (const title of ["Default", "Name", "Card count", "Collapse all", "Expand all"]) {
      expectMenuItemDisabled(menu, title);
    }
    // Group-order direction rows share titles with the sort-direction rows, so
    // assert on their positions instead: they follow the order-by rows.
    const orderDirectionItems = menu.items.filter(
      (item) => itemTitle(item) === "Ascending" || itemTitle(item) === "Descending",
    );
    expect(orderDirectionItems).toHaveLength(4);
    expect(orderDirectionItems.slice(2).every((item) => item.disabled && item.onClick === null)).toBe(true);

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({
      group: { dimension: "folder", orderBy: "default", orderDirection: "asc" },
      groupSegmentCount: 3,
    }, captured.callbacks));

    menu = await openSortMenu();

    for (const title of ["Default", "Name", "Card count", "Collapse all", "Expand all"]) {
      expectMenuItemEnabled(menu, title);
    }

    clickMenuItem(menu, "Collapse all");

    expect(captured.groupCollapseEvents).toEqual([{ command: "collapse-all" }]);

    menu = await openSortMenu();
    clickMenuItem(menu, "Card count");

    expect(captured.groupChangeEvents).toEqual([
      { dimension: "folder", orderBy: "count", orderDirection: "asc" },
    ]);

    await disposeMountedComponent(component);
  });

  it("reflects active grouping on the sort trigger button without transient menu state", async () => {
    let { component } = mountToolbar();

    expect(getSortButton()?.hasAttribute("aria-expanded")).toBe(false);
    expect(getSortButton()?.classList.contains("is-selected")).toBe(false);

    await openSortMenu();
    expect(getSortButton()?.hasAttribute("aria-expanded")).toBe(false);

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({
      group: { dimension: "tag", orderBy: "default", orderDirection: "asc" },
    }));
    await tick();

    expect(getSortButton()?.hasAttribute("aria-expanded")).toBe(false);
    expect(getSortButton()?.classList.contains("is-selected")).toBe(true);

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ strings: getUiStrings("zh") }));
    await tick();

    expect(getSortButton()?.getAttribute("aria-label")).toBe("排序与分组");

    await disposeMountedComponent(component);
  });

  it("renders search as a toggleable first-row control and autofocuses when expanded", async () => {
    const { component } = mountToolbar();

    let searchInput = document.querySelector<HTMLInputElement>('input[aria-label="Search notes"]');
    expect(searchInput).toBeNull();

    const toggleButton = document.querySelector<HTMLButtonElement>('button[aria-label="Toggle search"]');
    expect(toggleButton).not.toBeNull();

    toggleButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    await tick();

    searchInput = document.querySelector<HTMLInputElement>('input[aria-label="Search notes"]');
    expect(searchInput).not.toBeNull();
    expect(document.querySelector(".fce-toolbar-search-row")).not.toBeNull();
    expect(document.activeElement).toBe(searchInput);

    await disposeMountedComponent(component);
  });

  it("emits onSearchQueryChange when typing in the search input", async () => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({}, captured.callbacks);

    const toggleButton = document.querySelector<HTMLButtonElement>('button[aria-label="Toggle search"]');
    toggleButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    await tick();

    const searchInput = document.querySelector<HTMLInputElement>('input[aria-label="Search notes"]');
    expect(searchInput).not.toBeNull();

    if (searchInput) {
      searchInput.value = "my search query";
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    }

    expect(captured.searchQueryChangeEvents).toEqual([{ query: "my search query" }]);

    await disposeMountedComponent(component);
  });

  it("clears an expanded search query with the x icon button", async () => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({ searchQuery: "active query" }, captured.callbacks);

    const toggleButton = document.querySelector<HTMLButtonElement>('button[aria-label="Toggle search"]');
    toggleButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    await tick();

    const clearButton = document.querySelector<HTMLButtonElement>('button[aria-label="Clear search query"]');
    expect(clearButton).not.toBeNull();

    clearButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(captured.searchQueryResetEvents).toEqual([{ source: "clear-button" }]);
    expect(captured.searchQueryChangeEvents).toEqual([]);

    await disposeMountedComponent(component);
  });

  it("places search field and sort menus between the input and clear button", async () => {
    const onSearchFieldScopeChange = vi.fn();
    const onSearchSortChange = vi.fn();
    const { component, target } = mountToolbar({ searchQuery: "needle", searchFocusToken: 1 }, {
      onSearchFieldScopeChange, onSearchSortChange,
    });
    await tick();
    const buttons = Array.from(target.querySelectorAll<HTMLButtonElement>(".fce-toolbar-search button"));
    expect(buttons.map(button => button.getAttribute("aria-label"))).toEqual([
      "Search fields · Title and body", "Search result order · Relevance", "Clear search query",
    ]);

    buttons[0].click();
    const fieldsMenu = getObsidianMenuInstances().at(-1)!;
    expect(fieldsMenu.items.map(itemTitle)).toEqual(["Title and body", "Title only"]);
    clickMenuItem(fieldsMenu, "Title only");
    expect(onSearchFieldScopeChange).toHaveBeenCalledWith("title");

    buttons[1].click();
    const sortMenu = getObsidianMenuInstances().at(-1)!;
    expect(sortMenu.items.map(itemTitle)).toEqual(Object.values(getUiStrings("en").toolbar.search.sorts));
    expect(findMenuItem(sortMenu, "Relevance")?.checked).toBe(true);
    clickMenuItem(sortMenu, "Created time (oldest first)");
    expect(onSearchSortChange).toHaveBeenCalledWith("ctime-asc");
    await disposeMountedComponent(component);
  });

  it.each(["en", "zh"] as const)("shows effective box filters and emits a clear intent (%s)", async (locale) => {
    const captured = createCapturedCallbacks();
    const strings = getUiStrings(locale);
    const items = buildBrowseFilterChips({ tags: ["work", "project/nested"], properties: [] },
      resolveSourceCapabilities(createBoxScope("box-1")), [], strings.property);
    const { component } = mountToolbar({ activeBoxId: "box-1", strings,
      browseFilterState: { tagCount: 2, propertyValueCount: 0, items, canClearEmptyResult: false } }, captured.callbacks);
    await tick();
    expect(document.querySelector(".fce-active-filters")?.textContent).toContain(strings.toolbar.activeFilters);
    expect(Array.from(document.querySelectorAll(".fce-filter-chip-label"), (node) => node.textContent))
      .toEqual(["work", "project/nested"]);
    document.querySelector<HTMLButtonElement>(".fce-filter-chip-remove")!.click();
    expect(captured.toolbarActionEvents).toEqual([{ action: "remove-browse-filter", filter: { kind: "tag", tag: "work" } }]);
    captured.toolbarActionEvents.length = 0;
    const clear = document.querySelector<HTMLButtonElement>(`button[aria-label="${strings.toolbar.clearBrowseFilters}"]`)!;
    clear.click();
    expect(captured.toolbarActionEvents).toEqual([{ action: "clear-browse-filters" }]);
    expect(document.querySelector(".fce-filters-paused")).toBeNull();
    await disposeMountedComponent(component);
  });

  it.each(["en", "zh"] as const)("shows property values as individually removable chips (%s)", async (locale) => {
    const captured = createCapturedCallbacks();
    const strings = getUiStrings(locale);
    const properties = [
      { key: "status", values: [{ kind: "text" as const, value: "open" }, { kind: "text" as const, value: "closed" }] },
      { key: "done", values: [{ kind: "boolean" as const, value: false }] },
      { key: "owner", values: [{ kind: "missing" as const }] },
    ];
    const items = buildBrowseFilterChips({ tags: [], properties },
      resolveSourceCapabilities(createFolderScope("notes", true)), [], strings.property);
    const { component } = mountToolbar({ strings,
      browseFilterState: { tagCount: 0, propertyValueCount: 4, items, canClearEmptyResult: true } }, captured.callbacks);
    await tick();
    expect(Array.from(document.querySelectorAll(".fce-filter-chip-key"), (node) => node.textContent))
      .toEqual(["status", "status", "done", "owner"]);
    expect(Array.from(document.querySelectorAll(".fce-filter-chip-content > .fce-filter-chip-label"), (node) => node.textContent))
      .toEqual(["open", "closed", strings.property.valueFalse, strings.property.valueUnassigned]);
    const removeButtons = document.querySelectorAll<HTMLButtonElement>(".fce-filter-chip-remove");
    expect(removeButtons[1].getAttribute("aria-label")).toBe(strings.toolbar.removeFilter("status: closed"));
    removeButtons[1].click();
    expect(captured.toolbarActionEvents).toEqual([{ action: "remove-browse-filter",
      filter: { kind: "property", key: "status", ref: { kind: "text", value: "closed" } } }]);
    expect(document.querySelector(".fce-clear-browse-filters")).not.toBeNull();
    await disposeMountedComponent(component);
  });

  it("renders the paused-filters hint only when a non-folder scope keeps active filters dormant", async () => {
    let { component } = mountToolbar({ activeBoxId: "box-1", filtersPaused: undefined });
    await tick();
    expect(document.querySelector(".fce-filters-paused")).toBeNull();
    expect(document.querySelector(".fce-toolbar-content-row")).toBeNull();
    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ linksDirection: "backlinks", filtersPaused: true }));
    await tick();
    const pausedEl = document.querySelector<HTMLElement>(".fce-toolbar-content-row .fce-filters-paused");
    expect(pausedEl?.textContent).toBe("Tag/property filters are paused in this view");
    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ linksDirection: "backlinks", filtersPaused: true, strings: getUiStrings("zh") }));
    await tick();
    expect(document.querySelector(".fce-filters-paused")?.textContent)
      .toBe("标签/属性筛选已在当前视图暂停");
    await disposeMountedComponent(component);

    // A folder scope applies its filters, so no paused hint renders even if the host flag is stale.
    ({ component } = mountToolbar({ filtersPaused: false }));
    await tick();
    expect(document.querySelector(".fce-filters-paused")).toBeNull();
    await disposeMountedComponent(component);
  });

  it("renders search status badges only when exceptional search states are active", async () => {
    let { component } = mountToolbar({ searchStatus: "idle" });
    expect(document.querySelector(".fce-toolbar-content-row")).toBeNull();
    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ searchStatus: "ready" }));
    await tick();
    expect(document.querySelector(".fce-toolbar-content-row")).toBeNull();
    await disposeMountedComponent(component);

    const expectedStatuses = {
      building: "Building index",
      unavailable: "Search unavailable",
      "rebuild-required": "Rebuild required",
      error: "Search error",
    } as const;

    for (const searchStatus of ["building", "unavailable", "rebuild-required", "error"] as const) {
      ({ component } = mountToolbar({ searchStatus }));
      await tick();

      const searchStatusEl = document.querySelector<HTMLElement>(".fce-toolbar-content-row .fce-search-status");
      expect(searchStatusEl).not.toBeNull();
      expect(searchStatusEl?.getAttribute("data-search-status")).toBe(searchStatus);
      expect(searchStatusEl?.textContent).toBe(expectedStatuses[searchStatus]);

      await disposeMountedComponent(component);
    }
  });

  it("emits save-scope-as-box from the toolbar and hides it in box mode", async () => {
    const captured = createCapturedCallbacks();
    let { component } = mountToolbar({}, captured.callbacks);

    const menu = await clickBoxPickerButton();
    const hide = vi.spyOn(menu, "hide");
    clickMenuItem(menu, "Save current view as a card box");
    await tick();

    expect(captured.boxCommandEvents).toContainEqual({ command: "save-scope-as-box" });
    expect(hide).toHaveBeenCalledOnce();
    expect(getBoxPickerButton()?.getAttribute("aria-expanded")).toBe("false");

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ activeBoxId: "box-1", activeBoxName: "Reading" }, captured.callbacks));
    await tick();

    expect(
      getBoxPickerButton(),
    ).toBeNull();

    await disposeMountedComponent(component);
  });

  it("renders only the browsed folder as scope text, with tags in the filter row", async () => {
    const items = buildBrowseFilterChips({ tags: ["work", "idea"], properties: [] },
      resolveSourceCapabilities(createFolderScope("Projects/2026/Notes", true)), [], getUiStrings("en").property);
    let { component } = mountToolbar({
      folderPath: "Projects/2026/Notes",
      activeFilterTags: ["work", "idea"],
      browseFilterState: { tagCount: 2, propertyValueCount: 0, items, canClearEmptyResult: false },
    });
    await tick();

    let scope = document.querySelector<HTMLElement>(".fce-toolbar-scope");
    expect(scope).not.toBeNull();
    expect(scope?.classList.contains("is-box")).toBe(false);
    expect(document.querySelector(".fce-toolbar-scope-text")?.textContent).toBe("Notes");
    expect(Array.from(document.querySelectorAll(".fce-filter-chip-label"), (chip) => chip.textContent))
      .toEqual(["work", "idea"]);

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ folderPath: "/", activeFilterTags: [] }));
    await tick();

    expect(document.querySelector(".fce-toolbar-scope-text")?.textContent).toBe("Root /");

    await disposeMountedComponent(component);

    ({ component } = mountToolbar({ activeBoxId: "box-1", activeBoxName: "Reading" }));
    await tick();

    scope = document.querySelector<HTMLElement>(".fce-toolbar-scope");
    expect(scope?.classList.contains("is-box")).toBe(true);
    expect(document.querySelector(".fce-toolbar-scope-text")?.textContent).toBe("Reading");

    await disposeMountedComponent(component);
  });

  it("keeps the bulk button highlighted while bulk mode is active", async () => {
    const { component } = mountToolbar({ bulkMode: true });
    await tick();

    const bulkButton = document.querySelector<HTMLButtonElement>('button[aria-label="Bulk actions"]');
    expect(bulkButton?.classList.contains("is-selected")).toBe(true);
    expect(document.querySelector(".fce-toolbar-bulk-strip")).not.toBeNull();

    await disposeMountedComponent(component);
  });

  it.each([null, "box-1"])("emits new-note without staying selected in scope %s", async (activeBoxId) => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({ activeBoxId, activeBoxName: "Reading" }, captured.callbacks);

    const createNoteButton = document.querySelector<HTMLButtonElement>('button[aria-label="Create note"]');
    expect(createNoteButton).not.toBeNull();
    expect(createNoteButton?.classList.contains("is-selected")).toBe(false);

    createNoteButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();

    expect(captured.toolbarActionEvents).toEqual([{ action: "new-note" }]);
    expect(createNoteButton?.classList.contains("is-selected")).toBe(false);

    await disposeMountedComponent(component);
  });

  it("renders only one destructive bulk action", async () => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({
      bulkMode: true,
      selectedCount: 3,
      bulkAnchorPath: "some/path.md",
      canBulkSelectAll: true,
      canBulkClearSelection: true,
      canBulkMoveSelected: true,
      canBulkEditTagsSelected: true,
      canBulkEditPropertiesSelected: false,
      canBulkDeleteSelected: true,
      canBulkMergeSelected: true,
    }, captured.callbacks);

    await tick();

    const bulkActions = document.querySelector<HTMLDivElement>(".fce-toolbar-bulk-actions");
    const bulkButtons = Array.from(bulkActions?.querySelectorAll<HTMLButtonElement>("button") || []);
    expect(bulkButtons).toHaveLength(9);
    const tagsButton = bulkButtons.find((button) => button.getAttribute("data-tooltip") === "Bulk tag operations");
    const propertiesButton = bulkButtons.find((button) => button.getAttribute("data-tooltip") === "Bulk property operations");
    expect(tagsButton?.disabled).toBe(false);
    expect(propertiesButton?.disabled).toBe(true);
    tagsButton?.click();
    expect(captured.toolbarActionEvents).toEqual([{ action: "bulk-edit-tags-selected" }]);
    captured.toolbarActionEvents.length = 0;


    const colorButton = bulkButtons.find(button => button.getAttribute("aria-label") === "Background color")!;
    colorButton.click();
    expect(captured.toolbarActionEvents).toEqual([{ action: "bulk-background-color", position: { x: 0, y: 0 } }]);
    captured.toolbarActionEvents.length = 0;

    const destructiveButtons = bulkButtons.filter((button) => button.classList.contains("is-destructive"));
    expect(destructiveButtons).toHaveLength(1);
    expect(destructiveButtons[0]?.getAttribute("data-tooltip")).toBe("Delete selected");

    bulkButtons[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    bulkButtons[8]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();

    expect(captured.toolbarActionEvents).toEqual([
      { action: "bulk-select-all" },
      { action: "bulk-delete-selected" },
    ]);

    await disposeMountedComponent(component);
  });

  it("adds a remove-from-card-box bulk action only in box mode", async () => {
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar({
      bulkMode: true,
      selectedCount: 2,
      activeBoxId: "box-1",
      activeBoxName: "Alpha",
      canBulkSelectAll: true,
      canBulkClearSelection: true,
      canBulkMoveSelected: true,
      canBulkEditTagsSelected: true,
      canBulkEditPropertiesSelected: false,
      canBulkDeleteSelected: true,
      canBulkMergeSelected: true,
    }, captured.callbacks);

    await tick();

    const bulkActions = document.querySelector<HTMLDivElement>(".fce-toolbar-bulk-actions");
    const bulkButtons = Array.from(bulkActions?.querySelectorAll<HTMLButtonElement>("button") || []);
    expect(bulkButtons).toHaveLength(10);

    const addButton = bulkButtons.find(
      (button) => button.getAttribute("data-tooltip") === "Add to card box",
    );
    const removeButton = bulkButtons.find(
      (button) => button.getAttribute("data-tooltip") === "Remove from card box",
    );
    expect(addButton?.getAttribute("data-icon")).toBe(BULK_ADD_TO_BOX_ICON);
    expect(removeButton?.getAttribute("data-icon")).toBe(BULK_REMOVE_FROM_BOX_ICON);

    removeButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();

    expect(captured.toolbarActionEvents).toEqual([{ action: "bulk-remove-from-box" }]);

    await disposeMountedComponent(component);
  });
});

function linksScopeProps(locale: "en" | "zh", extras: Record<string, unknown> = {}): Record<string, unknown> {
  const strings = getUiStrings(locale);
  return {
    strings,
    folderPath: "/",
    linksDirection: "backlinks",
    linksNoteName: "Note",
    linksPinned: false,
    linksLabel: `\u201cNote\u201d${strings.toolbar.scope.separator}${strings.links.directionBacklinks}`,
    supportsLinksSnapshot: true,
    supportsBoxRuleSeeding: false,
    ...extras,
  };
}

function clickToolbarActionButtons(): void {
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>(".fce-toolbar-actions button"))) {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
}

describe("Toolbar.svelte links controls", () => {
  beforeEach(() => {
    mountedComponents = [];
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
  });

  afterEach(async () => {
    await Promise.all(mountedComponents.map((component) => unmount(component)));
    mountedComponents = [];
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
    vi.restoreAllMocks();
  });

  it.each(["en", "zh"] as const)(
    "renders no links buttons in folder scope (%s)",
    async (locale) => {
      const strings = getUiStrings(locale);
      const { component } = mountToolbar({ strings });
      await tick();

      expect(document.querySelector(`button[aria-label="${strings.links.pinToNote}"]`)).toBeNull();
      expect(document.querySelector(`button[aria-label="${strings.links.resumeFollow}"]`)).toBeNull();
      expect(document.querySelector(`button[aria-label="${strings.links.saveSnapshot}"]`)).toBeNull();
      expect(document.querySelector('button[data-icon="pin"]')).toBeNull();
      expect(document.querySelector(".fce-toolbar-links")).toBeNull();
      expect(document.querySelector(".fce-toolbar-scope")?.classList.contains("is-links")).toBe(false);

      await disposeMountedComponent(component);
    },
  );

  it.each(["en", "zh"] as const)(
    "renders links controls in folder-consistent order with pressed/selected state and composed label (%s)",
    async (locale) => {
      const strings = getUiStrings(locale);
      const label = `\u201cNote\u201d${strings.toolbar.scope.separator}${strings.links.directionBacklinks}`;
      const { component } = mountToolbar(linksScopeProps(locale));
      await tick();

      const pin = document.querySelector<HTMLButtonElement>(
        `button[aria-label="${strings.links.pinToNote}"]`,
      );
      expect(pin).not.toBeNull();
      expect(pin?.getAttribute("aria-pressed")).toBe("false");
      expect(pin?.classList.contains("is-selected")).toBe(false);
      expect(pin?.getAttribute("data-icon")).toBe("pin");
      expect(document.querySelector(`button[aria-label="${strings.links.saveSnapshot}"]`)).not.toBeNull();
      expect(document.querySelector(`button[aria-label="${strings.links.saveSnapshot}"]`)?.getAttribute("data-icon"))
        .toBe("package-plus");
      expect(Array.from(document.querySelectorAll<HTMLButtonElement>(".fce-toolbar-actions button"))
        .map((button) => button.getAttribute("aria-label"))).toEqual([
          strings.links.pinToNote,
          strings.toolbar.actions.newNoteTitle,
          strings.sortGroup.title,
          strings.toolbar.actions.bulkTitle,
          strings.links.saveSnapshot,
          strings.toolbar.actions.toggleSearch,
        ]);
      expect(document.querySelector(".fce-toolbar-links")).toBeNull();
      expect(document.querySelector(".fce-toolbar-scope")?.classList.contains("is-links")).toBe(true);
      expect(document.querySelector(".fce-toolbar-scope-text")?.textContent).toBe(label);

      await disposeMountedComponent(component);
    },
  );

  it.each(["en", "zh"] as const)(
    "marks the pin toggle pressed and selected when pinned (%s)",
    async (locale) => {
      const strings = getUiStrings(locale);
      const { component } = mountToolbar(linksScopeProps(locale, { linksPinned: true }));
      await tick();

      const pin = document.querySelector<HTMLButtonElement>(
        `button[aria-label="${strings.links.resumeFollow}"]`,
      );
      expect(pin).not.toBeNull();
      expect(pin?.getAttribute("aria-pressed")).toBe("true");
      expect(pin?.classList.contains("is-selected")).toBe(true);
      expect(document.querySelector(`button[aria-label="${strings.links.pinToNote}"]`)).toBeNull();

      await disposeMountedComponent(component);
    },
  );

  it.each(["en", "zh"] as const)("emits pin-toggle and snapshot command ids (%s)", async (locale) => {
    const strings = getUiStrings(locale);
    const captured = createCapturedCallbacks();
    const { component } = mountToolbar(linksScopeProps(locale, { linksPinned: true }), captured.callbacks);
    await tick();

    document.querySelector<HTMLButtonElement>(`button[aria-label="${strings.links.resumeFollow}"]`)
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    document.querySelector<HTMLButtonElement>(`button[aria-label="${strings.links.saveSnapshot}"]`)
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();

    expect(captured.toolbarActionEvents).toEqual([
      { action: "links-pin-toggle" },
      { action: "links-save-snapshot" },
    ]);
    expect(captured.toolbarActionEvents.map((event) => event.action)).not.toContain("links-backlinks");
    expect(captured.toolbarActionEvents.map((event) => event.action)).not.toContain("links-outgoing");

    await disposeMountedComponent(component);
  });

  it("never emits links-backlinks or links-outgoing from toolbar buttons", async () => {
    const folderCaptured = createCapturedCallbacks();
    const folder = mountToolbar({}, folderCaptured.callbacks);
    await tick();
    clickToolbarActionButtons();
    await tick();
    expect(folderCaptured.toolbarActionEvents.map((event) => event.action)).not.toContain("links-backlinks");
    expect(folderCaptured.toolbarActionEvents.map((event) => event.action)).not.toContain("links-outgoing");
    await disposeMountedComponent(folder.component);

    const linksCaptured = createCapturedCallbacks();
    const links = mountToolbar(linksScopeProps("en"), linksCaptured.callbacks);
    await tick();
    clickToolbarActionButtons();
    await tick();
    expect(linksCaptured.toolbarActionEvents.map((event) => event.action)).not.toContain("links-backlinks");
    expect(linksCaptured.toolbarActionEvents.map((event) => event.action)).not.toContain("links-outgoing");
    expect(linksCaptured.toolbarActionEvents).toContainEqual({ action: "links-pin-toggle" });
    expect(linksCaptured.toolbarActionEvents).toContainEqual({ action: "links-save-snapshot" });

    await disposeMountedComponent(links.component);
  });

  it("hides the snapshot button outside links scope", async () => {
    const { component } = mountToolbar();
    await tick();

    expect(document.querySelector(`button[aria-label="${getUiStrings("en").links.saveSnapshot}"]`)).toBeNull();

    await disposeMountedComponent(component);
  });
});


describe("draw toolbar entry", () => {
  it("publishes a toggle intent and shows the active state for a box", async () => {
    const events = createCapturedCallbacks();
    const { target } = mountToolbar({ activeBoxId: "box-1", draw: { available: true, active: true } }, events.callbacks);
    await tick();
    const button = target.querySelector<HTMLButtonElement>('.fce-toolbar-button[aria-label="Exit draw"]');
    expect(button?.getAttribute("aria-pressed")).toBe("true");
    button?.click();
    expect(events.boxCommandEvents).toEqual([{ command: "draw" }]);
  });
  it("does not show a draw entry for other sources", async () => {
    const { target } = mountToolbar(); await tick();
    expect(target.querySelector('button[aria-label="Draw cards"]')).toBeNull();
  });
});

describe("draw action strip", () => {
  const draw = {
    available: true, active: true, mode: "cycle", count: 2, total: 10, round: 1,
    drawn: 2, canNext: true, paused: false, saveFailed: false, revision: 1,
  };

  it.each(["en", "zh"] as const)("uses bulk-style icon actions and routes their commands (%s)", async locale => {
    const strings = getUiStrings(locale);
    const captured = createCapturedCallbacks();
    const { target } = mountToolbar({ strings, activeBoxId: "box-1", draw }, captured.callbacks);
    await tick();
    const strip = target.querySelector(".fce-toolbar-draw-strip");
    expect(strip?.classList.contains("fce-toolbar-bulk-strip")).toBe(true);
    expect(target.querySelector(".fce-header")?.classList.contains("is-draw-mode")).toBe(true);
    const buttons = Array.from(strip!.querySelectorAll<HTMLButtonElement>("button"));
    expect(buttons.map(button => button.getAttribute("aria-label"))).toEqual([strings.box.drawNext, strings.box.drawExit]);
    expect(buttons.map(button => button.getAttribute("data-icon"))).toEqual(["skip-forward", "x"]);
    buttons.forEach(button => button.click());
    expect(captured.boxCommandEvents).toEqual([{ command: "draw-next" }, { command: "draw-exit" }]);
  });

  it.each(["en", "zh"] as const)("shows a compact status with the full description in its tooltip (%s)", async locale => {
    const strings = getUiStrings(locale);
    const { target } = mountToolbar({ strings, activeBoxId: "box-1", draw: { ...draw, round: 2, drawn: 10, paused: true } });
    await tick();
    const status = target.querySelector<HTMLElement>(".fce-toolbar-draw-strip .fce-draw-status")!;
    const visible = Array.from(status.querySelectorAll('[aria-hidden="true"]'));
    expect(visible.map(el => el.getAttribute("data-icon") ?? el.textContent)).toEqual([
      "repeat", strings.box.drawRoundShort(2), "10/10", strings.box.drawStatusShort.paused,
    ]);
    const details = [strings.box.drawCycle, strings.box.drawCountSummary(2), strings.box.drawProgress(2, 10, 10),
      strings.box.drawPaused, strings.box.drawLast].join(" · ");
    expect(status.getAttribute("data-tooltip")).toBe(details);
    expect(status.querySelector(".fce-sr-only")?.textContent).toBe(details);
  });

  it("omits the round on the first round and shows the pool size when drawing at random", async () => {
    const strings = getUiStrings("en");
    const { target } = mountToolbar({ activeBoxId: "box-1", draw: { ...draw, mode: "random" } });
    await tick();
    const status = target.querySelector(".fce-draw-status")!;
    expect(status.querySelector(".fce-draw-status-mode")?.getAttribute("data-icon")).toBe("shuffle");
    expect(status.querySelector(".fce-draw-status-round")).toBeNull();
    expect(status.querySelector(".fce-draw-status-progress")?.textContent).toBe(strings.box.drawPoolShort(10));
    expect(status.querySelector(".fce-draw-status-badge")).toBeNull();
  });

  it("keeps exit available while next is paused by search", async () => {
    const captured = createCapturedCallbacks();
    const { target } = mountToolbar({ activeBoxId: "box-1", draw: { ...draw, paused: true, canNext: false } }, captured.callbacks);
    await tick();
    const strip = target.querySelector(".fce-toolbar-draw-strip")!;
    const next = strip.querySelector<HTMLButtonElement>('button[aria-label="Draw next group"]')!;
    expect(next.disabled).toBe(true);
    next.click();
    expect(captured.boxCommandEvents).toEqual([]);
    strip.querySelector<HTMLButtonElement>('button[aria-label="Exit draw"]')?.click();
    expect(captured.boxCommandEvents).toEqual([{ command: "draw-exit" }]);
  });

  it("shows daily status and a retry icon without offering an extra daily group", async () => {
    const captured = createCapturedCallbacks();
    const { target } = mountToolbar({ activeBoxId: "box-1", draw: { ...draw, mode: "daily", date: "2026-11-14", canNext: false, saveFailed: true } }, captured.callbacks);
    await tick();
    const strip = target.querySelector(".fce-toolbar-draw-strip")!;
    expect(strip.querySelector('[aria-label="Draw next group"]')).toBeNull();
    const details = strip.querySelector(".fce-draw-status .fce-sr-only")?.textContent ?? "";
    expect(details).toContain("2026-11-14");
    expect(details).toContain(getUiStrings("en").box.drawTomorrow);
    expect(details).toContain(getUiStrings("en").box.drawSaveFailed);
    const badge = strip.querySelector(".fce-draw-status-badge");
    expect(badge?.textContent).toBe(getUiStrings("en").box.drawStatusShort.saveFailed);
    expect(badge?.classList.contains("is-error")).toBe(true);
    const retry = strip.querySelector<HTMLButtonElement>('[aria-label="Retry saving"]')!;
    expect(retry.getAttribute("data-icon")).toBe("refresh-cw");
    retry.click();
    expect(captured.boxCommandEvents).toEqual([{ command: "draw-retry" }]);
  });

  it("reflects draw activation in the phone More menu and keeps strip actions accessible", async () => {
    const captured = createCapturedCallbacks();
    const { target } = mountToolbar({ runtimeDevice: "phone", activeBoxId: "box-1", draw }, captured.callbacks);
    await tick();
    const more = target.querySelector<HTMLButtonElement>(".fce-toolbar-more")!;
    expect(more.classList.contains("is-selected")).toBe(true);
    more.click(); await tick();
    const entry = getObsidianMenuInstances().at(-1)?.items.find(item => item.title === "Exit draw");
    expect(entry?.checked).toBe(true);
    expect(target.querySelector('.fce-toolbar-draw-strip [aria-label="Draw next group"]')).not.toBeNull();
  });
});

describe("Toolbar.svelte task view", () => {
  const strings = getUiStrings("en");
  const taskStrings = strings.tasks.view;
  const sortGroup = strings.sortGroup;

  beforeEach(() => {
    mountedComponents = [];
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
  });

  afterEach(async () => {
    await Promise.all(mountedComponents.map((component) => unmount(component)));
    mountedComponents = [];
    document.body.innerHTML = "";
    resetObsidianMenuInstances();
  });

  afterEach(() => vi.unstubAllGlobals());

  function getModeSwitcher(): HTMLElement | null {
    return document.querySelector<HTMLElement>(".fce-view-mode-switcher");
  }

  function getModeOption(mode: "cards" | "tasks" | "query"): HTMLButtonElement | null {
    return document.querySelector<HTMLButtonElement>(`.fce-view-mode-option[data-mode="${mode}"]`);
  }

  function getBulkButton(): HTMLButtonElement | null {
    return document.querySelector<HTMLButtonElement>(`button[aria-label="${strings.toolbar.actions.bulkTitle}"]`);
  }

  function taskCallbacks(): { callbacks: ToolbarCallbacks; modes: string[]; sorts: unknown[]; groups: unknown[] } {
    const modes: string[] = [];
    const sorts: unknown[] = [];
    const groups: unknown[] = [];
    return {
      modes, sorts, groups,
      callbacks: {
        onViewModeChange: ({ mode }) => modes.push(mode),
        onTaskSortChange: (payload) => sorts.push(payload),
        onTaskGroupChange: (payload) => groups.push(payload),
      },
    };
  }

  it("omits the mode switcher when the task view is unavailable", async () => {
    mountToolbar({ viewMode: "tasks" });
    await tick();
    expect(getModeSwitcher()).toBeNull();
    expect(getBulkButton()).not.toBeNull();
  });

  it("shows all three views inline and only dispatches changes", async () => {
    const captured = taskCallbacks();
    mountToolbar({ taskViewAvailable: true, viewMode: "cards" }, captured.callbacks);
    await tick();
    const group = getModeSwitcher()!;
    expect(group.previousElementSibling?.hasAttribute("data-fce-nav-toggle")).toBe(true);
    expect(group.nextElementSibling?.classList.contains("fce-toolbar-scope")).toBe(true);
    expect(group.querySelectorAll("button")).toHaveLength(3);
    expect(getModeOption("cards")?.getAttribute("aria-pressed")).toBe("true");
    expect(getModeOption("tasks")?.getAttribute("aria-pressed")).toBe("false");
    getModeOption("cards")!.click();
    getModeOption("tasks")!.click();
    expect(captured.modes).toEqual(["tasks"]);
  });

  it("keeps the view switcher before the stream title when navigation is hidden", async () => {
    mountToolbar({ taskViewAvailable: true, viewMode: "query",
      stream: { title: "Inbox", closable: true, showNavToggle: false, switcherLabel: "Stream", closeLabel: "Close" } });
    await tick();
    const group = getModeSwitcher()!;
    expect(group.previousElementSibling).toBeNull();
    expect(group.nextElementSibling?.classList.contains("fce-stream-switcher")).toBe(true);
  });

  it("wraps focus with arrow keys without changing the view", async () => {
    const captured = taskCallbacks();
    mountToolbar({ taskViewAvailable: true, viewMode: "cards" }, captured.callbacks);
    await tick();
    getModeOption("cards")!.focus();
    getModeOption("cards")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(getModeOption("query"));
    expect(captured.modes).toEqual([]);
  });

  it.each(["phone", "tablet"] as const)("switches views in one tap on %s", async runtimeDevice => {
    const captured = taskCallbacks();
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    mountToolbar({ runtimeDevice, viewMode: "tasks", taskViewAvailable: true }, captured.callbacks);
    await tick();
    expect(getModeOption("tasks")?.getAttribute("aria-pressed")).toBe("true");
    expect(getModeOption("cards")?.getAttribute("aria-label")).toBe(taskStrings.cards);
    getModeOption("query")!.click();
    expect(captured.modes).toEqual(["query"]);
  });

  it("opens query conditions from a complex filter summary", async () => {
    const captured = taskCallbacks();
    mountToolbar({ taskViewAvailable: true, queryConditionCount: 3 }, captured.callbacks);
    await tick();
    const summary = document.querySelector<HTMLButtonElement>(".fce-query-summary")!;
    expect(summary.textContent?.trim()).toBe("Query conditions · 3");
    summary.click();
    expect(captured.modes).toEqual(["query"]);
  });

  it("retains stream identity, navigation, view selector and close button while editing conditions", async () => {
    mountToolbar({ viewMode: "query", taskViewAvailable: true, queryConditionCount: 3, searchStatus: "building",
      bulkMode: true, searchFocusToken: 1, filtersPaused: true,
      stream: { title: "Inbox", linkedLabel: "Linked", closable: true, showNavToggle: true, switcherLabel: "Stream", closeLabel: "Close" } });
    await tick();
    expect(getModeSwitcher()?.dataset.mode).toBe("query");
    expect(document.querySelector('[aria-label="Linked"]')).not.toBeNull();
    expect(document.querySelector("[data-fce-nav-toggle]")).not.toBeNull();
    expect(document.querySelectorAll(".fce-toolbar-actions button")).toHaveLength(1);
    expect(document.querySelector(".fce-stream-close")).not.toBeNull();
    expect(document.querySelector(".fce-search-input, .fce-toolbar-content-row, .fce-toolbar-bulk-strip")).toBeNull();
  });

  it("shows only task actions and relabels search in task mode", async () => {
    const captured = taskCallbacks();
    mountToolbar({ taskViewAvailable: true, viewMode: "tasks", searchStatus: "building" }, captured.callbacks);
    await tick();
    expect(getModeSwitcher()?.dataset.mode).toBe("tasks");
    expect(getModeOption("cards")).not.toBeNull();
    expect(getBulkButton()).toBeNull();
    expect(Array.from(document.querySelectorAll(".fce-toolbar-actions > button"), button => button.getAttribute("aria-label"))).toEqual([
      strings.tasks.tools.status, strings.tasks.tools.date, strings.tasks.tools.copy, sortGroup.title, strings.toolbar.actions.toggleSearch,
    ]);
    document.querySelector<HTMLButtonElement>(`button[aria-label="${strings.toolbar.actions.toggleSearch}"]`)?.click();
    await tick();
    expect(document.querySelector<HTMLInputElement>(".fce-search-input")?.placeholder).toBe(taskStrings.searchPlaceholder);
    expect(document.querySelector(".fce-search-status")).toBeNull();
    expect(captured.modes).toEqual([]);
  });

  it("offers task sort fields and task group dimensions in task mode", async () => {
    const captured = taskCallbacks();
    const sortCaptured = createCapturedCallbacks();
    mountToolbar({
      taskViewAvailable: true,
      viewMode: "tasks",
      taskSort: { field: "due", direction: "asc" },
      taskGroup: { dimension: "none" },
    }, { ...sortCaptured.callbacks, ...captured.callbacks });
    let menu = await openSortMenu();
    const titles = menu.items.map(itemTitle);
    for (const field of ["due", "created", "done", "file", "text"] as const) {
      expect(titles).toContain(taskStrings.sortFields[field]);
    }
    expect(titles).toContain(sortGroup.taskGroup.dimensions.status);
    expect(titles).not.toContain(sortGroup.groupOrderHeading);
    expect(findMenuItem(menu, taskStrings.sortFields.due)?.checked).toBe(true);
    expect(findMenuItem(menu, sortGroup.dimensionNone)?.checked).toBe(true);
    expectMenuItemDisabled(menu, sortGroup.collapseAll);

    clickMenuItem(menu, taskStrings.sortFields.created);
    menu = await openSortMenu();
    clickMenuItem(menu, sortGroup.directionDesc);
    menu = await openSortMenu();
    // Sort and group both have a "file" option; the group one comes last.
    menu.items.filter((item) => itemTitle(item) === sortGroup.taskGroup.dimensions.file).at(-1)?.onClick?.(new MouseEvent("click"));
    menu = await openSortMenu();
    // The mock Menu has no submenus, so granularities fall back to flat items.
    clickMenuItem(menu, `${sortGroup.taskGroup.dimensions.done} · ${sortGroup.timeGranularities.month}`);

    expect(captured.sorts).toEqual([{ field: "created", direction: "asc" }, { field: "due", direction: "desc" }]);
    expect(captured.groups).toEqual([{ dimension: "file" }, { dimension: "done", timeGranularity: "month" }]);
    expect(sortCaptured.sortEvents).toEqual([]);
    expect(sortCaptured.groupChangeEvents).toEqual([]);
  });

  it("marks the sort trigger when tasks are grouped", async () => {
    mountToolbar({ taskViewAvailable: true, viewMode: "tasks", taskGroup: { dimension: "status" }, groupSegmentCount: 2 });
    await tick();
    expect(getSortButton()?.classList.contains("is-selected")).toBe(true);
  });

  it("keeps the mode switcher on the toolbar and omits mode switching and bulk from the phone More menu in task mode", async () => {
    const captured = taskCallbacks();
    const actions = createCapturedCallbacks();
    mountToolbar({ runtimeDevice: "phone", taskViewAvailable: true, viewMode: "tasks" }, { ...captured.callbacks, ...actions.callbacks });
    await tick();
    expect(getModeSwitcher()).not.toBeNull();
    document.querySelector<HTMLButtonElement>(".fce-toolbar-more")?.click();
    await tick();
    const menu = getObsidianMenuInstances().at(-1)!;
    expect(findMenuItem(menu, taskStrings.toggle)).toBeUndefined();
    expect(findMenuItem(menu, strings.toolbar.actions.bulkTitle)).toBeUndefined();
    expect(menu.items.map(itemTitle)).toEqual([strings.tasks.tools.copy, sortGroup.title]);
    expect(document.querySelector(`button[aria-label="${strings.toolbar.actions.newNoteTitle}"]`)).toBeNull();
    clickMenuItem(menu, strings.tasks.tools.copy);
    expect(actions.toolbarActionEvents.at(-1)).toEqual({ action: "task-copy", anchor: document.querySelector(".fce-toolbar-more") });

    expect(captured.modes).toEqual([]);
  });

  it("keeps the mode switcher and omits bulk for task-mode boxes", async () => {
    mountToolbar({ taskViewAvailable: true, viewMode: "tasks", activeBoxId: "box-1", activeBoxName: "Reading",
      availableGroupDimensions: AVAILABLE_BOX_DIMENSIONS });
    await tick();
    expect(getModeSwitcher()?.dataset.mode).toBe("tasks");
    expect(getBulkButton()).toBeNull();
    expect(document.querySelector(`button[aria-label="${strings.box.configureTitle}"]`)).toBeNull();
  });

  it.each(["desktop", "phone"])("omits source management in task-mode links on %s", async (runtimeDevice) => {
    mountToolbar({ runtimeDevice, taskViewAvailable: true, viewMode: "tasks", linksDirection: "outgoing", supportsLinksSnapshot: true });
    await tick();
    expect(document.querySelector(`button[aria-label="${strings.links.pinToNote}"]`)).toBeNull();
    expect(document.querySelector(`button[aria-label="${strings.links.saveSnapshot}"]`)).toBeNull();
    if (runtimeDevice === "phone") {
      document.querySelector<HTMLButtonElement>(".fce-toolbar-more")!.click(); await tick();
      expect(getObsidianMenuInstances().at(-1)!.items.map(itemTitle)).toEqual([strings.tasks.tools.copy, sortGroup.title]);
    }
  });

  it("reopens and independently clears active task filters", async () => {
    const captured = createCapturedCallbacks();
    const fullDate = "Completed date: 2026-11-09 – 2026-11-15";
    mountToolbar({ taskViewAvailable: true, viewMode: "tasks", taskFilters: { status: "incomplete", date: { field: "done", preset: "custom", start: "2026-11-09", end: "2026-11-15", weekEnd: 4 } }, taskDateLabel: "Completed date: 11/09 – 11/15", taskDateTooltip: fullDate }, captured.callbacks);
    await tick();
    const labels = document.querySelectorAll<HTMLButtonElement>(".fce-task-filter-label");
    labels[0]!.click(); labels[1]!.click();
    expect(captured.toolbarActionEvents.map(event => event.action)).toEqual(["task-status", "task-date-filter"]);
    const remove = document.querySelectorAll<HTMLButtonElement>(".fce-task-filter-chips .fce-filter-chip-remove");
    remove[0]!.click(); remove[1]!.click();
    expect(captured.toolbarActionEvents.slice(2)).toEqual([{ action: "task-clear-status" }, { action: "task-clear-date" }]);
    expect(labels[1]!.closest(".fce-filter-chip")?.getAttribute("title")).toBe(fullDate);
  });
});
