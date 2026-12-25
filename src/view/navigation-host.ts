import { Menu, type TFolder } from "obsidian";
import type { UiStrings } from "../i18n";
import type { PluginSettings } from "../settings";
import type { PropertyScalarRef } from "../property-filter-settings";
import type { PropertyFacet } from "./property-facets";
import type { NavigationMetadataSnapshot } from "../services/NavigationMetadataCatalog";
import { mergeNavigationPropertyFacets } from "./navigation-metadata";
import type { NavLayoutController } from "./controllers/NavLayoutController";
import type { NavigationIntent, NavigationTemplateSource } from "./navigation-model";
import type {
  BoxSummary,
  FavoriteRowModel,
  PanelGroup,
  PanelModel,
  PanelModelState,
  PanelProjectionState,
} from "./panel-model";
import { resolveCardFileKindFromPath } from "./file-kind";
import { isCurrentBoxId, isLinksScope, type CardScope } from "./scope";
import { resolveSourceCapabilities } from "./source-capabilities";
import { buildTagTree, resolveTagSelection } from "./tag-tree";
import type { FavoriteEntry, FolderTreeNode, NavContextMenuPayload } from "./types";
import { getMenuDom } from "./menu-dom";
import { buildNavContextMenu, resolveNavMenuDangerLabel, type NavMenuDeps } from "./nav-context-menu";
import { decorateCardContextMenu, isMouseEventLike } from "./menus/card-context-menu";

export function buildNavigationPanelState(input: {
  drawActive?: boolean;
  settings: PluginSettings;
  /** Desktop navigation follows the explicitly targeted stream. */
  browseFilter?: PluginSettings["filter"];
  includeSubfolders?: boolean;
  strings: UiStrings;
  scope: CardScope;
  selectedPath: string | null;
  folderTree: FolderTreeNode[];
  favorites: FavoriteRowModel[];
  boxSummaries: BoxSummary[];
  cardProjection: PanelProjectionState;
  navLayout: NavLayoutController;
  tooltipSide: "left" | "right";
  /** Immutable facet snapshot (WP-05 obtains it from PropertyController). */
  propertyFacets?: readonly PropertyFacet[];
  metadataCatalog?: NavigationMetadataSnapshot;
  navigationTags?: readonly string[];
  templates?: readonly NavigationTemplateSource[];
}): PanelModelState["nav"] {
  const { settings, strings, scope, navLayout } = input;
  const localNavigation = navLayout.getLocalNavigation?.();
  const sectionCollapsed = localNavigation?.sectionCollapsed ?? settings.sectionCollapsed;
  const filter = input.browseFilter ?? settings.filter;
  const includeSubfolders = input.includeSubfolders ?? settings.includeSubfolders;
  const projection = navLayout.project({
    iconDefaults: settings.iconDefaults, iconOverrides: settings.iconOverrides,
    scope,
    activeTags: filter.tags,
    selectedPath: input.selectedPath,
    favorites: input.favorites,
    folders: input.folderTree,
    tags: buildTagTree([...input.metadataCatalog?.tags ?? [], ...(input.navigationTags ?? input.cardProjection.availableTags), ...filter.tags]),
    boxes: input.boxSummaries,
    templates: input.templates ?? [],
    tagCounts: input.cardProjection.tagCounts,
    includeSubfolders,
    tagsDisabled: !resolveSourceCapabilities(scope, input.drawActive).browseTagFilter,
    propertiesDisabled: !resolveSourceCapabilities(scope, input.drawActive).browsePropertyFilter,
    sectionCollapsed,
    sectionOrder: settings.navSectionOrder,
    hiddenFolderPaths: settings.hiddenFolderPaths, hiddenTagPaths: settings.hiddenTagPaths, hiddenNavSections: settings.hiddenNavSections,
    sectionLabels: {
      favorites: { label: strings.toolbar.navPane.favoritesSection, emptyLabel: strings.toolbar.navPane.favoritesEmpty },
      folders: { label: strings.toolbar.navPane.foldersSection, emptyLabel: null },
      tags: { label: strings.toolbar.navPane.tagsSection, emptyLabel: null },
      properties: { label: strings.property.sectionLabel, emptyLabel: strings.property.sectionEmpty },
      boxes: { label: strings.toolbar.navPane.boxesSection, emptyLabel: strings.toolbar.navPane.boxesEmpty },
      templates: { label: strings.noteInput.templates, emptyLabel: strings.noteInput.templatesEmpty },
      links: { label: strings.links.sectionLabel, emptyLabel: null },
    },
    rootFolderLabel: strings.toolbar.folderMenu.rootFolder,
    linksLeafLabels: { backlinks: strings.links.directionBacklinks, outgoing: strings.links.directionOutgoing }, linksDisabled: !isLinksScope(scope) && (input.selectedPath === null || resolveCardFileKindFromPath(input.selectedPath) === null),
    properties: mergeNavigationPropertyFacets(input.propertyFacets ?? [], input.metadataCatalog, strings.property),
    propertyClauses: filter.properties,
  });
  return {
    folderTree: input.folderTree, favorites: input.favorites, boxSummaries: input.boxSummaries,
    paneWidth: localNavigation?.width ?? settings.navPaneWidth, layoutMode: navLayout.getLayoutMode(),
    visible: navLayout.getNavVisible(), sectionCollapsed,
    showItemCounts: settings.showNavItemCounts, tooltipSide: input.tooltipSide,
    propertyFilterCount: filter.properties.reduce((total, clause) => total + clause.values.length, 0),
    visibleGroupProperties: (input.propertyFacets ?? []).map(({ key, label }) => ({ key, label })),
    filterVisible: navLayout.getFilterVisible?.() ?? false,
    projection, query: navLayout.getQuery(), focusId: navLayout.getFocusId(),
    focusRequest: navLayout.getFocusRequest(),
    revealRequest: navLayout.getRevealRequest(),
  };
}

