import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  mockState,
  resetFolderCardViewHarness,
  createViewWithFile,
  getDangerMenuTitles,
  registerFolderCardView,
} from "../__mocks__/folder-card-view-harness";
import type { Menu } from "obsidian";
import { DEFAULT_SETTINGS } from "../settings";
import { DEFAULT_GROUP_SPEC } from "../card-grouping-settings";
import type { NavigationSortTarget } from "../navigation-sorting";
import { getUiStrings } from "../i18n";
import { defaultNavSectionOrder } from "../navigation-section-order";
import { createBoxScope } from "./scope";
import { TestCardStreamRuntime as FolderCardView } from "../__mocks__/card-stream-runtime-harness";
import { buildNavContextMenu, resolveNavMenuDangerLabel, type NavMenuActions, type NavMenuDeps } from "./nav-context-menu";
import type { CardBoxDefinition, FavoriteEntry, NavContextMenuPayload, NavSectionId } from "./types";

registerFolderCardView(FolderCardView);

// ---------------------------------------------------------------------------
// Mock menu
// ---------------------------------------------------------------------------

class MockMenuItem {
  title = "";
  icon = "";
  checked: boolean | null = null;
  disabled = false;
  clickHandler: (() => void) | null = null;
  submenu: MockMenu | null = null;
  kind: "item" | "separator" = "item";

  constructor(private readonly submenuSupported: boolean) {}

  setTitle(title: string): this {
    this.title = title;
    return this;
  }

  setIcon(icon: string): this {
    this.icon = icon;
    return this;
  }

  setChecked(checked: boolean): this {
    this.checked = checked;
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.disabled = disabled;
    return this;
  }

  onClick(handler: () => void): this {
    this.clickHandler = handler;
    return this;
  }

  setSubmenu(): MockMenu | undefined {
    if (!this.submenuSupported) {
      return undefined;
    }
    this.submenu = new MockMenu(this.submenuSupported);
    return this.submenu;
  }
}

class MockMenu {
  useNativeMenu = true;
  items: MockMenuItem[] = [];

  constructor(private readonly submenuSupported = true) {}

  setUseNativeMenu(useNativeMenu: boolean): this {
    this.useNativeMenu = useNativeMenu;
    return this;
  }

  addItem(configure: (item: MockMenuItem) => void): this {
    const item = new MockMenuItem(this.submenuSupported);
    configure(item);
    this.items.push(item);
    return this;
  }

  addSeparator(): this {
    const separator = new MockMenuItem(this.submenuSupported);
    separator.kind = "separator";
    this.items.push(separator);
    return this;
  }
}

type Signature = Array<{ title: string; icon: string } | "sep">;

function getSignature(menu: MockMenu): Signature {
  return menu.items.map((item) =>
    item.kind === "separator" ? "sep" : { title: item.title, icon: item.icon },
  );
}

function getTitles(menu: MockMenu): string[] {
  return menu.items
    .filter((item) => item.kind === "item")
    .map((item) => item.title);
}

function findItem(menu: MockMenu, title: string): MockMenuItem | undefined {
  return menu.items.find((item) => item.kind === "item" && item.title === title);
}

function asMenu(menu: MockMenu): Menu {
  return menu as unknown as Menu;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeBox(id: string, name: string): CardBoxDefinition {
  return {
    id,
    name,
    rules: [],
    manualPaths: [],
    excludedPaths: [],
    pinnedPaths: [],
    sort: { field: "mtime", direction: "desc" },
    group: { ...DEFAULT_GROUP_SPEC },
  };
}

function createActions(): NavMenuActions {
  return {
    revealActiveFileFolder: vi.fn(() => null),
    setTagSourceIgnored: vi.fn(), hideFolder: vi.fn(), hideTag: vi.fn(), hideSection: vi.fn(),
    createNote: vi.fn(),
    createFolder: vi.fn(),
    createCanvas: vi.fn(),
    createBase: vi.fn(),
    createExcalidraw: vi.fn(),
    duplicateFolder: vi.fn(),
    sortFolderNameOrder: vi.fn(),
    sortNavigationItems: vi.fn(),
    moveFolder: vi.fn(),
    renameTag: vi.fn(),
    deleteTag: vi.fn(),
    renameFolder: vi.fn(),
    deleteFolder: vi.fn(),
    findInFolder: vi.fn(),
    copyPath: vi.fn(),
    revealInSystemExplorer: vi.fn(),
    toggleIncludeSubfolders: vi.fn(),
    toggleSection: vi.fn(),
    moveSection: vi.fn(),
    addTagToFilter: vi.fn(),
    removeTagFromFilter: vi.fn(),
    filterByOnlyTag: vi.fn(),
    clearTagFilter: vi.fn(),
    createNoteWithTag: vi.fn(),
    copyTag: vi.fn(),
    boxCommand: vi.fn(),
    appendAddScopeSubmenu: vi.fn(),
    restoreBoxExcluded: vi.fn(),
    toggleFavorite: vi.fn(),
    moveFavorite: vi.fn(),
    clearFavorites: vi.fn(),
    cardMenu: vi.fn(),
    chooseVisibleProperties: vi.fn(),
    clearPropertyFilters: vi.fn(),
    hideProperty: vi.fn(),
    togglePropertyValue: vi.fn(),
    filterByOnlyPropertyValue: vi.fn(),
  };
}

function createDeps(
  overrides: Partial<NavMenuDeps> & { boxMode?: boolean } = {},
): NavMenuDeps {
  const { boxMode = false, ...rest } = overrides;
  return {
    strings: getUiStrings("en"),
    // C6 capability booleans: `boxMode` is the test's Box-scenario shorthand
    // for the four disabled capabilities a box source carries.
    browseTagFilter: !boxMode,
    browsePropertyFilter: !boxMode,
    supportsIncludeSubfolders: !boxMode,
    supportsBoxRuleSeeding: !boxMode,
    includeSubfolders: true,
    activeFilterTags: [],
    propertyFilterCount: 0,
    isPropertyValueActive: () => false,
    canResolveSystemPath: true,
    hasActiveFile: true,
    favorites: [],
    boxes: [makeBox("box-1", "Alpha"), makeBox("box-2", "Beta")],
    activeBoxId: null,
    boxExcludedCount: () => 0,
    sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
    sectionOrder: defaultNavSectionOrder(),
    folderSortMode: () => "asc",
    navigationSortMode: () => "asc",
    hasExpandedFolders: false,
    hasExpandedTags: false,
    hasExpandedProperties: false,
    tagExpansion: () => ({ hasChildren: false, expanded: false }),
    expansionActions: {
      toggleAllFolders: vi.fn(), toggleAllTags: vi.fn(), toggleAllProperties: vi.fn(), toggleTag: vi.fn(),
    },
    actions: createActions(),
    ...rest,
  };
}

function createPayload(
  overrides: Partial<NavContextMenuPayload> & Pick<NavContextMenuPayload, "section" | "scope">,
): NavContextMenuPayload {
  return {
    originId: `section:${overrides.section}`,
    trigger: { kind: "pointer", mouseEvent: { clientX: 1, clientY: 2 } as MouseEvent },
    ...overrides,
  };
}

describe("tag and property sort menus", () => {
  it.each(["en", "zh"] as const)("checks and routes all modes for the exact lane (%s)", (language) => {
    const cases: [NavContextMenuPayload, NavigationSortTarget][] = [
      [createPayload({ section: "tags", scope: "header" }), { kind: "tags", parent: "" }],
      [createPayload({ section: "tags", scope: "item", itemId: "work" }), { kind: "tags", parent: "work" }],
      [createPayload({ section: "properties", scope: "header" }), { kind: "property-keys" }],
      [createPayload({ section: "properties", scope: "item", itemId: "status" }), { kind: "property-values", key: "status" }],
    ];
    for (const [payload, target] of cases) {
      const deps = createDeps({ strings: getUiStrings(language), navigationSortMode: () => "desc",
        tagExpansion: () => ({ hasChildren: true, expanded: false }) });
      const { menu } = build(payload, deps);
      const strings = deps.strings.view.navMenu;
      for (const [title, mode] of [[strings.sortNameAsc, "asc"], [strings.sortNameDesc, "desc"], [strings.sortManual, "manual"]] as const) {
        expect(findItem(menu, title)?.checked).toBe(mode === "desc");
        findItem(menu, title)?.clickHandler?.();
        expect(deps.actions.sortNavigationItems).toHaveBeenLastCalledWith(target, mode);
      }
    }
  });
});

function build(
  payload: NavContextMenuPayload,
  deps: NavMenuDeps,
  submenuSupported = true,
): { menu: MockMenu; result: boolean } {
  const menu = new MockMenu(submenuSupported);
  const result = buildNavContextMenu(asMenu(menu), payload, deps);
  return { menu, result };
}

// ---------------------------------------------------------------------------
// Menus A–C: folders
// ---------------------------------------------------------------------------

describe("folders header menu", () => {
  it("renders the create-at-root block, expansion, subfolders, and section toggle", () => {
    const deps = createDeps();
    const { menu, result } = build(createPayload({ section: "folders", scope: "header" }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Reveal active note's folder", icon: "locate-fixed" },
      "sep",
      { title: "New note in vault root", icon: "square-pen" },
      { title: "New folder in vault root", icon: "folder-plus" },
      { title: "New canvas in vault root", icon: "layout-dashboard" },
      { title: "New Excalidraw file in vault root", icon: "pen-tool" },
      { title: "New base in vault root", icon: "layout-list" },
      "sep",
      { title: "Sort child folders by name (A → Z)", icon: "sort-asc" },
      { title: "Sort child folders by name (Z → A)", icon: "sort-desc" },
      { title: "Manual sorting", icon: "list-ordered" },
      "sep",
      { title: "Expand all folders", icon: "chevrons-up-down" },
      { title: "Including subfolders", icon: "folder-tree" },
      "sep",
      { title: "Hide this section", icon: "eye-off" },
      { title: "Collapse section", icon: "chevron-down" },
      { title: "Move section up", icon: "arrow-up" },
      { title: "Move section down", icon: "arrow-down" },
    ]);
  });

  it("flips the expand-all title and the section toggle from current state", () => {
    const deps = createDeps({
      sectionCollapsed: { favorites: false, folders: true, tags: false, properties: false, boxes: false, templates: false, links: false },
      hasExpandedFolders: true,
    });
    const payload = createPayload({
      section: "folders",
      scope: "header",
      originId: "section:folders",
    });
    const { menu } = build(payload, deps);

    expect(getTitles(menu)).toContain("Collapse all folders");
    expect(getTitles(menu)).toContain("Expand section");
  });

  it("checks include-subfolders and disables it in box mode", () => {
    const deps = createDeps({ includeSubfolders: false, boxMode: true });
    const { menu } = build(createPayload({ section: "folders", scope: "header" }), deps);

    const item = findItem(menu, "Including subfolders");
    expect(item?.checked).toBe(false);
    expect(item?.disabled).toBe(true);
  });

  it.each(["en", "zh"] as const)("offers the localized active-note folder action and disables it without a file (%s)", (language) => {
    const deps = createDeps({ strings: getUiStrings(language), hasActiveFile: false });
    const payload = createPayload({ section: "folders", scope: "header" });
    const disabled = build(payload, deps).menu;
    const title = deps.strings.view.navMenu.revealActiveFileFolder;
    expect(findItem(disabled, title)?.disabled).toBe(true);
    deps.hasActiveFile = true;
    const enabled = build(payload, deps).menu;
    expect(findItem(enabled, title)?.disabled).toBe(false);
    findItem(enabled, title)?.clickHandler?.();
    expect(deps.actions.revealActiveFileFolder).toHaveBeenCalledOnce();
  });

  it("reflects enabled include-subfolders state and toggles it directly", () => {
    const deps = createDeps({ includeSubfolders: true, boxMode: false });
    const { menu } = build(createPayload({ section: "folders", scope: "header" }), deps);

    const item = findItem(menu, "Including subfolders");
    expect(item?.checked).toBe(true);
    expect(item?.disabled).toBe(false);
    item?.clickHandler?.();
    expect(deps.actions.toggleIncludeSubfolders).toHaveBeenCalledOnce();
  });

  it("routes the create actions to the root path", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "folders", scope: "header" }), deps);

    findItem(menu, "New base in vault root")?.clickHandler?.();
    expect(deps.actions.createBase).toHaveBeenCalledWith("/");
  });
});

