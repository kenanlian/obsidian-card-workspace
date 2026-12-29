import { hiddenPathAncestor } from "../navigation-visibility";
import type { NavigationSortMode, NavigationSortTarget } from "../navigation-sorting";
import { appendNavigationSortItems } from "./menus/navigation-sort-items";
import type { Menu } from "obsidian";
import type { UiStrings } from "../i18n";
import type { FolderSortMode } from "../folder-sibling-orders";
import { findCardBox } from "./card-boxes";
import { normalizeTagPath } from "./tag-tree";
import { addItem, addSubmenuItem, appendFavoriteToggleItem } from "./menus/nav-menu-items";
import { appendNavSectionHeaderItems } from "./menus/nav-section-header-items";
import {
  buildPropertiesHeaderMenu,
  buildPropertyKeyMenu,
  buildPropertyValueMenu,
} from "./menus/property-menu";
import type { PropertyScalarRef } from "../property-filter-settings";
import type {
  CardBoxDefinition,
  FavoriteEntry,
  FavoriteKind,
  NavContextMenuPayload,
  NavSectionId,
} from "./types";
export type { NavContextMenuPayload };
export { resolveNavMenuDangerLabel } from "./menus/nav-menu-danger";
export interface NavMenuActions {
  appendTemplateMenu?: (menu: Menu, templateId: string) => void;
  appendTemplateHeaderMenu?: (menu: Menu) => void;
  revealActiveFileFolder: () => string | null;
  setTagSourceIgnored: (path: string, ignored: boolean) => void;
  hideFolder: (path: string) => void;
  hideTag: (path: string) => void;
  hideSection: (section: NavSectionId) => void;
  createNote: (folderUiPath: string) => void;
  createFolder: (folderUiPath: string) => void;
  createCanvas: (folderUiPath: string) => void;
  createExcalidraw: (folderUiPath: string) => void;
  createBase: (folderUiPath: string) => void;
  duplicateFolder: (folderUiPath: string) => void;
  sortFolderNameOrder: (parentPath: string, direction: FolderSortMode) => void;
  sortNavigationItems: (target: NavigationSortTarget, mode: NavigationSortMode) => void;
  moveFolder: (folderUiPath: string) => void;
  renameFolder: (folderUiPath: string) => void;
  deleteFolder: (folderUiPath: string) => void;
  findInFolder: (folderUiPath: string) => void;
  copyPath: (ref: string, mode: "vault" | "system") => void;
  revealInSystemExplorer: (ref: string) => void;
  toggleIncludeSubfolders: () => void;
  toggleSection: (section: NavSectionId) => void;
  moveSection: (section: NavSectionId, delta: -1 | 1) => void;
  addTagToFilter: (tag: string) => void;
  removeTagFromFilter: (tag: string) => void;
  filterByOnlyTag: (tag: string) => void;
  clearTagFilter: () => void;
  createNoteWithTag: (tag: string) => void;
  copyTag: (tag: string) => void;
  renameTag: (tag: string) => void;
  deleteTag: (tag: string) => void;
  boxCommand: (command: string, boxId?: string) => void;
  appendAddScopeSubmenu: (menu: Menu) => void;
  restoreBoxExcluded: (boxId: string) => void;
  toggleFavorite: (kind: FavoriteKind, ref: string) => void;
  moveFavorite: (kind: FavoriteKind, ref: string, delta: -1 | 1) => void;
  clearFavorites: () => void;
  cardMenu: (menu: Menu, notePath: string) => void;
  chooseVisibleProperties: () => void;
  clearPropertyFilters: () => void;
  hideProperty: (key: string) => void;
  togglePropertyValue: (key: string, ref: PropertyScalarRef) => void;
  filterByOnlyPropertyValue: (key: string, ref: PropertyScalarRef) => void;
}
export interface NavMenuDeps {
  shouldRestoreFocus?: () => boolean;
  appendIconMenu?: (menu: Menu, payload: NavContextMenuPayload, options?: { separatorBefore?: boolean }) => boolean;
  /** Bound to the current payload by the menu opener; builders place icon items beside personalization items. */
  appendIconItems?: (menu: Menu) => void;
  appendTouchOrderMenu?: (menu: Menu, originId: string) => void;
  strings: UiStrings;
  /** Browse Tag filter capability; Tag menus filter only when enabled (C6). */
  browseTagFilter: boolean;
  /** Browse property filter capability; property menus filter only when enabled (C6). */
  browsePropertyFilter: boolean;
  /** Include-subfolders control capability (C6). */
  supportsIncludeSubfolders: boolean;
  /** Save/add-current-source Box-rule seeding capability (C6). */
  supportsBoxRuleSeeding: boolean;
  includeSubfolders: boolean;
  activeFilterTags: string[];
  /** Total active property value refs; drives the clear item and summary swap. */
  propertyFilterCount: number;
  /** Checked state for one property value menu target (type-sensitive identity). */
  isPropertyValueActive: (key: string, ref: PropertyScalarRef) => boolean;
  canResolveSystemPath: boolean;
  canRevealInSystemExplorer?: boolean;
  hasActiveFile: boolean;
  favorites: FavoriteEntry[];
  boxes: CardBoxDefinition[];
  activeBoxId: string | null;
  boxExcludedCount: (boxId: string) => number;
  sectionCollapsed: Record<NavSectionId, boolean>;
  sectionOrder: readonly NavSectionId[];
  ignoredTagSourceFolders?: readonly string[];
  hiddenSections?: readonly NavSectionId[];
  folderSortMode: (parentPath: string) => FolderSortMode;
  navigationSortMode: (target: NavigationSortTarget) => NavigationSortMode;
  hasExpandedFolders: boolean;
  hasExpandedTags: boolean;
  hasExpandedProperties: boolean;
  tagExpansion: (tag: string) => { hasChildren: boolean; expanded: boolean };
  actions: NavMenuActions;
  expansionActions: {
    toggleAllFolders: () => void;
    toggleAllTags: () => void;
    toggleAllProperties: () => void;
    toggleTag: (tag: string) => void;
  };
}