export interface LoadBoundaryHost {
  panelModel: PanelModel;
  publishGroups: (...groups: PanelGroup[]) => void;
  projectNav: (
    folderTree: FolderTreeNode[], favorites: FavoriteRowModel[],
    boxSummaries: BoxSummary[], cardProjection: PanelProjectionState,
  ) => PanelModelState["nav"];
  getSettings: () => PluginSettings;
  getScope: () => CardScope;
  getSelectedPath: () => string | null;
}

/** Load boundaries reproject navigation from published sources; only the view host rebuilds those sources. */
function reprojectNavigation(
  host: LoadBoundaryHost,
  favorites: FavoriteRowModel[] | null,
): PanelModelState["nav"] {
  const { nav, projection } = host.panelModel.getState();
  return host.projectNav(nav.folderTree, favorites ?? nav.favorites, nav.boxSummaries, projection);
}

export function publishLoadStart(host: LoadBoundaryHost, scopeChanged: boolean): void {
  host.panelModel.batch((state) => {
    const hasPreviousCards = state.cards.records.length > 0 || (state.cards.taskRecords?.length ?? 0) > 0;
    const groups: PanelGroup[] = [];
    if (!scopeChanged || !hasPreviousCards) groups.push("scope");
    groups.push("cards");
    // Search reset is internal load preparation. Keep the query represented by
    // the currently visible cards until their replacement commits.
    if (!hasPreviousCards) groups.push("search");
    groups.push("bulk");
    host.publishGroups(...groups);
    if (state.appearance.previewLines !== host.getSettings().previewLines) {
      host.publishGroups("appearance");
    }
    // Keep the last complete projection and nav rows mounted while the next
    // scope is loading. The prepared commit replaces them together.
  });
}

/** Publish the complete card scope and its dependent navigation in one batch. */
function publishLoadCommit(host: LoadBoundaryHost): void {
  host.panelModel.batch((state) => {
    host.publishGroups("scope", "cards", "search", "projection", "bulk");
    state.nav = reprojectNavigation(host, null);
  });
}

/** The prepared card list is complete and ready for one coherent panel publish. */
export function publishPreparedCards(host: LoadBoundaryHost): void {
  publishLoadCommit(host);
}

/** Compatibility callback; the current load path commits through publishPreparedCards. */
export function publishSettledScope(host: LoadBoundaryHost): void {
  publishLoadCommit(host);
}