describe("root folder row menu", () => {
  it("offers the five create items, name sorting, search, and reveal", () => {
    const deps = createDeps({ tagExpansion: () => ({ hasChildren: true, expanded: true }) });
    const { menu, result } = build(
      createPayload({ section: "folders", scope: "item", itemId: "/" }),
      deps,
    );

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "New note", icon: "square-pen" },
      { title: "New folder", icon: "folder-plus" },
      { title: "New canvas", icon: "layout-dashboard" },
      { title: "New Excalidraw file", icon: "pen-tool" },
      { title: "New base", icon: "layout-list" },
      "sep",
      { title: "Sort child folders by name (A → Z)", icon: "sort-asc" },
      { title: "Sort child folders by name (Z → A)", icon: "sort-desc" },
      { title: "Manual sorting", icon: "list-ordered" },
      "sep",
      { title: "Search in folder", icon: "search" },
      { title: "Show in system explorer", icon: "folder-symlink" },
    ]);
  });

  it("reveals the vault root by its empty path", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "folders", scope: "item", itemId: "/" }), deps);

    findItem(menu, "Show in system explorer")?.clickHandler?.();
    expect(deps.actions.revealInSystemExplorer).toHaveBeenCalledWith("");
  });

  it("omits reveal when the system path cannot be resolved", () => {
    const deps = createDeps({ canResolveSystemPath: false });
    const { menu } = build(createPayload({ section: "folders", scope: "item", itemId: "/" }), deps);

    expect(getTitles(menu)).not.toContain("Show in system explorer");
  });
});

describe("folder row menu", () => {
  it("renders the full folder menu in order", () => {
    const deps = createDeps();
    const { menu, result } = build(
      createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
      deps,
    );

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "New note", icon: "square-pen" },
      { title: "New folder", icon: "folder-plus" },
      { title: "New canvas", icon: "layout-dashboard" },
      { title: "New Excalidraw file", icon: "pen-tool" },
      { title: "New base", icon: "layout-list" },
      "sep",
      { title: "Sort child folders by name (A → Z)", icon: "sort-asc" },
      { title: "Sort child folders by name (Z → A)", icon: "sort-desc" },
      { title: "Manual sorting", icon: "list-ordered" },
      "sep",
      { title: "Make a copy", icon: "copy" },
      { title: "Move folder", icon: "folder-input" },
      { title: "Search in folder", icon: "search" },
      { title: "Add to favorites", icon: "star" },
      { title: "Hide this folder", icon: "eye-off" },
      { title: "Ignore tags from this folder", icon: "tags" },
      "sep",
      { title: "Copy path", icon: "clipboard-copy" },
      { title: "Show in system explorer", icon: "folder-symlink" },
      "sep",
      { title: "Rename...", icon: "pencil" },
      { title: "Delete folder", icon: "trash" },
    ]);
  });

  it("flips the favorite item once the folder is favorited", () => {
    const favorites: FavoriteEntry[] = [{ kind: "folder", ref: "Projects" }];
    const deps = createDeps({ favorites });
    const { menu } = build(
      createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
      deps,
    );

    const item = findItem(menu, "Remove from favorites");
    expect(item?.icon).toBe("star-off");
    item?.clickHandler?.();
    expect(deps.actions.toggleFavorite).toHaveBeenCalledWith("folder", "Projects");
  });

  it("builds the copy-path submenu with both branches", () => {
    const deps = createDeps();
    const { menu } = build(
      createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
      deps,
    );

    const submenu = findItem(menu, "Copy path")?.submenu;
    expect(submenu).not.toBeUndefined();
    expect(getTitles(submenu as MockMenu)).toEqual(["Vault path", "System path"]);
    expect(findItem(submenu as MockMenu, "Vault path")?.icon).toBe("vault");
    expect(findItem(submenu as MockMenu, "System path")?.icon).toBe("hard-drive");

    findItem(submenu as MockMenu, "System path")?.clickHandler?.();
    expect(deps.actions.copyPath).toHaveBeenCalledWith("Projects", "system");
  });

  it("drops the system-path submenu entry when the system path is unavailable", () => {
    const deps = createDeps({ canResolveSystemPath: false });
    const { menu } = build(
      createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
      deps,
    );

    const submenu = findItem(menu, "Copy path")?.submenu;
    expect(getTitles(submenu as MockMenu)).toEqual(["Vault path"]);
    expect(getTitles(menu)).not.toContain("Show in system explorer");
  });

  it("falls back to a direct vault-path copy when submenus are unavailable", () => {
    const deps = createDeps();
    const { menu } = build(
      createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
      deps,
      false,
    );

    const item = findItem(menu, "Copy path");
    expect(item?.submenu).toBeNull();
    item?.clickHandler?.();
    expect(deps.actions.copyPath).toHaveBeenCalledWith("Projects", "vault");
  });
});