function appendCreateItems(menu: Menu, deps: NavMenuDeps, folderUiPath: string, atRoot: boolean): void {
  const navMenu = deps.strings.view.navMenu;
  addItem(menu, atRoot ? navMenu.newNoteAtRoot : navMenu.newNote, "square-pen", () =>
    deps.actions.createNote(folderUiPath),
  );
  addItem(menu, atRoot ? navMenu.newFolderAtRoot : navMenu.newFolder, "folder-plus", () =>
    deps.actions.createFolder(folderUiPath),
  );
  addItem(menu, atRoot ? navMenu.newCanvasAtRoot : navMenu.newCanvas, "layout-dashboard", () =>
    deps.actions.createCanvas(folderUiPath),
  );
  addItem(menu, atRoot ? navMenu.newExcalidrawAtRoot : navMenu.newExcalidraw, "pen-tool", () =>
    deps.actions.createExcalidraw(folderUiPath),
  );
  addItem(menu, atRoot ? navMenu.newBaseAtRoot : navMenu.newBase, "layout-list", () =>
    deps.actions.createBase(folderUiPath),
  );
}

function appendCopyPathItem(menu: Menu, deps: NavMenuDeps, ref: string): void {
  const navMenu = deps.strings.view.navMenu;
  addSubmenuItem(
    menu,
    navMenu.copyPath,
    "clipboard-copy",
    (submenu) => {
      submenu.addItem((sub) => {
        sub
          .setTitle(navMenu.copyVaultPath)
          .setIcon("vault")
          .onClick(() => deps.actions.copyPath(ref, "vault"));
      });
      if (deps.canResolveSystemPath) {
        submenu.addItem((sub) => {
          sub
            .setTitle(navMenu.copySystemPath)
            .setIcon("hard-drive")
            .onClick(() => deps.actions.copyPath(ref, "system"));
        });
      }
    },
    () => deps.actions.copyPath(ref, "vault"),
  );
}

