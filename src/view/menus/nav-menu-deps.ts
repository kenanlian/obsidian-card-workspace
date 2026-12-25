import { getBrowseFilter, getBrowseIncludeSubfolders } from "../stream-browse-state";
import { resolveNavigationSort } from "../../navigation-sorting";
import { hideNavigationEntry, setTagSourceIgnored } from "../actions/navigation-visibility-actions";
import type { NavMenuDeps } from "../nav-context-menu";
import { resolveFolderSortMode } from "../../folder-sibling-orders";
import { propertyScalarRefsEqual } from "../../property-filter-settings";

import { resolveSourceCapabilities } from "../source-capabilities";
import type { ViewContext } from "../view-context";
import type { ViewModules } from "../view-modules";

export interface NavMenuDepsHost {
  context: ViewContext;
  modules: ViewModules;
  onIncludeSubfoldersChange: (detail: { value?: unknown }) => Promise<void>;
}

/** Binds the nav context menu's action table to the view's controllers and actions. */
export function buildNavMenuDeps(deps: NavMenuDepsHost): NavMenuDeps {
  const settings = deps.context.getSettings();
  const filter = getBrowseFilter(deps.context);
  const includeSubfolders = getBrowseIncludeSubfolders(deps.context);
  const capabilities = resolveSourceCapabilities(deps.context.store.getScope());
  return {
    strings: deps.context.getUiStrings(),
    appendTouchOrderMenu: (menu, originId) => {
      if ((deps.context.runtimePlatform?.device ?? "desktop") === "desktop") return;
      const rows = deps.modules.navLayout.getProjection().rows, row = rows.find(item => item.id === originId);
      if (!row || !["folder", "tag", "property", "property-value", "box"].includes(row.kind) || row.disabled) return;
      const siblings = rows.filter(item => item.kind === row.kind && item.parentId === row.parentId);
      const index = siblings.indexOf(row);
      menu.addSeparator();
      for (const delta of [-1, 1] as const) {
        const target = siblings[index + delta];
        const strings = deps.context.getUiStrings().mobile;
        menu.addItem(item => item.setTitle(delta < 0 ? strings.moveEarlier : strings.moveLater)
          .setIcon(delta < 0 ? "arrow-up" : "arrow-down").setDisabled(!target).onClick(() => {
            if (!target) return;
            const position = delta < 0 ? "before" : "after";
            if (row.kind === "folder" && target.kind === "folder") void deps.modules.navLayout.reorderFolders(row.folderPath, target.folderPath, position);
            else if (row.kind === "box" && target.kind === "box") {
              const boxes = [...deps.context.getSettings().boxes], from = boxes.findIndex(box => box.id === row.boxId), to = boxes.findIndex(box => box.id === target.boxId);
              if (from < 0 || to < 0) return;
              const [box] = boxes.splice(from, 1); boxes.splice(to, 0, box); void deps.context.saveSettings({ boxes });
            } else void deps.modules.navLayout.reorderNavigationItems(row.id, target.id, position);
          }));
      }
    },
    browseTagFilter: capabilities.browseTagFilter,
    browsePropertyFilter: capabilities.browsePropertyFilter,
    supportsIncludeSubfolders: capabilities.supportsIncludeSubfolders,
    supportsBoxRuleSeeding: capabilities.supportsBoxRuleSeeding,
    includeSubfolders,
    activeFilterTags: filter.tags,
    propertyFilterCount: filter.properties.reduce((total, clause) => total + clause.values.length, 0),
    isPropertyValueActive: (key, ref) =>
      filter.properties.some(
        (clause) => clause.key === key && clause.values.some((value) => propertyScalarRefsEqual(value, ref)),
      ),
    canRevealInSystemExplorer: deps.context.runtimePlatform?.capabilities.systemFileManager ?? false,
    canResolveSystemPath: deps.context.runtimePlatform?.capabilities.systemPath ?? false,
    hasActiveFile: deps.context.getApp().workspace.getActiveFile() !== null,
    favorites: settings.favorites ?? [],
    boxes: settings.boxes ?? [],
    activeBoxId: deps.modules.boxActions.getActiveBox()?.id ?? null,
    boxExcludedCount: (boxId) => deps.modules.boxActions.getBoxExcludedCount(boxId),
    sectionCollapsed: deps.modules.navLayout.getLocalNavigation?.()?.sectionCollapsed ?? settings.sectionCollapsed,
    sectionOrder: settings.navSectionOrder,
    ignoredTagSourceFolders: settings.ignoredTagSourceFolders,
    hiddenSections: deps.modules.navLayout.getHiddenSectionsForMove(),
    folderSortMode: (parent) => resolveFolderSortMode(settings.folderSiblingOrders, parent, settings.folderDescendingNameSorts),
    navigationSortMode: (target) => resolveNavigationSort(settings.navigationSorting, target).mode,
    hasExpandedFolders: deps.modules.navLayout.hasExpandedRows("folder"),
    hasExpandedTags: deps.modules.navLayout.hasExpandedRows("tag"),
    hasExpandedProperties: deps.modules.navLayout.hasExpandedRows("property"),
    tagExpansion: (tag) => deps.modules.navLayout.getTagExpansion(tag),
    expansionActions: {
      toggleAllFolders: () => { void deps.modules.navLayout.toggleAll("folder"); },
      toggleAllTags: () => { void deps.modules.navLayout.toggleAll("tag"); },
      toggleAllProperties: () => { void deps.modules.navLayout.toggleAll("property"); },
      toggleTag: (tag) => { void deps.modules.navLayout.toggleById(`tag:${tag}`); },
    },
    actions: {
      appendTemplateMenu: (menu, id) => deps.modules.templateActions.appendMenu(menu, id),
      appendTemplateHeaderMenu: (menu) => deps.modules.templateActions.appendHeaderMenu(menu),
      revealActiveFileFolder: () => deps.modules.navLayout.revealActiveFileFolder(),
      setTagSourceIgnored: (path, ignored) => { void setTagSourceIgnored(deps.context, path, ignored); },
      hideFolder: (path) => { void hideNavigationEntry(deps.context, "hiddenFolderPaths", path); },
      hideTag: (path) => { void hideNavigationEntry(deps.context, "hiddenTagPaths", path); },
      hideSection: (section) => { void hideNavigationEntry(deps.context, "hiddenNavSections", section); },
      createNote: (folderUiPath) => {
        void deps.modules.folderActions.createFromFolderTree(folderUiPath, "note");
      },
      createFolder: (folderUiPath) => {
        void deps.modules.folderActions.createFromFolderTree(folderUiPath, "folder");
      },
      createCanvas: (folderUiPath) => {
        void deps.modules.folderActions.createFromFolderTree(folderUiPath, "canvas");
      },
      createExcalidraw: (folderUiPath) => {
        void deps.modules.folderActions.createFromFolderTree(folderUiPath, "excalidraw");
      },
      createBase: (folderUiPath) => {
        void deps.modules.folderActions.createFromFolderTree(folderUiPath, "base");
      },
      duplicateFolder: (folderUiPath) => {
        void deps.modules.folderActions.duplicateFolder(folderUiPath);
      },
      sortFolderNameOrder: (parent, direction) => { void deps.modules.navLayout.sortFolderNameOrder(parent, direction); },
      sortNavigationItems: (target, mode) => { void deps.modules.navLayout.sortNavigationItems(target, mode); },
      moveFolder: (folderUiPath) => {
        deps.modules.folderActions.openMoveFolderPickerForFolder(folderUiPath);
      },
      renameFolder: (folderUiPath) => {
        deps.modules.folderActions.openRenameFolderModal(folderUiPath);
      },
      deleteFolder: (folderUiPath) => {
        void deps.modules.folderActions.deleteFolder(folderUiPath);
      },
      findInFolder: (folderUiPath) => {
        void deps.modules.folderActions.findInFolder(folderUiPath);
      },
      copyPath: (ref, mode) => {
        void deps.modules.favoriteActions.copyFavoritePath(ref, mode);
      },
      revealInSystemExplorer: (ref) => {
        void deps.modules.favoriteActions.revealInSystemExplorer(ref);
      },
      toggleIncludeSubfolders: () => {
        void deps.onIncludeSubfoldersChange({ value: !includeSubfolders });
      },
      toggleSection: (section) => {
        void deps.modules.navLayout.onToggleNavSection(section);
      },
      moveSection: (section, delta) => {
        void deps.modules.navLayout.onMoveNavSection(section, delta);
      },
      addTagToFilter: (tag) => {
        void deps.modules.tagActions.addTagToFilter(tag);
      },
      removeTagFromFilter: (tag) => {
        void deps.modules.tagActions.removeTagFromFilter(tag);
      },
      filterByOnlyTag: (tag) => {
        void deps.modules.tagActions.filterByOnlyTag(tag);
      },
      clearTagFilter: () => {
        void deps.modules.tagActions.clearTagFilter();
      },
      createNoteWithTag: (tag) => {
        void deps.modules.tagActions.createNoteWithTag(tag);
      },
      copyTag: (tag) => {
        void deps.modules.tagActions.copyTag(tag);
      },
      renameTag: (tag) => {
        deps.modules.tagManageActions.openRenameTagModal(tag);
      },
      deleteTag: (tag) => {
        void deps.modules.tagManageActions.requestDeleteTag(tag);
      },
      boxCommand: (command, boxId) => {
        deps.modules.boxActions.handleBoxCommand({ command, boxId });
      },
      appendAddScopeSubmenu: (menu) => {
        deps.modules.boxActions.appendAddScopeToBoxMenu(menu);
      },
      restoreBoxExcluded: (boxId) => {
        void deps.modules.boxActions.restoreBoxExcluded(boxId);
      },
      toggleFavorite: (kind, ref) => {
        void deps.modules.favoriteActions.toggleFavoriteEntry(kind, ref);
      },
      moveFavorite: (kind, ref, delta) => {
        void deps.modules.favoriteActions.moveFavoriteEntry(kind, ref, delta);
      },
      clearFavorites: () => {
        void deps.modules.favoriteActions.clearFavorites();
      },
      cardMenu: (menu, notePath) => {
        deps.modules.cardMenu.addItems(menu, notePath);
      },
      chooseVisibleProperties: () => {
        deps.modules.propertyActions.chooseVisibleProperties();
      },
      clearPropertyFilters: () => {
        void deps.modules.propertyActions.clearPropertyFilters();
      },
      hideProperty: (key) => {
        void deps.modules.propertyActions.hideProperty(key);
      },
      togglePropertyValue: (key, ref) => {
        void deps.modules.propertyActions.applyValueFilter(key, ref, true);
      },
      filterByOnlyPropertyValue: (key, ref) => {
        void deps.modules.propertyActions.filterByOnlyValue(key, ref);
      },
    },
  };
}