export function isCurrentNavigationMenuTarget(input: {
  payload: NavContextMenuPayload;
  settings: PluginSettings;
  navLayout: NavLayoutController;
  resolveFolder: (path: string) => TFolder | null;
}): boolean {
  const { payload, settings } = input;
  if (payload.scope === "header") return payload.originId === `section:${payload.section}`;
  if (payload.section === "links") return payload.itemId === "backlinks" || payload.itemId === "outgoing";
  if (payload.section === "templates") {
    return typeof payload.itemId === "string" && settings.noteTemplates.some((template) => template.id === payload.itemId);
  }
  if (payload.section === "boxes") {
    return typeof payload.itemId === "string" && settings.boxes.some((box) => box.id === payload.itemId);
  }
  if (payload.section === "favorites") {
    return Boolean(payload.favorite) && settings.favorites.some(
      (entry) => entry.kind === payload.favorite?.kind && entry.ref === payload.favorite.ref,
    );
  }
  if (payload.section === "folders") {
    return typeof payload.itemId === "string" && input.resolveFolder(payload.itemId) !== null;
  }
  if (payload.section === "properties") {
    return typeof payload.itemId === "string" && input.navLayout.getProjection().rows.some((row) =>
      (row.kind === "property" || row.kind === "property-value")
      && row.id === payload.originId && row.propertyKey === payload.itemId);
  }
  return input.navLayout.getProjection().rows.some((row) =>
    row.id === payload.originId && row.kind === "tag" && row.tagPath === payload.itemId);
}

export function openNavigationContextMenu(input: {
  payload: NavContextMenuPayload;
  disposed: boolean;
  targetCurrent: boolean;
  deps: NavMenuDeps;
  restoreFocus: (originId: string) => void;
}): void {
  const { payload, deps } = input;
  const trigger = payload.trigger;
  const validTrigger = trigger?.kind === "pointer"
    ? isMouseEventLike(trigger.mouseEvent)
    : trigger?.kind === "position"
      && Number.isFinite(trigger.position?.x) && Number.isFinite(trigger.position?.y);
  if (input.disposed || !validTrigger || !input.targetCurrent) return;
  const menu = new Menu().setUseNativeMenu(false);
  let focusReturnId = payload.originId;
  const menuDeps: NavMenuDeps = {
    ...deps,
    appendIconItems: deps.appendIconMenu ? (target) => { deps.appendIconMenu?.(target, payload); } : undefined,
    actions: {
      ...deps.actions,
      revealActiveFileFolder: () => {
        const rowId = deps.actions.revealActiveFileFolder();
        if (rowId !== null) {
          focusReturnId = rowId;
          // Hosts may hide the menu either before or after invoking its action.
          input.restoreFocus(rowId);
        }
        return rowId;
      },
    },
  };
  const built = buildNavContextMenu(menu, payload, menuDeps);
  // Menus without a personalization group (links, templates, filter-less values) take icon items last.
  const iconItems = deps.appendIconMenu?.(menu, payload, { separatorBefore: built }) ?? false;
  if (!built && !iconItems) return;
  deps.appendTouchOrderMenu?.(menu, payload.originId);
  menu.onHide(() => { if (deps.shouldRestoreFocus?.() !== false) input.restoreFocus(focusReturnId); });
  if (trigger.kind === "pointer") menu.showAtMouseEvent(trigger.mouseEvent);
  else menu.showAtPosition(trigger.position);
  const menuDom = getMenuDom(menu);
  if (menuDom) decorateCardContextMenu(menuDom, resolveNavMenuDangerLabel(payload, deps));
}