function appendFolderNameOrder(menu: Menu, deps: NavMenuDeps, parent: string): void {
  const folderManagement = deps.strings.view.folderManagement;
  const mode = deps.folderSortMode(parent);
  menu.addSeparator();
  addItem(menu, folderManagement.sortChildNameAsc, "sort-asc",
    () => deps.actions.sortFolderNameOrder(parent, "asc"),
    (item) => item.setChecked(mode === "asc"));
  addItem(menu, folderManagement.sortChildNameDesc, "sort-desc",
    () => deps.actions.sortFolderNameOrder(parent, "desc"),
    (item) => item.setChecked(mode === "desc"));
  addItem(menu, folderManagement.sortChildManual, "list-ordered",
    () => deps.actions.sortFolderNameOrder(parent, "manual"),
    (item) => item.setChecked(mode === "manual"));
}

function buildFoldersHeaderMenu(menu: Menu, payload: NavContextMenuPayload, deps: NavMenuDeps): boolean {
  const navMenu = deps.strings.view.navMenu;
  addItem(menu, navMenu.revealActiveFileFolder, "locate-fixed",
    () => { deps.actions.revealActiveFileFolder(); },
    (item) => item.setDisabled(!deps.hasActiveFile));
  menu.addSeparator();
  appendCreateItems(menu, deps, "/", true);
  appendFolderNameOrder(menu, deps, "");
  menu.addSeparator();

  const expanded = deps.hasExpandedFolders;
  addItem(
    menu,
    expanded ? navMenu.collapseAllFolders : navMenu.expandAllFolders,
    expanded ? "chevrons-down-up" : "chevrons-up-down",
    () => deps.expansionActions.toggleAllFolders(),
  );

  addItem(
    menu,
    deps.strings.toolbar.folderMenu.includeSubfolders,
    "folder-tree",
    () => deps.actions.toggleIncludeSubfolders(),
    (item) => {
      item.setChecked(deps.includeSubfolders);
      item.setDisabled(!deps.supportsIncludeSubfolders);
    },
  );

  menu.addSeparator();
  appendNavSectionHeaderItems(menu, deps, "folders");
  return true;
}

function buildRootFolderItemMenu(menu: Menu, deps: NavMenuDeps): boolean {
  const navMenu = deps.strings.view.navMenu;
  appendCreateItems(menu, deps, "/", false);
  appendFolderNameOrder(menu, deps, "");
  menu.addSeparator();
  addItem(menu, navMenu.findInFolder, "search", () => deps.actions.findInFolder("/"));
  deps.appendIconItems?.(menu);
  if (deps.canRevealInSystemExplorer ?? deps.canResolveSystemPath) {
    addItem(menu, navMenu.revealInSystemExplorer, "folder-symlink", () =>
      deps.actions.revealInSystemExplorer(""),
    );
  }
  return true;
}