// ---------------------------------------------------------------------------
// Menus D–E: tags
// ---------------------------------------------------------------------------

describe("tags header menu", () => {
  it("renders clear-filter, expansion, and the section toggle", () => {
    const deps = createDeps({ activeFilterTags: ["work"] });
    const { menu, result } = build(createPayload({ section: "tags", scope: "header" }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Clear tag filter", icon: "filter-x" },
      "sep",
      { title: "Name (A to Z)", icon: "sort-asc" },
      { title: "Name (Z to A)", icon: "sort-desc" },
      { title: "Manual sorting", icon: "list-ordered" },
      "sep",

      { title: "Expand all tags", icon: "chevrons-up-down" },
      "sep",
      { title: "Hide this section", icon: "eye-off" },
      { title: "Collapse section", icon: "chevron-down" },
      { title: "Move section up", icon: "arrow-up" },
      { title: "Move section down", icon: "arrow-down" },
    ]);
    expect(findItem(menu, "Clear tag filter")?.disabled).toBe(false);
  });

  it("disables clear-filter when no tag is active", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "tags", scope: "header" }), deps);

    expect(findItem(menu, "Clear tag filter")?.disabled).toBe(true);
  });

  it("reduces to the section toggle and move items in box mode", () => {
    const deps = createDeps({ boxMode: true, activeFilterTags: ["work"] });
    const { menu, result } = build(createPayload({ section: "tags", scope: "header" }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Hide this section", icon: "eye-off" },
      { title: "Collapse section", icon: "chevron-down" },
      { title: "Move section up", icon: "arrow-up" },
      { title: "Move section down", icon: "arrow-down" },
    ]);
  });
});

describe("tag row menu", () => {
  it("renders the add-to-filter variant for an inactive tag", () => {
    const deps = createDeps();
    const { menu, result } = build(
      createPayload({ section: "tags", scope: "item", itemId: "work" }),
      deps,
    );

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Add to filter", icon: "tag" },
      { title: "Filter by this tag only", icon: "filter" },
      "sep",
      { title: "New note with this tag", icon: "square-pen" },
      { title: "Copy tag", icon: "clipboard-copy" },
      { title: "Add to favorites", icon: "star" },
      { title: "Hide this tag", icon: "eye-off" },
      "sep",
      { title: "Rename tag…", icon: "pencil" },
      { title: "Delete tag…", icon: "trash" },
    ]);
    expect(findItem(menu, "Add to filter")?.checked).toBe(false);
  });

  it("flips to remove-from-filter and disables only-this-tag for the single active tag", () => {
    const deps = createDeps({ activeFilterTags: ["work"] });
    const { menu } = build(createPayload({ section: "tags", scope: "item", itemId: "work" }), deps);

    const toggle = findItem(menu, "Remove from filter");
    expect(toggle?.checked).toBe(true);
    toggle?.clickHandler?.();
    expect(deps.actions.removeTagFromFilter).toHaveBeenCalledWith("work");
    expect(findItem(menu, "Filter by this tag only")?.disabled).toBe(true);
  });

  it("keeps only-this-tag available to clear properties from combined filters", () => {
    const deps = createDeps({ activeFilterTags: ["work"], propertyFilterCount: 1 });
    const { menu } = build(createPayload({ section: "tags", scope: "item", itemId: "work" }), deps);
    expect(findItem(menu, "Filter by this tag only")?.disabled).toBe(false);
    findItem(menu, "Filter by this tag only")?.clickHandler?.();
    expect(deps.actions.filterByOnlyTag).toHaveBeenCalledWith("work");
  });

  it("adds the subtag expansion item only for a parent tag", () => {
    const deps = createDeps({ tagExpansion: () => ({ hasChildren: true, expanded: true }) });
    const payload = createPayload({
      section: "tags",
      scope: "item",
      itemId: "work",
      originId: "tag:work",
    });
    const { menu } = build(payload, deps);

    expect(getSignature(menu)).toEqual([
      { title: "Add to filter", icon: "tag" },
      { title: "Filter by this tag only", icon: "filter" },
      "sep",
      { title: "Name (A to Z)", icon: "sort-asc" },
      { title: "Name (Z to A)", icon: "sort-desc" },
      { title: "Manual sorting", icon: "list-ordered" },
      "sep",
      { title: "Collapse subtags", icon: "chevron-down" },
      "sep",
      { title: "New note with this tag", icon: "square-pen" },
      { title: "Copy tag", icon: "clipboard-copy" },
      { title: "Add to favorites", icon: "star" },
      { title: "Hide this tag", icon: "eye-off" },
      "sep",
      { title: "Rename tag…", icon: "pencil" },
      { title: "Delete tag…", icon: "trash" },
    ]);
  });

  it("routes rename and delete tag items to the tag management actions", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "tags", scope: "item", itemId: "work" }), deps);

    findItem(menu, "Rename tag…")?.clickHandler?.();
    expect(deps.actions.renameTag).toHaveBeenCalledWith("work");
    findItem(menu, "Delete tag…")?.clickHandler?.();
    expect(deps.actions.deleteTag).toHaveBeenCalledWith("work");
  });

  it("returns false in box mode", () => {
    const deps = createDeps({ boxMode: true });
    const { menu, result } = build(
      createPayload({ section: "tags", scope: "item", itemId: "work" }),
      deps,
    );

    expect(result).toBe(false);
    expect(menu.items).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Menus F–G: boxes
// ---------------------------------------------------------------------------

describe("boxes header menu", () => {
  it("renders create, save-scope, the scope submenu hook, and the section toggle", () => {
    const deps = createDeps({ tagExpansion: () => ({ hasChildren: true, expanded: true }) });
    const { menu, result } = build(createPayload({ section: "boxes", scope: "header" }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "New card box…", icon: "box" },
      { title: "Save current view as a card box…", icon: "package-plus" },
      "sep",
      { title: "Hide this section", icon: "eye-off" },
      { title: "Collapse section", icon: "chevron-down" },
      { title: "Move section up", icon: "arrow-up" },
      { title: "Move section down", icon: "arrow-down" },
    ]);
    expect(deps.actions.appendAddScopeSubmenu).toHaveBeenCalledTimes(1);
  });

  it("hides the scope items in box mode", () => {
    const deps = createDeps({ boxMode: true, activeBoxId: "box-1" });
    const { menu } = build(createPayload({ section: "boxes", scope: "header" }), deps);

    expect(getSignature(menu)).toEqual([
      { title: "New card box…", icon: "box" },
      "sep",
      { title: "Hide this section", icon: "eye-off" },
      { title: "Collapse section", icon: "chevron-down" },
      { title: "Move section up", icon: "arrow-up" },
      { title: "Move section down", icon: "arrow-down" },
    ]);
    expect(deps.actions.appendAddScopeSubmenu).not.toHaveBeenCalled();
  });
});

describe("box row menu", () => {
  it("renders the open variant for an inactive box", () => {
    const deps = createDeps();
    const { menu, result } = build(
      createPayload({ section: "boxes", scope: "item", itemId: "box-1" }),
      deps,
    );

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Open card box", icon: "box" },
      { title: "Draw cards", icon: "dices" },
      { title: "Edit query", icon: "list-filter" },
      { title: "Configure card box…", icon: "settings-2" },
      { title: "Add current view as a rule", icon: "list-plus" },
      { title: "Add to favorites", icon: "star" },
      "sep",
      { title: "Make a copy", icon: "copy" },
      "sep",
      { title: "Rename…", icon: "pencil" },
      { title: "Delete", icon: "trash-2" },
    ]);
  });

  it("flips to exit for the active box and hides the scope item in box mode", () => {
    const deps = createDeps({ boxMode: true, activeBoxId: "box-1" });
    const { menu } = build(
      createPayload({ section: "boxes", scope: "item", itemId: "box-1" }),
      deps,
    );

    findItem(menu, "Edit query")?.clickHandler?.();
    expect(deps.actions.boxCommand).toHaveBeenCalledWith("edit-query", "box-1");
    const exit = findItem(menu, "Exit card box");
    expect(exit?.icon).toBe("log-out");
    exit?.clickHandler?.();
    expect(deps.actions.boxCommand).toHaveBeenCalledWith("exit", "box-1");
    expect(getTitles(menu)).not.toContain("Add current view as a rule");
  });

  it("offers restore only when the box has excluded cards", () => {
    const deps = createDeps({ boxExcludedCount: () => 3 });
    const { menu } = build(
      createPayload({ section: "boxes", scope: "item", itemId: "box-1" }),
      deps,
    );

    const restore = findItem(menu, "Restore 3 removed notes");
    expect(restore?.icon).toBe("undo-2");
    restore?.clickHandler?.();
    expect(deps.actions.restoreBoxExcluded).toHaveBeenCalledWith("box-1");
  });

  it("returns false for an unknown box id", () => {
    const deps = createDeps();
    const { menu, result } = build(
      createPayload({ section: "boxes", scope: "item", itemId: "missing" }),
      deps,
    );

    expect(result).toBe(false);
    expect(menu.items).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Menus H–I: favorites
// ---------------------------------------------------------------------------

describe("favorites header menu", () => {
  it("renders clear-favorites and the section toggle", () => {
    const deps = createDeps({ favorites: [{ kind: "tag", ref: "work" }] });
    const { menu, result } = build(createPayload({ section: "favorites", scope: "header" }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Clear favorites", icon: "star-off" },
      "sep",
      { title: "Hide this section", icon: "eye-off" },
      { title: "Collapse section", icon: "chevron-down" },
      { title: "Move section up", icon: "arrow-up" },
      { title: "Move section down", icon: "arrow-down" },
    ]);
    expect(findItem(menu, "Clear favorites")?.disabled).toBe(false);
  });

  it("disables clear-favorites when the list is empty", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "favorites", scope: "header" }), deps);

    expect(findItem(menu, "Clear favorites")?.disabled).toBe(true);
  });
});