export function routeNavigationIntent(input: {
  intent: NavigationIntent;
  navLayout: NavLayoutController;
  scope: CardScope;
  activeTags: readonly string[];
  selectFolder: (path: string) => void;
  switchBox: (boxId: string) => void;
  applyTagFilter: (tags: string[], additive: boolean) => void;
  activateFavorite: (favorite: FavoriteEntry) => void;
  /**
   * Property-value selection callback (WP-05 binds PropertyActions). Optional so
   * the pre-WP-05 host caller keeps compiling; absent means a no-op.
   */
  selectPropertyValue?: (propertyKey: string, ref: PropertyScalarRef, additive: boolean) => void;
  createFromTemplate?: (templateId: string) => void;
  templateCommand?: (command: "new") => void;
  openQuickInput?: (win: Window) => void;
  selectLinksDirection?: (direction: "backlinks" | "outgoing") => void;
  /** Shared menu/drop action re-resolves source and target after release. */
  moveFolder?: (sourcePath: string, targetFolderPath: string) => void;
  /** Manual favorites drag reorder; carries its own payload, no row lookup. */
  reorderFavorites?: (source: FavoriteEntry, target: FavoriteEntry, position: "before" | "after") => void;
}): void {
  const { intent, navLayout } = input;
  if (intent.type === "change-icon") return;
  if (intent.type === "quick-input") { if (!navLayout.isDisposed()) input.openQuickInput?.(intent.win); return; }
  if (intent.type === "template-command") { if (!navLayout.isDisposed()) input.templateCommand?.(intent.command); return; }
  if (intent.type === "filter-toggle") { navLayout.toggleFilter(); return; }
  if (intent.type === "toggle-all-navigation") { void navLayout.toggleAllNavigation(); return; }
  if (intent.type === "filter-show") { navLayout.showFilter(); return; }
  if (intent.type === "reorder-navigation-items") { void navLayout.reorderNavigationItems(intent.sourceId, intent.targetId, intent.position); return; }
  if (intent.type === "move-folder") { if (navLayout.isDisposed()) return; input.moveFolder?.(intent.sourcePath, intent.targetFolderPath); return; }
  if (intent.type === "reorder-folders") { void navLayout.reorderFolders(intent.sourcePath, intent.targetPath, intent.position); return; }
  if (intent.type === "drag-expand-navigation") { navLayout.expandForDrag(intent.rowId); return; }
  if (intent.type === "clear-navigation-drag") { navLayout.clearNavigationDrag(); return; }
  if (intent.type === "drag-expand-folder") { navLayout.expandFolderForDrag(intent.path); return; }
  if (intent.type === "clear-folder-drag") { navLayout.clearFolderDrag(); return; }
  if (intent.type === "query-update") { navLayout.updateQuery(intent.query); return; }
  if (intent.type === "query-clear") { navLayout.clearQuery(); return; }
  if (intent.type === "focus") { navLayout.setFocus(intent.rowId); return; }
  if (intent.type === "reveal-consumed") { navLayout.consumeReveal(intent.token); return; }
  if (intent.type === "focus-return-consumed") { navLayout.consumeFocusReturn(intent.token); return; }
  if (intent.type === "reorder-favorites") {
    input.reorderFavorites?.(intent.source, intent.target, intent.position);
    return;
  }
  if (intent.type === "toggle-section") {
    const section = navLayout.getProjection().rows.find(
      (row) => row.kind === "section" && row.section === intent.section,
    );
    if (section) void navLayout.setExpanded(section, !section.expanded);
    return;
  }
  const row = navLayout.getProjection().rows.find((candidate) => candidate.id === intent.rowId);
  if (!row) return;
  if (intent.type === "set-expanded") { void navLayout.setExpanded(row, intent.expanded); return; }
  if (row.disabled) return;
  if (row.kind === "section") { void navLayout.setExpanded(row, !row.expanded); return; }
  if (row.kind === "folder") { input.selectFolder(row.folderPath); return; }
  if (row.kind === "template") { input.createFromTemplate?.(row.templateId); return; }
  if (row.kind === "box") {
    if (!isCurrentBoxId(input.scope, row.boxId)) input.switchBox(row.boxId);
    return;
  }
  if (row.kind === "tag") {
    const additive = intent.mode === "additive";
    input.applyTagFilter(resolveTagSelection([...input.activeTags], row.tagPath, additive), additive);
    return;
  }
  if (row.kind === "property") { void navLayout.setExpanded(row, !row.expanded); return; }
  if (row.kind === "property-value") {
    input.selectPropertyValue?.(row.propertyKey, row.value, intent.mode === "additive");
    return;
  }
  if (row.kind === "links") { input.selectLinksDirection?.(row.direction); return; }
  if (row.kind === "favorite") {
    if (row.favorite.kind === "tag" && intent.mode === "additive") {
      input.applyTagFilter(resolveTagSelection([...input.activeTags], row.favorite.ref, true), true);
      return;
    }
    input.activateFavorite(row.favorite);
  }
}