function buildFolderItemMenu(menu: Menu, deps: NavMenuDeps, itemId: string): boolean {
  const navMenu = deps.strings.view.navMenu;
  const folderMenu = deps.strings.toolbar.folderMenu;

  appendCreateItems(menu, deps, itemId, false);
  appendFolderNameOrder(menu, deps, itemId);
  menu.addSeparator();

  addItem(menu, navMenu.duplicateFolder, "copy", () => deps.actions.duplicateFolder(itemId));
  addItem(menu, folderMenu.moveFolder, "folder-input", () => deps.actions.moveFolder(itemId));
  addItem(menu, navMenu.findInFolder, "search", () => deps.actions.findInFolder(itemId));
  appendFavoriteToggleItem(menu, deps, "folder", itemId);
  const visibility = deps.strings.navigationVisibility;
  addItem(menu, visibility.hideFolder, "eye-off", () => deps.actions.hideFolder(itemId));
  const sources = deps.ignoredTagSourceFolders ?? [];
  const parent = hiddenPathAncestor(itemId, sources);
  const ignored = sources.includes(itemId);
  if (parent) {
    menu.addItem(item => item.setTitle(visibility.inheritedIgnore(parent)).setIcon("tags").setDisabled(true));
  } else {
    addItem(menu, ignored ? visibility.restoreTags : visibility.ignoreTags, "tags",
      () => deps.actions.setTagSourceIgnored(itemId, !ignored));
  }
  deps.appendIconItems?.(menu);

  menu.addSeparator();
  appendCopyPathItem(menu, deps, itemId);
  if (deps.canRevealInSystemExplorer ?? deps.canResolveSystemPath) {
    addItem(menu, navMenu.revealInSystemExplorer, "folder-symlink", () =>
      deps.actions.revealInSystemExplorer(itemId),
    );
  }

  menu.addSeparator();
  addItem(menu, navMenu.renameFolder, "pencil", () => deps.actions.renameFolder(itemId));
  addItem(menu, folderMenu.deleteFolder, "trash", () => deps.actions.deleteFolder(itemId));
  return true;
}

function buildTagsHeaderMenu(menu: Menu, payload: NavContextMenuPayload, deps: NavMenuDeps): boolean {
  if (!deps.browseTagFilter) {
    appendNavSectionHeaderItems(menu, deps, "tags");
    return true;
  }

  const navMenu = deps.strings.view.navMenu;
  addItem(
    menu,
    navMenu.clearTagFilter,
    "filter-x",
    () => deps.actions.clearTagFilter(),
    (item) => {
      item.setDisabled(deps.activeFilterTags.length === 0);
    },
  );

  menu.addSeparator();

  appendNavigationSortItems(menu, deps, { kind: "tags", parent: "" });
  menu.addSeparator();
  const expanded = deps.hasExpandedTags;
  addItem(
    menu,
    expanded ? navMenu.collapseAllTags : navMenu.expandAllTags,
    expanded ? "chevrons-down-up" : "chevrons-up-down",
    () => deps.expansionActions.toggleAllTags(),
  );

  menu.addSeparator();
  appendNavSectionHeaderItems(menu, deps, "tags");
  return true;
}

function buildTagItemMenu(
  menu: Menu,
  payload: NavContextMenuPayload,
  deps: NavMenuDeps,
  itemId: string,
): boolean {
  if (!deps.browseTagFilter) {
    return false;
  }

  const navMenu = deps.strings.view.navMenu;
  const isActive = deps.activeFilterTags.some((tag) => normalizeTagPath(tag) === itemId);

  addItem(
    menu,
    isActive ? navMenu.removeTagFromFilter : navMenu.addTagToFilter,
    "tag",
    () => (isActive ? deps.actions.removeTagFromFilter(itemId) : deps.actions.addTagToFilter(itemId)),
    (item) => {
      item.setChecked(isActive);
    },
  );

  addItem(
    menu,
    navMenu.filterByOnlyThisTag,
    "filter",
    () => deps.actions.filterByOnlyTag(itemId),
    (item) => {
      item.setDisabled(isActive && deps.activeFilterTags.length === 1 && deps.propertyFilterCount === 0);
    },
  );

  const expansion = deps.tagExpansion(itemId);
  if (expansion.hasChildren) {
    menu.addSeparator();
    appendNavigationSortItems(menu, deps, { kind: "tags", parent: itemId });
    menu.addSeparator();
    addItem(
      menu,
      expansion.expanded ? navMenu.collapseSubtags : navMenu.expandSubtags,
      expansion.expanded ? "chevron-down" : "chevron-right",
      () => deps.expansionActions.toggleTag(itemId),
    );
  }

  menu.addSeparator();
  addItem(menu, navMenu.newNoteWithTag, "square-pen", () => deps.actions.createNoteWithTag(itemId));
  addItem(menu, navMenu.copyTag, "clipboard-copy", () => deps.actions.copyTag(itemId));
  appendFavoriteToggleItem(menu, deps, "tag", itemId);
  addItem(menu, deps.strings.navigationVisibility.hideTag, "eye-off", () => deps.actions.hideTag(itemId));
  deps.appendIconItems?.(menu);

  menu.addSeparator();
  addItem(menu, navMenu.renameTag, "pencil", () => deps.actions.renameTag(itemId));
  addItem(menu, navMenu.deleteTag, "trash", () => deps.actions.deleteTag(itemId));
  return true;
}