describe("favorites row menu", () => {
  const favorites: FavoriteEntry[] = [
    { kind: "folder", ref: "Projects" },
    { kind: "folder", ref: "Notes" },
    { kind: "file", ref: "Notes/A.md" },
    { kind: "tag", ref: "work" },
    { kind: "box", ref: "box-1" },
  ];

  it("prefixes the folder menu with unfavorite plus reordering", () => {
    const deps = createDeps({ favorites });
    const { menu, result } = build(
      createPayload({
        section: "favorites",
        scope: "item",
        favorite: { kind: "folder", ref: "Projects" },
      }),
      deps,
    );

    expect(result).toBe(true);
    expect(getSignature(menu).slice(0, 4)).toEqual([
      { title: "Remove from favorites", icon: "star-off" },
      { title: "Move up", icon: "arrow-up" },
      { title: "Move down", icon: "arrow-down" },
      "sep",
    ]);
    expect(getTitles(menu)).toContain("Delete folder");
    expect(findItem(menu, "Move up")?.disabled).toBe(true);
    expect(findItem(menu, "Move down")?.disabled).toBe(false);
  });

  it("disables move-down only for the last entry of the whole list", () => {
    const deps = createDeps({ favorites });
    // Last of its kind, but kinds no longer bound the move.
    const { menu: lastFolder } = build(
      createPayload({
        section: "favorites",
        scope: "item",
        favorite: { kind: "folder", ref: "Notes" },
      }),
      deps,
    );
    const { menu: lastEntry } = build(
      createPayload({
        section: "favorites",
        scope: "item",
        favorite: { kind: "box", ref: "box-1" },
      }),
      deps,
    );

    expect(findItem(lastFolder, "Move up")?.disabled).toBe(false);
    expect(findItem(lastFolder, "Move down")?.disabled).toBe(false);
    expect(findItem(lastEntry, "Move up")?.disabled).toBe(false);
    expect(findItem(lastEntry, "Move down")?.disabled).toBe(true);
  });

  it("appends the root-folder menu for the vault-root favorite", () => {
    const deps = createDeps({ favorites: [{ kind: "folder", ref: "" }] });
    const { menu } = build(
      createPayload({ section: "favorites", scope: "item", favorite: { kind: "folder", ref: "" } }),
      deps,
    );

    expect(getTitles(menu)).not.toContain("Delete folder");
    expect(getTitles(menu)).toContain("Search in folder");
  });

  it("delegates to the host card menu for a file favorite", () => {
    const deps = createDeps({ favorites });
    const { menu } = build(
      createPayload({
        section: "favorites",
        scope: "item",
        favorite: { kind: "file", ref: "Notes/A.md" },
      }),
      deps,
    );

    expect(deps.actions.cardMenu).toHaveBeenCalledTimes(1);
    expect(deps.actions.cardMenu).toHaveBeenCalledWith(asMenu(menu), "Notes/A.md");
  });

  it("stops after the reordering block for a tag favorite in box mode", () => {
    const deps = createDeps({ favorites, boxMode: true, activeBoxId: "box-1" });
    const { menu } = build(
      createPayload({ section: "favorites", scope: "item", favorite: { kind: "tag", ref: "work" } }),
      deps,
    );

    expect(getSignature(menu)).toEqual([
      { title: "Remove from favorites", icon: "star-off" },
      { title: "Move up", icon: "arrow-up" },
      { title: "Move down", icon: "arrow-down" },
      "sep",
    ]);
  });

  it("appends the box menu for a box favorite", () => {
    const deps = createDeps({ favorites });
    const { menu } = build(
      createPayload({ section: "favorites", scope: "item", favorite: { kind: "box", ref: "box-1" } }),
      deps,
    );

    expect(getTitles(menu)).toContain("Open card box");
    expect(getTitles(menu)).toContain("Configure card box…");
  });

  it("returns false without a favorite payload", () => {
    const deps = createDeps({ favorites });
    const { menu, result } = build(createPayload({ section: "favorites", scope: "item" }), deps);

    expect(result).toBe(false);
    expect(menu.items).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

describe("links header menu", () => {
  it("renders collapse/expand and move up/down items", () => {
    const deps = createDeps();
    const { menu, result } = build(createPayload({ section: "links", scope: "header" }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Hide this section", icon: "eye-off" },
      { title: "Collapse section", icon: "chevron-down" },
      { title: "Move section up", icon: "arrow-up" },
      { title: "Move section down", icon: "arrow-down" },
    ]);
  });

  it("flips to expand when the section is collapsed", () => {
    const deps = createDeps({
      sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: true },
    });
    const { menu } = build(createPayload({ section: "links", scope: "header" }), deps);

    expect(getTitles(menu)).toContain("Expand section");
  });

  it("allows moving Links down into the default Templates slot", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "links", scope: "header" }), deps);

    expect(findItem(menu, "Move section up")?.disabled).toBe(false);
    expect(findItem(menu, "Move section down")?.disabled).toBe(false);
  });

  it("disables move-up when links is first in sectionOrder", () => {
    const sectionOrder: NavSectionId[] = ["links", "favorites", "folders", "tags", "properties", "boxes"];
    const deps = createDeps({ sectionOrder });
    const { menu } = build(createPayload({ section: "links", scope: "header" }), deps);

    expect(findItem(menu, "Move section up")?.disabled).toBe(true);
    expect(findItem(menu, "Move section down")?.disabled).toBe(false);
  });
});