function buildBoxesHeaderMenu(menu: Menu, deps: NavMenuDeps): boolean {
  const box = deps.strings.box;
  addItem(menu, box.createBox, "box", () => deps.actions.boxCommand("create"));

  if (deps.supportsBoxRuleSeeding) {
    addItem(menu, box.saveScopeAsBox, "package-plus", () =>
      deps.actions.boxCommand("save-scope-as-box"),
    );
    deps.actions.appendAddScopeSubmenu(menu);
  }

  menu.addSeparator();
  appendNavSectionHeaderItems(menu, deps, "boxes");
  return true;
}

function buildBoxItemMenu(menu: Menu, deps: NavMenuDeps, itemId: string): boolean {
  if (findCardBox(deps.boxes, itemId) === null) {
    return false;
  }

  const navMenu = deps.strings.view.navMenu;
  const box = deps.strings.box;
  const isActive = itemId === deps.activeBoxId;

  addItem(
    menu,
    isActive ? navMenu.exitThisBox : navMenu.openThisBox,
    isActive ? "log-out" : "box",
    () => deps.actions.boxCommand(isActive ? "exit" : "switch", itemId),
  );
  addItem(menu, box.drawTitle, "dices", () => deps.actions.boxCommand("draw-enter", itemId));
  addItem(menu, box.editQuery, "list-filter", () => deps.actions.boxCommand("edit-query", itemId));
  addItem(menu, box.configure, "settings-2", () => deps.actions.boxCommand("configure", itemId));

  if (deps.supportsBoxRuleSeeding) {
    addItem(menu, box.addScopeToThisBox, "list-plus", () =>
      deps.actions.boxCommand("add-scope-to-box", itemId),
    );
  }

  const excludedCount = deps.boxExcludedCount(itemId);
  if (excludedCount > 0) {
    addItem(menu, navMenu.restoreExcludedCards(excludedCount), "undo-2", () =>
      deps.actions.restoreBoxExcluded(itemId),
    );
  }

  appendFavoriteToggleItem(menu, deps, "box", itemId);
  deps.appendIconItems?.(menu);

  menu.addSeparator();
  addItem(menu, box.duplicate, "copy", () => deps.actions.boxCommand("duplicate", itemId));

  menu.addSeparator();
  addItem(menu, box.rename, "pencil", () => deps.actions.boxCommand("rename", itemId));
  addItem(menu, box.delete, "trash-2", () => deps.actions.boxCommand("delete", itemId));
  return true;
}

function buildFavoritesHeaderMenu(menu: Menu, deps: NavMenuDeps): boolean {
  addItem(
    menu,
    deps.strings.view.navMenu.clearFavorites,
    "star-off",
    () => deps.actions.clearFavorites(),
    (item) => {
      item.setDisabled(deps.favorites.length === 0);
    },
  );

  menu.addSeparator();
  appendNavSectionHeaderItems(menu, deps, "favorites");
  return true;
}

function getFavoritePosition(
  favorites: FavoriteEntry[],
  favorite: FavoriteEntry,
): { index: number; size: number } {
  const index = favorites.findIndex((entry) => entry.kind === favorite.kind && entry.ref === favorite.ref);
  return { index, size: favorites.length };
}