describe("links row menu", () => {
  it("returns false and shows no menu for item scope", () => {
    const deps = createDeps();
    const { menu, result } = build(
      createPayload({ section: "links", scope: "item", itemId: "outgoing" }),
      deps,
    );

    expect(result).toBe(false);
    expect(menu.items).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Localization + danger labels
// ---------------------------------------------------------------------------

describe("section header move items", () => {
  function moveFlags(menu: MockMenu): { up: boolean; down: boolean } {
    return {
      up: findItem(menu, "Move section up")?.disabled ?? false,
      down: findItem(menu, "Move section down")?.disabled ?? false,
    };
  }

  it("disables the default first-section up and last-section down ends", () => {
    const deps = createDeps();
    const favorites = build(createPayload({ section: "favorites", scope: "header" }), deps);
    const folders = build(createPayload({ section: "folders", scope: "header" }), deps);
    const tags = build(createPayload({ section: "tags", scope: "header" }), deps);
    const boxes = build(createPayload({ section: "boxes", scope: "header" }), deps);

    expect(moveFlags(favorites.menu)).toEqual({ up: true, down: false });
    expect(moveFlags(folders.menu)).toEqual({ up: false, down: false });
    expect(moveFlags(tags.menu)).toEqual({ up: false, down: false });
    expect(moveFlags(boxes.menu)).toEqual({ up: false, down: false });
  });

  it("follows a reordered sectionOrder for the disabled ends", () => {
    // C2: a stored old four-section order gains Properties immediately before
    // Boxes, so Boxes is no longer the first section in this layout.
    const sectionOrder: NavSectionId[] = ["boxes", "tags", "folders", "favorites"];
    const deps = createDeps({ sectionOrder });
    const boxes = build(createPayload({ section: "boxes", scope: "header" }), deps);
    const tags = build(createPayload({ section: "tags", scope: "header" }), deps);
    const folders = build(createPayload({ section: "folders", scope: "header" }), deps);
    const favorites = build(createPayload({ section: "favorites", scope: "header" }), deps);

    expect(moveFlags(boxes.menu)).toEqual({ up: false, down: false });
    expect(moveFlags(tags.menu)).toEqual({ up: false, down: false });
    expect(moveFlags(folders.menu)).toEqual({ up: false, down: false });
    expect(moveFlags(favorites.menu)).toEqual({ up: false, down: false });
  });

  it("gives the Properties header chooser, clear, expansion, and generic section items", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "properties", scope: "header" }), deps);

    const titles = menu.items.map((item) => item.title);
    expect(titles[0]).toBe("Choose visible properties");
    expect(titles).toContain("Clear property filters");
    expect(titles).toContain("Expand all properties");
    expect(titles).toContain("Collapse section");
    expect(titles).toContain("Move section up");
    expect(titles).toContain("Move section down");
    expect(titles).not.toContain("New card box…");
    expect(titles).not.toContain("Save current view as a card box…");

    findItem(menu, "Expand all properties")?.clickHandler?.();
    expect(deps.expansionActions.toggleAllProperties).toHaveBeenCalledOnce();
  });

  it("offers collapse-all when any property key is expanded", () => {
    const deps = createDeps({ hasExpandedProperties: true });
    const { menu } = build(createPayload({ section: "properties", scope: "header" }), deps);

    expect(findItem(menu, "Collapse all properties")).toBeDefined();
  });

  it("disables Clear property filters when no property filter is active", () => {
    const deps = createDeps({ propertyFilterCount: 0 });
    const { menu } = build(createPayload({ section: "properties", scope: "header" }), deps);
    expect(findItem(menu, "Clear property filters")?.disabled).toBe(true);

    const active = build(createPayload({ section: "properties", scope: "header" }),
      createDeps({ propertyFilterCount: 2 }));
    expect(findItem(active.menu, "Clear property filters")?.disabled).toBe(false);
  });

  it("keeps the chooser but drops the clear item in box mode (C6/V-O)", () => {
    const deps = createDeps({ boxMode: true, propertyFilterCount: 2 });
    const { menu, result } = build(createPayload({ section: "properties", scope: "header" }), deps);

    expect(result).toBe(true);
    const titles = menu.items.map((item) => item.title);
    expect(titles[0]).toBe("Choose visible properties");
    expect(titles).not.toContain("Clear property filters");
    expect(titles).toContain("Expand all properties");
    expect(titles).toContain("Collapse section");
    expect(titles).toContain("Move section up");
    expect(titles).toContain("Move section down");

    findItem(menu, "Choose visible properties")?.clickHandler?.();
    expect(deps.actions.chooseVisibleProperties).toHaveBeenCalledOnce();
    expect(deps.actions.clearPropertyFilters).not.toHaveBeenCalled();
  });

  it("opens a Hide-this-property menu for a property key row", () => {
    const deps = createDeps();
    const { menu, result } = build(createPayload({
      section: "properties",
      scope: "item",
      itemId: "status",
    }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Hide this property", icon: "eye-off" }, "sep",
      { title: "Name (A to Z)", icon: "sort-asc" },
      { title: "Name (Z to A)", icon: "sort-desc" },
      { title: "Manual sorting", icon: "list-ordered" },
    ]);
    findItem(menu, "Hide this property")?.clickHandler?.();
    expect(deps.actions.hideProperty).toHaveBeenCalledWith("status");
  });

  it("keeps the Hide-this-property key-row menu in box mode (C6/V-O)", () => {
    const deps = createDeps({ boxMode: true });
    const { menu, result } = build(createPayload({
      section: "properties",
      scope: "item",
      itemId: "status",
    }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Hide this property", icon: "eye-off" }, "sep",
      { title: "Name (A to Z)", icon: "sort-asc" },
      { title: "Name (Z to A)", icon: "sort-desc" },
      { title: "Manual sorting", icon: "list-ordered" },
    ]);
    findItem(menu, "Hide this property")?.clickHandler?.();
    expect(deps.actions.hideProperty).toHaveBeenCalledWith("status");
  });

  it("opens filter actions for a property value row, reflecting checked state", () => {
    const value = { kind: "text", value: "open" } as const;
    const deps = createDeps({
      propertyFilterCount: 1,
      isPropertyValueActive: () => true,
    });
    const { menu, result } = build(createPayload({
      section: "properties",
      scope: "item",
      itemId: "status",
      value,
    }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Remove from filter", icon: "filter-x" },
      { title: "Filter by only this value", icon: "list-filter" },
    ]);
    expect(findItem(menu, "Remove from filter")?.checked).toBe(true);
    // Sole active value: filter-by-only would be a no-op, so it is disabled.
    expect(findItem(menu, "Filter by only this value")?.disabled).toBe(true);

    findItem(menu, "Remove from filter")?.clickHandler?.();
    expect(deps.actions.togglePropertyValue).toHaveBeenCalledWith("status", value);
  });

  it("opens add/filter-by-only actions for an inactive property value row", () => {
    const value = { kind: "number", value: 1 } as const;
    const deps = createDeps();
    const { menu, result } = build(createPayload({
      section: "properties",
      scope: "item",
      itemId: "priority",
      value,
    }), deps);

    expect(result).toBe(true);
    expect(getSignature(menu)).toEqual([
      { title: "Add to filter", icon: "filter" },
      { title: "Filter by only this value", icon: "list-filter" },
    ]);
    expect(findItem(menu, "Add to filter")?.checked).toBe(false);
    expect(findItem(menu, "Filter by only this value")?.disabled).toBe(false);

    findItem(menu, "Filter by only this value")?.clickHandler?.();
    expect(deps.actions.filterByOnlyPropertyValue).toHaveBeenCalledWith("priority", value);
  });

  it("keeps only-this-value available to clear tags from combined filters", () => {
    const value = { kind: "text", value: "open" } as const;
    const deps = createDeps({ activeFilterTags: ["work"], propertyFilterCount: 1, isPropertyValueActive: () => true });
    const { menu } = build(createPayload({ section: "properties", scope: "item", itemId: "status", value }), deps);
    expect(findItem(menu, "Filter by only this value")?.disabled).toBe(false);
    findItem(menu, "Filter by only this value")?.clickHandler?.();
    expect(deps.actions.filterByOnlyPropertyValue).toHaveBeenCalledWith("status", value);
  });

  it("suppresses the property value-row menu entirely in box mode (C6/V-O)", () => {
    const deps = createDeps({ boxMode: true, propertyFilterCount: 1, isPropertyValueActive: () => true });
    const { menu, result } = build(createPayload({
      section: "properties",
      scope: "item",
      itemId: "status",
      value: { kind: "text", value: "open" } as const,
    }), deps);

    expect(result).toBe(false);
    expect(menu.items).toEqual([]);
  });

  it("routes move-up and move-down clicks to moveSection with the section and delta", () => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section: "folders", scope: "header" }), deps);

    findItem(menu, "Move section up")?.clickHandler?.();
    findItem(menu, "Move section down")?.clickHandler?.();
    expect(deps.actions.moveSection).toHaveBeenNthCalledWith(1, "folders", -1);
    expect(deps.actions.moveSection).toHaveBeenNthCalledWith(2, "folders", 1);
  });
});