function buildFavoriteItemMenu(
  menu: Menu,
  payload: NavContextMenuPayload,
  deps: NavMenuDeps,
): boolean {
  const favorite = payload.favorite;
  if (!favorite) {
    return false;
  }

  const navMenu = deps.strings.view.navMenu;
  const { kind, ref } = favorite;
  const { index, size } = getFavoritePosition(deps.favorites, favorite);

  addItem(menu, navMenu.unfavorite, "star-off", () => deps.actions.toggleFavorite(kind, ref));
  addItem(
    menu,
    navMenu.moveFavoriteUp,
    "arrow-up",
    () => deps.actions.moveFavorite(kind, ref, -1),
    (item) => {
      item.setDisabled(index <= 0);
    },
  );
  addItem(
    menu,
    navMenu.moveFavoriteDown,
    "arrow-down",
    () => deps.actions.moveFavorite(kind, ref, 1),
    (item) => {
      item.setDisabled(index === -1 || index === size - 1);
    },
  );

  menu.addSeparator();

  if (kind === "folder") {
    if (ref === "") {
      buildRootFolderItemMenu(menu, deps);
      return true;
    }
    buildFolderItemMenu(menu, deps, ref);
    return true;
  }

  if (kind === "file") {
    deps.actions.cardMenu(menu, ref);
    return true;
  }

  if (kind === "tag") {
    buildTagItemMenu(menu, payload, deps, ref);
    return true;
  }

  buildBoxItemMenu(menu, deps, ref);
  return true;
}

/** Returns false when no items were added; the caller then skips showing the menu. */
export function buildNavContextMenu(
  menu: Menu,
  payload: NavContextMenuPayload,
  deps: NavMenuDeps,
): boolean {
  if (payload.section === "favorites") {
    return payload.scope === "header"
      ? buildFavoritesHeaderMenu(menu, deps)
      : buildFavoriteItemMenu(menu, payload, deps);
  }

  if (payload.section === "folders") {
    if (payload.scope === "header") {
      return buildFoldersHeaderMenu(menu, payload, deps);
    }
    if (typeof payload.itemId !== "string") {
      return false;
    }
    return payload.itemId === "/" || payload.itemId === ""
      ? buildRootFolderItemMenu(menu, deps)
      : buildFolderItemMenu(menu, deps, payload.itemId);
  }

  if (payload.section === "tags") {
    if (payload.scope === "header") {
      return buildTagsHeaderMenu(menu, payload, deps);
    }
    if (typeof payload.itemId !== "string") {
      return false;
    }
    return buildTagItemMenu(menu, payload, deps, payload.itemId);
  }

  if (payload.section === "properties") {
    if (payload.scope === "header") {
      return buildPropertiesHeaderMenu(menu, deps);
    }
    if (typeof payload.itemId !== "string") {
      return false;
    }
    return payload.value === undefined
      ? buildPropertyKeyMenu(menu, deps, payload.itemId)
      : buildPropertyValueMenu(menu, deps, payload.itemId, payload.value);
  }

  if (payload.section === "boxes") {
    if (payload.scope === "header") {
      return buildBoxesHeaderMenu(menu, deps);
    }
    return typeof payload.itemId === "string" ? buildBoxItemMenu(menu, deps, payload.itemId) : false;
  }

  if (payload.section === "templates") {
    if (payload.scope === "header") {
      deps.actions.appendTemplateHeaderMenu?.(menu);
      menu.addSeparator();
      appendNavSectionHeaderItems(menu, deps, "templates");
      return true;
    }
    if (typeof payload.itemId !== "string" || !deps.actions.appendTemplateMenu) return false;
    deps.actions.appendTemplateMenu(menu, payload.itemId);
    return true;
  }

  if (payload.section === "links") {
    if (payload.scope !== "header") return false;
    appendNavSectionHeaderItems(menu, deps, "links");
    return true;
  }

  return false;
}