describe("localization", () => {
  it("renders the folders header menu in zh", () => {
    const deps = createDeps({ strings: getUiStrings("zh") });
    const { menu } = build(createPayload({ section: "folders", scope: "header" }), deps);

    expect(getTitles(menu)).toEqual([
      "定位当前笔记所在文件夹",
      "在库根目录新建笔记",
      "在库根目录新建文件夹",
      "在库根目录新建白板",
      "在库根目录新建 Excalidraw 文件",
      "在库根目录新建数据库",
      "子文件夹按名称排序（A → Z）",
      "子文件夹按名称排序（Z → A）",
      "手动排序",
      "展开全部文件夹",
      "包含子文件夹",
      "隐藏此分区",
      "折叠此区",
      "分区上移",
      "分区下移",
    ]);
  });

  it("renders the folder row menu in zh", () => {
    const deps = createDeps({ strings: getUiStrings("zh") });
    const { menu } = build(
      createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
      deps,
    );

    expect(getTitles(menu)).toEqual([
      "新建笔记",
      "新建文件夹",
      "新建白板",
      "新建 Excalidraw 文件",
      "新建数据库",
      "子文件夹按名称排序（A → Z）",
      "子文件夹按名称排序（Z → A）",
      "手动排序",
      "创建副本",
      "移动文件夹",
      "在文件夹中查找",
      "收藏",
      "隐藏此文件夹",
      "忽略此文件夹的标签",
      "复制路径",
      "在系统资源管理器中显示",
      "重命名...",
      "删除文件夹",
    ]);
  });
});

describe("resolveNavMenuDangerLabel", () => {
  const deps = createDeps({ favorites: [] });

  it("returns null for every header payload", () => {
    for (const section of ["favorites", "folders", "tags", "boxes"] as const) {
      expect(resolveNavMenuDangerLabel(createPayload({ section, scope: "header" }), deps)).toBeNull();
    }
  });

  it("returns the folder delete label for a non-root folder row", () => {
    expect(
      resolveNavMenuDangerLabel(
        createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
        deps,
      ),
    ).toBe("Delete folder");
    expect(
      resolveNavMenuDangerLabel(
        createPayload({ section: "folders", scope: "item", itemId: "/" }),
        deps,
      ),
    ).toBeNull();
  });

  it("returns the box delete label for a box row and the tag delete label for a tag row", () => {
    expect(
      resolveNavMenuDangerLabel(
        createPayload({ section: "boxes", scope: "item", itemId: "box-1" }),
        deps,
      ),
    ).toBe("Delete");
    expect(
      resolveNavMenuDangerLabel(
        createPayload({ section: "tags", scope: "item", itemId: "work" }),
        deps,
      ),
    ).toBe("Delete tag…");
  });

  it("resolves the kind-appropriate label for favorites rows", () => {
    const cases: Array<[FavoriteEntry, string | null]> = [
      [{ kind: "folder", ref: "Projects" }, "Delete folder"],
      [{ kind: "folder", ref: "" }, null],
      [{ kind: "file", ref: "Notes/A.md" }, "Delete"],
      [{ kind: "tag", ref: "work" }, "Delete tag…"],
      [{ kind: "box", ref: "box-1" }, "Delete"],
    ];

    for (const [favorite, expected] of cases) {
      expect(
        resolveNavMenuDangerLabel(
          createPayload({ section: "favorites", scope: "item", favorite }),
          deps,
        ),
      ).toBe(expected);
    }
  });
});

describe("nav context menu wiring", () => {
  beforeEach(() => {
    resetFolderCardViewHarness();
  });

    function createNavView(
      settingsOverrides: Record<string, unknown> = {},
    ): { view: FolderCardView; plugin: any } {
      const { view, plugin } = createViewWithFile("notes/nav-menu.md");
      plugin.getSettings = vi.fn(() => ({
        ...DEFAULT_SETTINGS,
        includeSubfolders: true,
        sort: { field: "mtime", direction: "desc" },
        filter: { tags: [], properties: [] },
        defaultView: "cards",
        lastFolderPath: "notes",
        pinnedPaths: [],
        previewLines: 5,
        activeBoxId: null,
        boxes: [],
        favorites: [],
        folderSiblingOrders: {},
        folderDescendingNameSorts: [],
        visiblePropertyKeys: [],
        expandedPropertyKeys: [],
        navSectionOrder: defaultNavSectionOrder(),
        sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
        ...settingsOverrides,
      }));
      const activeBox = (plugin.getSettings() as { activeBoxId: string | null }).activeBoxId;
      if (activeBox !== null) {
        (view as any).cardScope = createBoxScope(activeBox);
      }
      return { view, plugin };
    }

    function navPayload(overrides: Record<string, unknown>): Record<string, unknown> {
      const section = String(overrides.section ?? "folders");
      const scope = overrides.scope === "item" ? "item" : "header";
      const itemId = typeof overrides.itemId === "string" ? overrides.itemId : "";
      const favorite = overrides.favorite as FavoriteEntry | undefined;
      const originId = scope === "header" ? `section:${section}`
        : section === "favorites" && favorite ? `favorite:${favorite.kind}:${favorite.ref}`
          : `${section.slice(0, -1)}:${itemId === "/" ? "" : itemId}`;
      const mouseEvent = overrides.mouseEvent ?? { clientX: 7, clientY: 8 };
      return {
        ...overrides,
        originId,
        trigger: { kind: "pointer", mouseEvent },
      };
    }

    function latestMenuTitles(): string[] {
      const menu = mockState.menuInstances[0];
      return menu.items
        .filter((item: any) => item.kind !== "separator")
        .map((item: any) => item.title);
    }

    it.each([true, false])("saves the folder tag shortcut independently (ignored=%s)", ignored => {
      const { view, plugin } = createNavView({ ignoredTagSourceFolders: ignored ? ["notes", "other"] : ["other"] });
      const folder = new mockState.MockTFolder("notes");
      (view.app.vault.getAbstractFileByPath as ReturnType<typeof vi.fn>).mockReturnValue(folder);
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "item", itemId: "notes" }));
      const title = ignored ? "Stop ignoring tags from this folder" : "Ignore tags from this folder";
      mockState.menuInstances[0].items.find(item => item.title === title)?.clickHandler?.();
      expect(plugin.saveSettings).toHaveBeenCalledWith({ ignoredTagSourceFolders: ignored ? ["other"] : ["notes", "other"] });
    });

    it("persists navigation hiding through the host with latest rules and preserves the active filter", async () => {
      const { view, plugin } = createNavView({ hiddenFolderPaths: ["other"], hiddenNavSections: ["links"], filter: { tags: ["work"], properties: [] } });
      const folder = new mockState.MockTFolder("notes");
      (view.app.vault.getAbstractFileByPath as ReturnType<typeof vi.fn>).mockReturnValue(folder);
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "item", itemId: "notes" }));
      mockState.menuInstances[0].items.find((item) => item.title === "Hide this folder")?.clickHandler?.();
      await vi.waitFor(() => expect(plugin.saveSettings).toHaveBeenCalledWith({ hiddenFolderPaths: ["notes", "other"] }));
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "header" }));
      mockState.menuInstances.at(-1)?.items.find((item) => item.title === "Hide this section")?.clickHandler?.();
      await vi.waitFor(() => expect(plugin.saveSettings).toHaveBeenCalledWith({ hiddenNavSections: ["folders", "links"] }));
      expect(plugin.getSettings().filter.tags).toEqual(["work"]);
    });

    it("reports a menu save failure with a settings recovery message", async () => {
      const { view, plugin } = createNavView();
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      plugin.saveSettings.mockRejectedValueOnce(new Error("disk failed"));
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "header" }));
      mockState.menuInstances[0].items.find((item) => item.title === "Hide this section")?.clickHandler?.();
      await vi.waitFor(() => expect(mockState.noticeMessages).toContain(getUiStrings("en").navigationVisibility.saveFailedNotice));
      warning.mockRestore();
    });

    it("shows the folders header menu at the mouse event without a danger row", () => {
      const { view } = createNavView();

      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "header" }));

      const menu = mockState.menuInstances[0];
      expect(menu.showAtMouseEvent).toHaveBeenCalledTimes(1);
      expect(menu.dom.classList.add).toHaveBeenCalledWith("fce-card-context-menu");
      expect(getDangerMenuTitles(menu)).toEqual([]);
    });

    it.each(["asc", "desc", "manual"] as const)("routes the %s name sort menu action to the navigation controller", (direction) => {
      const { view } = createNavView();
      const sort = vi.spyOn((view as any).modules.navLayout, "sortFolderNameOrder").mockResolvedValue(undefined);
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "header" }));

      const strings = getUiStrings("en").view.folderManagement;
      const title = direction === "asc" ? strings.sortChildNameAsc : direction === "desc" ? strings.sortChildNameDesc : strings.sortChildManual;
      const item = mockState.menuInstances[0].items.find((item) => item.title === title);
      expect(item).toBeDefined();
      item?.clickHandler?.();
      expect(sort).toHaveBeenCalledExactlyOnceWith("", direction);
    });
    it.each(["tags", "properties"] as const)("routes %s header sorting through the host action binding", (section) => {
      const { view } = createNavView();
      const sort = vi.spyOn((view as any).modules.navLayout, "sortNavigationItems").mockResolvedValue(undefined);
      (view as any).openNavContextMenu(navPayload({ section, scope: "header" }));
      const title = getUiStrings("en").view.navMenu.sortNameDesc;
      mockState.menuInstances[0].items.find((item) => item.title === title)?.clickHandler?.();
      expect(sort).toHaveBeenCalledExactlyOnceWith(section === "tags" ? { kind: "tags", parent: "" } : { kind: "property-keys" }, "desc");
    });
    it("routes a manual navigation drop into the controller without selecting a filter", () => {
      const { view, plugin } = createNavView();
      const reorder = vi.spyOn((view as any).modules.navLayout, "reorderNavigationItems").mockResolvedValue(undefined);
      view.handleNavigationIntent({ type: "reorder-navigation-items", sourceId: "tag:work", targetId: "tag:home", position: "after" });
      expect(reorder).toHaveBeenCalledExactlyOnceWith("tag:work", "tag:home", "after");
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it.each(["asc", "desc", "manual"] as const)("restores the %s menu check from persisted folder settings", (mode) => {
      const { view } = createNavView({
        folderSiblingOrders: mode === "asc" ? {} : { "": ["B", "A"] },
        folderDescendingNameSorts: mode === "desc" ? [""] : [],
      });
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "header" }));
      const strings = getUiStrings("en").view.folderManagement;
      for (const [title, expectedMode] of [
        [strings.sortChildNameAsc, "asc"], [strings.sortChildNameDesc, "desc"], [strings.sortChildManual, "manual"],
      ] as const) {
        const item = mockState.menuInstances[0].items.find((item) => item.title === title);
        expect(item?.checked).toBe(mode === expectedMode);
      }
    });

    it("supports positioned triggers and returns focus when the menu hides", () => {
      const { view } = createNavView();
      const restoreFocus = vi.spyOn((view as any).modules.navLayout, "restoreFocus");
      (view as any).openNavContextMenu({
        section: "folders",
        scope: "header",
        originId: "section:folders",
        trigger: { kind: "position", position: { x: 12, y: 18 } },
      });

      const menu = mockState.menuInstances[0];
      expect(menu.showAtPosition).toHaveBeenCalledWith({ x: 12, y: 18 });
      expect(menu.showAtMouseEvent).not.toHaveBeenCalled();
      menu.hideHandler?.();
      expect(restoreFocus).toHaveBeenCalledWith("section:folders");
    });

    it.each(["before", "after"])("keeps focus on the revealed folder when the menu hides %s the action", (order) => {
      const { view, plugin } = createNavView();
      const nav = (view as any).modules.navLayout;
      const restoreFocus = vi.spyOn(nav, "restoreFocus");
      const active = new mockState.MockTFile("notes/nav-menu.md");
      (view.app.workspace as any).getActiveFile.mockReturnValue(active);
      nav.folderTree = [{ name: "notes", path: "notes", depth: 0, directCount: 1, recursiveCount: 1, recursiveFolderCount: 0, children: [] }];
      nav.pushNavLayoutState();
      const scope = view.getCardScope();
      const panelBefore = (view as any).panelModel.getState();
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "header" }));
      const menu = mockState.menuInstances[0];
      const item = menu.items.find((candidate) => candidate.title === getUiStrings("en").view.navMenu.revealActiveFileFolder);
      expect(item?.disabled).toBe(false);

      if (order === "before") menu.hideHandler?.();
      item?.clickHandler?.();
      if (order === "after") menu.hideHandler?.();
      expect(restoreFocus).toHaveBeenLastCalledWith("folder:notes");
      expect(nav.getFocusRequest()?.rowId).toBe("folder:notes");
      expect(nav.getRevealRequest()?.rowId).toBe("folder:notes");
      expect(view.getCardScope()).toBe(scope);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
      expect((view as any).panelModel.getState().cards).toBe(panelBefore.cards);
    });

    it("builds identical capabilities for pointer and positioned triggers", () => {
      const { view } = createNavView();
      (view as any).openNavContextMenu(navPayload({ section: "folders", scope: "header" }));
      (view as any).openNavContextMenu({
        section: "folders", scope: "header", originId: "section:folders",
        trigger: { kind: "position", position: { x: 4, y: 6 } },
      });
      expect(mockState.menuInstances).toHaveLength(2);
      const titles = (menu: any) => menu.items.map((item: any) => `${item.kind}:${item.title}`);
      expect(titles(mockState.menuInstances[1])).toEqual(titles(mockState.menuInstances[0]));
    });

    it("re-resolves and rejects a stale folder row before constructing a menu", () => {
      const { view } = createNavView();

      (view as any).openNavContextMenu(
        navPayload({ section: "folders", scope: "item", itemId: "notes" }),
      );

      expect(mockState.menuInstances).toHaveLength(0);
    });

    it("shows the favorites row menu for a file favorite", () => {
      const { view } = createNavView({ favorites: [{ kind: "file", ref: "notes/nav-menu.md" }] });

      (view as any).openNavContextMenu(
        navPayload({
          section: "favorites",
          scope: "item",
          favorite: { kind: "file", ref: "notes/nav-menu.md" },
        }),
      );

      const titles = latestMenuTitles();
      expect(titles.slice(0, 3)).toEqual(["Remove from favorites", "Move up", "Move down"]);
      expect(titles.filter((title) => title === "Change icon")).toHaveLength(1);
      expect(titles).toContain("Open in new tab");
      expect(mockState.menuInstances[0].showAtMouseEvent).toHaveBeenCalledTimes(1);
    });

    it("offers filtering in the tag row menu in box mode", () => {
      const { view } = createNavView({
        activeBoxId: "box-1",
        filter: { tags: ["work"], properties: [] },
        boxes: [
          {
            id: "box-1",
            name: "Reading",
            rules: [],
            manualPaths: [],
            excludedPaths: [],
            pinnedPaths: [],
            sort: { field: "mtime", direction: "desc" },
          },
        ],
      });

      (view as any).buildNavGroup();
      (view as any).openNavContextMenu(
        navPayload({ section: "tags", scope: "item", itemId: "work" }),
      );

      expect(mockState.menuInstances).toHaveLength(1);
      expect(latestMenuTitles()).toContain("Filter by this tag only");
    });

    // Cross-module: panel favorite-activate event -> FolderCardView.selectFolderFromNav.
    // Call entry is not FavoriteActions (that module owns tag-favorite activation).
    it("routes the panel favorite-activate callback into the folder scope", async () => {
      const { view } = createNavView();
      await (view as any).onOpen();

      const selectFolderFromNav = vi
        .spyOn(view as any, "selectFolderFromNav")
        .mockResolvedValue(undefined);

      mockState.panelEventHandlers["favorite-activate"]({
        detail: { favorite: { kind: "folder", ref: "notes" } },
      });

      expect(selectFolderFromNav).toHaveBeenCalledWith("notes");
    });
});

describe("child folder name sorting menus", () => {
  it.each(["asc", "desc", "manual"] as const)("checks only the active %s mode for the target folder", (mode) => {
    const deps = createDeps({ folderSortMode: (parent) => parent === "A" ? mode : "asc" });
    const { menu } = build(createPayload({ section: "folders", scope: "item", itemId: "A" }), deps);
    const strings = deps.strings.view.folderManagement;
    for (const [title, expectedMode] of [
      [strings.sortChildNameAsc, "asc"], [strings.sortChildNameDesc, "desc"], [strings.sortChildManual, "manual"],
    ] as const) {
      expect(findItem(menu, title)?.checked).toBe(mode === expectedMode);
    }
  });
  it.each(["en", "zh"] as const)("routes all sorting modes to the clicked folder or vault root (%s)", (language) => {
    const deps = createDeps({ strings: getUiStrings(language) });
    const { sortChildNameAsc, sortChildNameDesc, sortChildManual } = deps.strings.view.folderManagement;
    const targets = [
      { payload: createPayload({ section: "folders", scope: "item", itemId: "A/child" }), parent: "A/child" },
      { payload: createPayload({ section: "folders", scope: "item", itemId: "Top" }), parent: "Top" },
      { payload: createPayload({ section: "folders", scope: "header" }), parent: "" },
      { payload: createPayload({ section: "folders", scope: "item", itemId: "/" }), parent: "" },
      { payload: createPayload({ section: "favorites", scope: "item", favorite: { kind: "folder", ref: "A/child" } }), parent: "A/child" },
      { payload: createPayload({ section: "favorites", scope: "item", favorite: { kind: "folder", ref: "" } }), parent: "" },
    ];
    for (const { payload, parent } of targets) {
      const { menu } = build(payload, deps);
      for (const [title, direction] of [[sortChildNameAsc, "asc"], [sortChildNameDesc, "desc"], [sortChildManual, "manual"]] as const) {
        const item = findItem(menu, title);
        expect(item).toBeDefined();
        expect(item?.disabled).toBe(false);
        item?.clickHandler?.();
        expect(deps.actions.sortFolderNameOrder).toHaveBeenLastCalledWith(parent, direction);
      }
    }
  });
});


describe("navigation visibility menu actions", () => {
  it.each(["folders", "tags"] as const)("routes %s hiding to the host action", (section) => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section, scope: "item", itemId: "work" }), deps);
    findItem(menu, section === "folders" ? "Hide this folder" : "Hide this tag")?.clickHandler?.();
    expect(section === "folders" ? deps.actions.hideFolder : deps.actions.hideTag).toHaveBeenCalledWith("work");
  });

  it.each(["favorites", "folders", "tags", "properties", "boxes", "templates", "links"] as const)("offers section hiding for %s", (section) => {
    const deps = createDeps();
    const { menu } = build(createPayload({ section, scope: "header" }), deps);
    findItem(menu, "Hide this section")?.clickHandler?.();
    expect(deps.actions.hideSection).toHaveBeenCalledWith(section);
  });

  it.each(["/", ""])("keeps the vault root %s free of individual hiding", (itemId) => {
    const { menu } = build(createPayload({ section: "folders", scope: "item", itemId }), createDeps());
    expect(getTitles(menu)).not.toContain("Hide this folder");
    expect(getTitles(menu)).not.toContain("Ignore tags from this folder");
  });

  it("offers restoration only on the directly ignored folder", () => {
    const deps = createDeps({ ignoredTagSourceFolders: ["work"] });
    const folder = (itemId: string) => build(createPayload({ section: "folders", scope: "item", itemId }), deps).menu;
    expect(findItem(folder("work/sub"), "Tags ignored via work")?.disabled).toBe(true);
    findItem(folder("work"), "Stop ignoring tags from this folder")?.clickHandler?.();
    expect(deps.actions.setTagSourceIgnored).toHaveBeenCalledWith("work", false);
    findItem(folder("work2"), "Ignore tags from this folder")?.clickHandler?.();
    expect(deps.actions.setTagSourceIgnored).toHaveBeenCalledWith("work2", true);
  });

  it("disables movement when all the sections in that direction are hidden", () => {
    const { menu } = build(createPayload({ section: "boxes", scope: "header" }), createDeps({ hiddenSections: ["templates", "links"] }));
    expect(findItem(menu, "Move section down")?.disabled).toBe(true);
  });
});

describe("Excalidraw create menu", () => {
  it.each(["en", "zh"] as const)("routes the shared create item from folders, root, header and favorites (%s)", (language) => {
    const deps = createDeps({ strings: getUiStrings(language) });
    const payloads = [
      createPayload({ section: "folders", scope: "header" }),
      createPayload({ section: "folders", scope: "item", itemId: "/" }),
      createPayload({ section: "folders", scope: "item", itemId: "Projects" }),
      createPayload({ section: "favorites", scope: "item", favorite: { kind: "folder", ref: "Projects" } }),
    ];
    for (const payload of payloads) {
      const menu = build(payload, deps).menu;
      const title = payload.scope === "header" ? deps.strings.view.navMenu.newExcalidrawAtRoot : deps.strings.view.navMenu.newExcalidraw;
      const item = findItem(menu, title);
      expect(item?.icon).toBe("pen-tool");
      expect(item?.disabled).toBe(false);
      item?.clickHandler?.();
      expect(deps.actions.createExcalidraw).toHaveBeenLastCalledWith(payload.scope === "header" || payload.itemId === "/" ? "/" : "Projects");
    }
  });
});
