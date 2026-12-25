import type { LeafPreviewResources } from "./leaf-preview-resources";
import { queryRelative } from "../query";
import { getStreamViewConfig, getBrowseFilter } from "./stream-browse-state";
import { QueryController } from "./controllers/QueryController";
import { BoxDrawController } from "./controllers/BoxDrawController";
import { TaskFilterController } from "./controllers/TaskFilterController";
import { TimeGroupController } from "./controllers/TimeGroupController";
import { CardDropActions } from "./actions/card-drop-actions";
import { IconActions } from "./actions/icon-actions";
import { CardBackgroundActions } from "./actions/card-background-actions";
import { TemplateActions } from "./actions/template-actions";
import { ScopeNoteActions } from "./actions/scope-note-actions";
import { normalizeGroupSpec, type GroupSpec } from "../card-grouping-settings";
import type { SearchService, SearchServiceSnapshot } from "../search";
import type { OpenDestination, SortDirection, LinksSortField } from "../settings";
import { ArrangementActions } from "./actions/arrangement-actions";
import { TaskActions, type TaskWriter } from "./actions/task-actions";
import type { CardOpenLocation } from "./link-card-location";
import { BoxActions } from "./actions/box-actions";
import { createFavoriteActions, type FavoriteActions } from "./actions/favorite-actions";
import { FileActions } from "./actions/file-actions";
import { FolderActions } from "./actions/folder-actions";
import { LinksActions } from "./actions/links-actions";
import { MergeActions } from "./actions/merge-actions";
import { createPropertyActions, type PropertyActions } from "./actions/property-actions";
import { BulkPropertyActions } from "./actions/bulk-property-actions";
import { TagActions } from "./actions/tag-actions";
import { TagManagementActions } from "./actions/tag-manage-actions";
import { BulkController } from "./controllers/BulkController";
import { GroupCollapseController, taskGroupCollapseSpec } from "./controllers/GroupCollapseController";
import { TaskViewController } from "./controllers/TaskViewController";
import { normalizeTaskGroupSpec, type TaskGroupSpec } from "../task-view-settings";
import type { TaskIndexReader } from "../tasks";
import { CardImageController } from "./controllers/CardImageController";
import { CardHoverPreviewController } from "./controllers/CardHoverPreviewController";
import type { ThumbnailService } from "../images/ThumbnailService";
import { HydrationController } from "./controllers/HydrationController";
import { MetadataImpactController, type MetadataImpactBatch } from "./controllers/MetadataImpactController";
import { NavLayoutController } from "./controllers/NavLayoutController";
import { ProjectionController } from "./controllers/ProjectionController";
import { PropertyController } from "./controllers/PropertyController";
import { ScopeController } from "./controllers/ScopeController";
import { SearchController, type SearchControllerDeps } from "./controllers/SearchController";
import { CardContextMenu, isMouseEventLike } from "./menus/card-context-menu";
import { resolveSourceCapabilities } from "./source-capabilities";
import { collectSupportedFiles, rewritePathAfterRename } from "./scope-files";
import type { SelectionResult } from "./types";
import type { ViewContext } from "./view-context";

/**
 * The view-level capabilities the modules call back into. Everything here is a
 * function so `createViewModules` can run before the view finishes constructing.
 */
export interface ViewModuleHost {
  getIconAnchor?: () => HTMLElement;
  needsTagSources?: () => boolean;
  onScopeCommitted?: (scope: import("./scope").CardScope, recordHistory: boolean) => void;
  appendMobileInsertMenu?: (menu: import("obsidian").Menu, path: string) => void;
  flushSettings?: () => Promise<void>;
  openTemplateNote?: (path: string, selectTitle?: boolean) => Promise<void>;
  runTemplateOperation?: (work: () => Promise<boolean>) => Promise<boolean>;
  getThumbnailService?: () => { service: ThumbnailService; vault: string } | null;
  effectiveSortAndPins: () => { sortField: LinksSortField; sortDirection: SortDirection; pinnedPaths: string[] };
  getDisplayFolderPath: () => string;
  getTooltipSide: () => "left" | "right";
  openCardWithDestination: (path: string, destination: OpenDestination) => void;
  selectFolderFromNav: (path: string) => Promise<void>;
  moveScopeToFolder: (path: string) => Promise<SelectionResult>;
  bumpSearchFocusToken: () => void;
  publishAll: () => void;
  publishSearch: () => void;
  publishSelection: () => void;
  publishHydration: () => void;
  publishLoadStart: (scopeChanged: boolean) => void;
  publishPreparedCards?: (fileTypesChanged?: boolean) => void;
  publishSettledScope?: () => void;
  publishLoadCommit?: () => void;
  publishGroups: ViewContext["publishGroups"];
  /** One coherent metadata publication; nav derives from the exact fresh projection snapshot. */
  publishImpactBatch: (batch: MetadataImpactBatch) => void;
  openNoteFromCard: (path: string, destination?: OpenDestination) => Promise<void>;
  createNoteInFolder: (folderPath: string, tags: string[], properties?: Record<string, string | number | boolean>, boxId?: string) => Promise<void>;
  getSearchService: () => SearchService | null;
  getSearchSnapshot: () => SearchServiceSnapshot | null;
  subscribeSearchSnapshots: (listener: (snapshot: SearchServiceSnapshot) => void) => () => void;
  /** Plugin-level task index; absent hosts project an empty task stream. */
  getTaskIndex?: () => TaskIndexReader | null;
  /** Plugin-level task writer; absent hosts ignore task write intents. */
  getTaskWriteService?: () => TaskWriter | null;
  /** Opens a task's note, optionally at a validated line location. */
  openTaskNote?: (path: string, destination?: OpenDestination, location?: CardOpenLocation) => Promise<void>;
}

export interface ViewModules {
  queryEditor: QueryController;
  boxDraw: BoxDrawController;
  timeGroup: TimeGroupController;
  cardDropActions: CardDropActions;
  iconActions: IconActions;
  projection: ProjectionController;
  groupCollapse: GroupCollapseController;
  taskView: TaskViewController;
  taskFilters: TaskFilterController;
  hydration: HydrationController;
  images: CardImageController;
  hoverPreview: CardHoverPreviewController;
  metadataImpact: MetadataImpactController;
  search: SearchController;
  bulk: BulkController;
  navLayout: NavLayoutController;
  property: PropertyController;
  propertyActions: PropertyActions;
  scopeController: ScopeController;
  fileActions: FileActions;
  scopeNoteActions: ScopeNoteActions;
  templateActions: TemplateActions;
  folderActions: FolderActions;
  boxActions: BoxActions;
  tagActions: TagActions;
  bulkPropertyActions: BulkPropertyActions;
  cardBackgroundActions: CardBackgroundActions;
  tagManageActions: TagManagementActions;
  favoriteActions: FavoriteActions;
  linksActions: LinksActions;
  mergeActions: MergeActions;
  cardMenu: CardContextMenu;
  arrangementActions: ArrangementActions;
  taskActions: TaskActions;
}

/**
 * Construction-time smoke gate: a callback that closes over a module declared
 * later throws if a constructor invokes it before assembly finishes (C8).
 */
export function createModuleConstructionGate(): {
  guard<Args extends unknown[], Result>(name: string, fn: (...args: Args) => Result): (...args: Args) => Result;
  markAssembled(): void;
} {
  let assembled = false;
  return {
    guard<Args extends unknown[], Result>(name: string, fn: (...args: Args) => Result): (...args: Args) => Result {
      return (...args: Args) => {
        if (!assembled) {
          throw new Error(`Uninitialized module callback invoked during construction: ${name}`);
        }
        return fn(...args);
      };
    },
    markAssembled() {
      assembled = true;
    },
  };
}

/** Builds and cross-wires every controller and action module for one view. */
export interface ViewModuleDependencies {
  /** One navigation controller may be shared by every desktop stream in a leaf. */
  navLayout?: NavLayoutController;
  previewResources?: LeafPreviewResources;
  initialSearchOptions?: SearchControllerDeps["initialSearchOptions"];
}

export function createViewModules(context: ViewContext, host: ViewModuleHost, deps: ViewModuleDependencies = {}): ViewModules {
  const iconActions = new IconActions(context, host.flushSettings ?? (() => Promise.resolve()), () => host.getIconAnchor?.() ?? document.body);
  // Controllers are constructed before actions because actions reach into them
  // for scope loads and selection; every dependency is a function, so the
  // declaration order below does not have to match the call order at runtime.
  // Normalized rather than read straight through: settings supplied by older
  // persisted data (or by a partial test double) may carry no group spec.
  const gate = createModuleConstructionGate();
  const resolveGroupSpec = (): GroupSpec =>
    normalizeGroupSpec(getStreamViewConfig(context).group);
  const viewMode = () => context.browse?.get().viewMode ?? context.getSettings().defaultView;
  const isTaskMode = (): boolean => viewMode() === "tasks";
  const resolveTaskGroupSpec = (): TaskGroupSpec =>
    normalizeTaskGroupSpec(getStreamViewConfig(context).taskGroup);
  const groupCollapse: GroupCollapseController = new GroupCollapseController();
  const hoverPreview = new CardHoverPreviewController(() => context.getSettings());
  const property: PropertyController = new PropertyController({
    context,
    getLoadKey: gate.guard("scopeController.getLoadKey", () => scopeController.getLoadKey()),
  });
  const projection: ProjectionController = new ProjectionController({
    needsTagSources: host.needsTagSources,
    onTaskSnapshotChange: () => taskFilters.invalidateMenu(),
    context,
    getSearchInput: gate.guard("search.buildPipelineSearchInput", () => search.buildPipelineSearchInput()),
    getEffectivePinnedPaths: () => host.effectiveSortAndPins().pinnedPaths,
    getLoadKey: gate.guard("scopeController.getLoadKey", () => scopeController.getLoadKey()),
    getGroupConfig: resolveGroupSpec,
    getCollapsedGroupKeys: () =>
      groupCollapse.getCollapsedKeys(context.store.getScope(), resolveGroupSpec()),
    syncTaskView: gate.guard("taskView.sync", () => { search.syncViewMode(); taskView.sync(); }),
    getTaskStatus: gate.guard("taskView.getStatus", () => taskView.getStatus()),
    getTaskEntry: gate.guard("taskView.getEntry", (path) => taskView.getEntry(path)),
    getTaskQuery: gate.guard("search.getCommittedQuery", () => search.getCommittedQuery()),
    getTaskCollapsedGroupKeys: () =>
      groupCollapse.getCollapsedKeys(context.store.getScope(), taskGroupCollapseSpec(resolveTaskGroupSpec())),
  });
  const hydration: HydrationController = new HydrationController({
    resources: deps.previewResources,
    context,
    isLoading: gate.guard("scopeController.isLoading", () => scopeController.isLoading()),
    getActiveSelectionVersion: gate.guard("scopeController.getActiveSelectionVersion", () => scopeController.getActiveSelectionVersion()),
    getCommittedQuery: gate.guard("search.getCommittedQuery", () => search.getCommittedQuery()),
    getSearchContentRevision: gate.guard("search.getContentRevision", () => search.getContentRevision()),
    isCommittedQueryCurrent: gate.guard("search.isCommittedQueryCurrent", () => search.isCommittedQueryCurrent()),
    getMatchFields: gate.guard("search.getMatchFields", (path) => search.getMatchFields(path)),
  });
  const images = new CardImageController({ context,
    requestDiagramPreview: (path) => hydration.requestDiagramPreview(path),
    getDiagramFingerprint: (path) => hydration.getDiagramFingerprint(path), getService: () => host.getThumbnailService?.() ?? null,
    isLoading: gate.guard("scopeController.isLoading", () => scopeController.isLoading()) });
  const search: SearchController = new SearchController({
    context,
    initialSearchOptions: deps.initialSearchOptions,
    getSearchService: () => host.getSearchService(),
    getSearchSnapshot: () => host.getSearchSnapshot(),
    subscribeSearchSnapshots: (listener) => host.subscribeSearchSnapshots(listener),
    publishSearchProjection: () => host.publishSearch(),
    prepareSearchProjection: (query, result, revision, isCurrent) => {
      const getCards = () => projection.previewSearchCards({
        query, execution: result.execution, orderedPaths: result.orderedPaths ?? [],
        sort: search.getSort(), matchCountsByPath: result.matchCountsByPath,
      });
      return hydration.prepareSearchProjection(getCards(),
        { query, revision, matchFieldsByPath: result.matchFieldsByPath ?? {}, isCurrent, getCards });
    },
    isScopeSettled: gate.guard("scopeController.isScopeSettled", () => scopeController.isScopeSettled()),
    isTaskMode,
    isQueryMode: () => viewMode() === "query",
  });
  const bulk: BulkController = new BulkController({
    context,
    isBulkAvailable: () => getStreamViewConfig(context).viewMode === "cards",
    getOrderedVisiblePaths: () => projection.getOrderedVisiblePaths(),
    resolveLiveMarkdownFile: gate.guard(
      "fileActions.resolveLiveMarkdownFile",
      (path) => fileActions.resolveLiveMarkdownFile(path),
    ),
    publishSelection: () => {
      host.publishSelection();
    },
    openNote: (path) => {
      void host.openNoteFromCard(path);
    },
  });
  const taskView: TaskViewController = new TaskViewController({
    context,
    getTaskIndex: () => host.getTaskIndex?.() ?? null,
    isScopeSettled: gate.guard("scopeController.isScopeSettled", () => scopeController.isScopeSettled()),
    onStreamModeChanged: (mode) => {
      search.syncViewMode();
      if (mode === "tasks") { boxDraw.sync(); bulk.exitBulkMode(); }
    },
    reproject: () => {
      projection.reprojectCards();
      bulk.reconcileToVisibleCards();
    },
    publish: () => host.publishGroups("cards", "projection", "scope"),
  });
  const navLayout: NavLayoutController = deps.navLayout ?? new NavLayoutController({
    context,
    onNavCountsInvalidated: gate.guard("boxActions.invalidateCache", () => {
      boxActions.invalidateCache();
      projection.invalidateVaultCaches();
      property.invalidateVault();
    }),
    getTooltipSide: () => host.getTooltipSide(),
  });
  const scopeController: ScopeController = new ScopeController({
    context, onScopeCommitted: host.onScopeCommitted,
    collectBoxFiles: gate.guard("boxActions.collectBoxFilesById", (boxId) =>
      boxActions.collectBoxFilesById(boxId),
    ),
    isPathInBox: gate.guard("boxActions.isPathInBox", (path, boxId) =>
      boxActions.isPathInBox(path, boxId),
    ),
    deriveVisibleCardsFrom: (cards) => projection.deriveVisibleCardsFrom(cards),
    projectVisibleCards: () => projection.reprojectCards(),
    getBulkSelection: () => ({
      selectedPaths: bulk.getSelectedPaths(),
      anchorPath: bulk.getAnchorPath(),
    }),
    setBulkSelection: (state) => {
      bulk.setSelectedPaths(state.selectedPaths);
      bulk.setAnchorPath(state.anchorPath);
    },
    clearBulkSelection: () => bulk.clearSelectionState(),
    hasPendingHydration: (path) => hydration.hasPending(path),
    deletePendingHydration: (path) => hydration.deletePending(path),
    resetHydrationForLoad: () => { hydration.resetForLoad(); images.beginLoad(); },
    prepareRecordsFromCache: (records, scope) => hydration.prepareRecordsFromCache(records, scope),
    invalidateForVaultMutation: (event) => hydration.invalidateForVaultMutation(event),
    hydrateStartupCardPaths: (paths, token) =>
      hydration.hydrateStartupCardPaths(paths, token),
    scheduleHydrationPath: (path) => hydration.schedulePath(path),
    resetSearchForLoad: () => { search.resetForLoad(); },
    refreshSearchProjection: () => { void search.refreshProjection({ allowUnsettled: true }); },
    getBrowseQuery: () => search.getQuery(),
    scheduleNavCountRefresh: () => navLayout.scheduleNavCountRefresh(),
    refreshFolderTreeState: () => { navLayout.refreshFolderTreeState(); },
    scheduleFolderTreeRefresh: () => navLayout.scheduleFolderTreeRefresh(),
    publishLoadStart: (scopeChanged) => host.publishLoadStart(scopeChanged),
    publishPreparedCards: () => {
      boxDraw.reconcile();
      const fileTypesChanged = navLayout.prepareFileVisibility();
      bulk.reconcileToVisibleCards();
      if (host.publishPreparedCards) host.publishPreparedCards(fileTypesChanged);
      else host.publishLoadCommit?.();
    },
    publishSettledScope: () => (host.publishSettledScope ?? host.publishLoadCommit)?.(),
    startupCardCount: hydration.startupCardCount,
  });

  const templateActions = new TemplateActions({
    app: context.getApp(), getSettings: () => context.getSettings(), saveSettings: async (patch) => {
      await context.saveSettings(patch); await host.flushSettings?.();
    },
    openNote: (path, selectTitle) => host.openTemplateNote?.(path, selectTitle) ?? host.openNoteFromCard(path, "new-tab"), notify: (message) => context.notify(message),
    runOperation: host.runTemplateOperation,
    getStrings: () => context.getUiStrings(),
  });
  const scopeNoteActions = new ScopeNoteActions({ context, createNote: host.createNoteInFolder });
  const fileActions: FileActions = new FileActions({
    context,
    buildSiblingPath: gate.guard("folderActions.buildSiblingPath", (parentPath, fileName) =>
      folderActions.buildSiblingPath(parentPath, fileName),
    ),
  });
  const folderActions: FolderActions = new FolderActions({
    context,
    getScope: () => context.store.getScope(),
    getActiveSelectionVersion: () => scopeController.getActiveSelectionVersion(),
    selectFolderFromNav: (path) => host.selectFolderFromNav(path),
    moveScopeToFolder: (path) => host.moveScopeToFolder(path),
    resetSearchQuery: () => {
      search.resetQuery();
    },
    bumpSearchFocusToken: () => {
      host.bumpSearchFocusToken();
    },
    refreshFolderTreeState: () => {
      navLayout.refreshFolderTreeState();
    },
    rewritePathAfterRename,
    requestDestructiveConfirmation: gate.guard(
      "mergeActions.requestDestructiveConfirmation",
      (options) => mergeActions.requestDestructiveConfirmation(options),
    ),
    createNoteInFolder: (folderPath, tags) => host.createNoteInFolder(folderPath, tags),
    openNoteFromCard: (path, destination) => host.openNoteFromCard(path, destination),
  });
  const boxActions: BoxActions = new BoxActions({
    context,
    drawCommand: command => command === "draw-retry" ? boxDraw.retrySave() : command === "draw-enter" ? boxDraw.enter() : command === "draw-next" ? boxDraw.next() : command === "draw-exit" ? Promise.resolve(boxDraw.exit()) : boxDraw.toggle(),
    resetDraw: id => boxDraw.reset(id),
    getSelectedPaths: () => bulk.getSelectedPaths(),
    getOrderedVisiblePaths: () => projection.getOrderedVisiblePaths(),
    isMouseEventLike,
    openBoxQuery: () => { void arrangementActions.setViewMode("query"); },
    collectSupportedFiles: (folderPath, includeSubfolders) =>
      collectSupportedFiles(context.getApp(), folderPath, includeSubfolders, context.getSettings().fileVisibility),
    createProgrammaticSelectionRequest: (scope, forceRefresh) =>
      scopeController.createProgrammaticSelectionRequest(scope, forceRefresh),
    handleScopeSelection: (request) => scopeController.handleScopeSelection(request),
    moveScopeToFolder: (path) => host.moveScopeToFolder(path),
    returnToCardsViewIfSinglePane: () => {
      navLayout.returnToCardsViewIfSinglePane();
    },
  });
  const boxDraw = new BoxDrawController(context, {
    pool: () => context.store.getBaseCards().map(card => card.path), query: () => search.getQuery(),
    reproject: () => { projection.reprojectCards(); bulk.reconcileToVisibleCards(); },
  });
  const cardBackgroundActions = new CardBackgroundActions(context);
  const bulkPropertyActions = new BulkPropertyActions({
    context,
    resolveLiveMarkdownFile: (path) => fileActions.resolveLiveMarkdownFile(path),
    isBulkMode: () => bulk.isBulkMode(),
    resolveSelectedLiveMarkdownFilesInOrder: () => bulk.resolveSelectedLiveMarkdownFilesInOrder(),
    reconcileSelectionToOrderedPaths: (paths) => bulk.reconcileSelectionToOrderedPaths(paths),
  });
  const tagActions: TagActions = new TagActions({
    context,
    resolveLiveMarkdownFile: (path) => fileActions.resolveLiveMarkdownFile(path),
    isBulkMode: () => bulk.isBulkMode(),
    getSelectedPaths: () => bulk.getSelectedPaths(),
    resolveSelectedLiveMarkdownFilesInOrder: () =>
      bulk.resolveSelectedLiveMarkdownFilesInOrder(),
    reconcileSelectionToOrderedPaths: (paths) => {
      bulk.reconcileSelectionToOrderedPaths(paths);
    },
    deriveAvailableTags: () => projection.deriveAvailableTags(),
    browseTagFilterEnabled: () => resolveSourceCapabilities(context.store.getScope(), context.store.getDrawPaths() !== null).browseTagFilter,
    getDisplayFolderPath: () => host.getDisplayFolderPath(),
    createNoteIn: (folderUiPath, tags) => folderActions.createNoteIn(folderUiPath, tags),
    returnToCardsViewIfSinglePane: () => {
      navLayout.returnToCardsViewIfSinglePane();
    },
  });
  const tagManageActions: TagManagementActions = new TagManagementActions({
    context,
    requestDestructiveConfirmation: gate.guard(
      "mergeActions.requestDestructiveConfirmation",
      (options) => mergeActions.requestDestructiveConfirmation(options),
    ),
  });
  const propertyActions: PropertyActions = createPropertyActions({
    context,
    getApp: () => context.getApp(),
    getSettings: () => context.getSettings(),
    saveSettings: (patch) => context.saveSettings(patch),
    collectPropertyInventory: () => property.collectPropertyInventory(),
    getStrings: () => context.getUiStrings(),
    browsePropertyFilterEnabled: () => resolveSourceCapabilities(context.store.getScope(), context.store.getDrawPaths() !== null).browsePropertyFilter,
  });
  const mergeActions: MergeActions = new MergeActions({
    context,
    getBulkMode: () => bulk.isBulkMode(),
    getSelectedPaths: () => bulk.getSelectedPaths(),
    setSelectedPaths: (paths) => {
      bulk.setSelectedPaths(paths);
    },
    setBulkAnchorPath: (path) => {
      bulk.setAnchorPath(path);
    },
    publishSelection: () => {
      host.publishSelection();
    },
    reconcileSelectionToOrderedPaths: (paths) => {
      bulk.reconcileSelectionToOrderedPaths(paths);
    },
    resolveSelectedLiveFilesInOrder: () => bulk.resolveSelectedLiveFilesInOrder(),
  });
  const favoriteActions = createFavoriteActions({
    context, boxActions, navLayout, folderActions, host, projection, tagActions,
    requestDestructiveConfirmation: (options) => mergeActions.requestDestructiveConfirmation(options),
  });
  const linksActions = new LinksActions({
    context,
    createProgrammaticSelectionRequest: (scope, forceRefresh) =>
      scopeController.createProgrammaticSelectionRequest(scope, forceRefresh),
    handleScopeSelection: (request) => scopeController.handleScopeSelection(request),
    openCreateBoxModalWithPaths: (paths) => boxActions.openCreateBoxModalWithPaths(paths),
  });
  const cardMenu: CardContextMenu = new CardContextMenu({
    context,
    appendMobileActions: (menu, path) => {
      if ((context.runtimePlatform?.device ?? "desktop") === "desktop") return;
      host.appendMobileInsertMenu?.(menu, path);
      menu.addSeparator();
      menu.addItem(item => item.setTitle(context.getUiStrings().mobile.bulkSelect).setIcon("list-checks").onClick(() => {
        if (!bulk.isBulkMode()) bulk.toggleBulkMode(); bulk.onBulkSelectCard({ path });
      }));
      const pins = getStreamViewConfig(context).pinnedPaths;
      const pinned = pins.includes(path);
      if (pinned) for (const delta of [-1, 1] as const) {
        const index = pins.indexOf(path) + delta;
        menu.addItem(item => item.setTitle(delta < 0 ? context.getUiStrings().mobile.moveEarlier : context.getUiStrings().mobile.moveLater)
          .setIcon(delta < 0 ? "arrow-up" : "arrow-down").setDisabled(index < 0 || index >= pins.length).onClick(() => { void arrangementActions.movePinnedCard(path, delta); }));
      }
      menu.addItem(item => item.setTitle(pinned ? context.getUiStrings().cardItem.unpin : context.getUiStrings().cardItem.pin).setIcon("pin").onClick(() => {
        void arrangementActions.onPinToggle({ path, pinned: !pinned });
      }));
    },
    appendIconMenu: (menu, path, anchor, position) => iconActions.appendMenu(menu, { kind: "file", ref: path }, anchor, position),
    appendBackgroundMenu: (menu, path) => cardBackgroundActions.appendMenu(menu, path),
    resolveLiveMarkdownFile: (path) => fileActions.resolveLiveMarkdownFile(path),
    isBoxMode: () => boxActions.isBoxMode(),
    appendAddToBoxMenu: (menu, paths) => {
      boxActions.appendAddToBoxMenu(menu, paths);
    },
    appendCardFavoriteMenuItem: (menu, notePath) => {
      favoriteActions.appendCardFavoriteMenuItem(menu, notePath);
    },
    appendTemplateFileMenu: (menu, file) => templateActions.appendFileMenu(menu, file),
    removeMemberFromActiveBox: (notePath) => boxActions.removeMemberFromActiveBox(notePath),
    copyCardTitle: (notePath) => fileActions.copyCardTitle(notePath),
    copyCardContent: (notePath) => fileActions.copyCardContent(notePath),
    copyCardTitleAndContent: (notePath) => fileActions.copyCardTitleAndContent(notePath),
    makeCardFileCopy: (notePath) => fileActions.makeCardFileCopy(notePath),
    moveCardNote: (notePath) => {
      fileActions.moveCardNote(notePath);
    },
    renameCardFile: (notePath) => {
      fileActions.renameCardFile(notePath);
    },
    deleteCardFile: (notePath) => fileActions.deleteCardFile(notePath),
    openTagsEditor: (notePath) => {
      tagActions.editTagsForNote(notePath);
    },
    openPropertiesEditor: (notePath) => {
      bulkPropertyActions.editPropertiesForNote(notePath);
    },
    openCardWithDestination: (notePath, destination) => {
      host.openCardWithDestination(notePath, destination);
    },
  });

  // Constructed after every module it calls into (projection, property, search,
  // bulk, navLayout, scopeController, boxActions) so it adds no forward
  // reference; its callbacks only run once the view is live.
  const metadataImpact: MetadataImpactController = new MetadataImpactController({
    context,
    onImageMetadataChange: (path) => images.handleMetadataChange(path),
    refreshLinkMetadata: (path) => hydration.invalidateLinkMetadata(path),
    taskMetadataGroupsChanged: (path) => projection.taskMetadataGroupsChanged(path),
    getGroupDimension: () => resolveGroupSpec().dimension,
    isBrowseTagFilterActive: () => resolveSourceCapabilities(context.store.getScope(), context.store.getDrawPaths() !== null).browseTagFilter && getBrowseFilter(context).tags.length > 0,
    isSearchActive: () => search.getQuery().trim().length > 0,
    reconcileMetadataMembershipForPath: (path) => { const result = scopeController.reconcileMetadataMembershipForPath(path); boxDraw.reconcile(); return result; },
    refreshMetadataGroupBuckets: () => projection.refreshMetadataGroupBuckets(),
    refreshScopeTagData: () => projection.refreshScopeTagData(),
    classifyPropertyMetadataImpact: (path) => {
      if (!property.invalidateMetadata([path])) {
        return "none";
      }
      const settings = context.getSettings();
      if (resolveSourceCapabilities(context.store.getScope(), context.store.getDrawPaths() !== null).browsePropertyFilter
        && (getBrowseFilter(context).properties.length > 0 || getBrowseFilter(context).tree)) {
        return "reproject";
      }
      return settings.visiblePropertyKeys.length > 0 ? "nav" : "none";
    },
    invalidateMetadataDerivedCaches: () => {
      boxActions.invalidateCache();
      projection.invalidateMetadataDerivedCaches();
      navLayout.scheduleNavCountRefresh();
    },
    invalidateRetainedFacetSnapshots: () => {
      projection.invalidateRetainedScopeTags();
      property.invalidateRetainedPropertyFacets();
    },
    refreshSearchCandidatesSilently: () => search.refreshProjection({ publish: false }),
    reprojectCardsForMetadata: () => {
      if (context.store.getScope().kind === "links") { arrangementActions.sortAndReprojectCards(); return; }
      projection.reprojectCards();
      bulk.reconcileToVisibleCards();
    },
    isScopeSettled: () => scopeController.isScopeSettled(),
    publishImpactBatch: (batch) => host.publishImpactBatch(batch),
    scheduleVisibleHydrationCandidates: (paths) => scopeController.scheduleVisibleHydrationCandidates(paths),
  });

  // Constructed after BoxActions, ProjectionController, BulkController,
  // GroupCollapseController, and ScopeController so it adds no forward reference.
  const arrangementActions: ArrangementActions = new ArrangementActions({
    context,
    saveSettings: (patch) => context.saveSettings(patch),
    getActiveBox: () => boxActions.getActiveBox(),
    updateActiveBox: (mutate) => boxActions.updateActiveBox(mutate),
    resolveCapabilities: () => resolveSourceCapabilities(context.store.getScope(), context.store.getDrawPaths() !== null),
    publishGroups: (...groups) => host.publishGroups(...groups),
    refreshLoadKeyForCurrentScope: () => scopeController.refreshLoadKeyForCurrentScope(),
    reprojectCards: () => projection.reprojectCards(),
    reconcileToVisibleCards: () => bulk.reconcileToVisibleCards(),
    isScopeSettled: () => scopeController.isScopeSettled(),
    groupCollapse,
    getGroupSegmentKeys: () => projection.getGroupSegments().map((segment) => segment.key),
    exitBulkMode: () => { bulk.exitBulkMode(); },
    returnToStreamIfSinglePane: () => navLayout.returnToCardsViewIfSinglePane(),
  });

  const cardDropActions = new CardDropActions({ context,
    getSourceVersion: () => scopeController.getActiveSelectionVersion(),
    getVisiblePaths: () => context.store.getVisibleCards().map(card => card.path),
    getSelection: () => bulk.getSelectedPaths(), isBulkMode: () => bulk.isBulkMode(),
    setSelection: paths => { bulk.reconcileSelectionToOrderedPaths(paths); host.publishSelection(); },
  });

  const timeGroup = new TimeGroupController(context, {
    getGroup: resolveGroupSpec,
    isDayRelative: () => {
      const tree = getBrowseFilter(context).tree;
      if ((tree && queryRelative(tree)) || context.getSettings().boxes?.some(box => box.query && queryRelative(box.query))) return true;
      if (isTaskMode()) {
        const group = resolveTaskGroupSpec();
        const dateFilter = context.store.getTaskFilters().date;
        return (dateFilter !== null && dateFilter.preset !== "custom") || group.dimension === "due"
          || ((group.dimension === "created" || group.dimension === "done") && group.timeGranularity === "relative");
      }
      const group = resolveGroupSpec();
      return (group.dimension === "ctime" || group.dimension === "mtime") && group.timeGranularity === "relative"
        && search.getQuery().trim().length === 0;
    },
    isSearchActive: () => search.getQuery().trim().length > 0,
    isSettled: () => scopeController.isScopeSettled(),
    refresh: () => {
      boxActions.invalidateCache();
      const rules = boxActions.getActiveBox()?.query;
      if (rules && queryRelative(rules)) {
        void context.requestUpdate("reload", "settings-change");
        return;
      }
      projection.reprojectCards();
      bulk.reconcileToVisibleCards();
      host.publishGroups("cards", "projection", "bulk", "nav");
    },
  });
  const taskFilters = new TaskFilterController(context, {
    flushSettings: () => host.flushSettings?.() ?? Promise.resolve(),
    refresh: () => {
      context.onBrowseChange?.();
      if (scopeController.isScopeSettled()) { projection.reprojectCards(); host.publishGroups("cards", "projection"); }
    },
    groups: () => projection.getTaskSnapshot().copyGroups ?? [],
    canCopy: () => isTaskMode() && scopeController.isScopeSettled() && taskView.getStatus() === "ready",
    pending: (path, line) => taskActions.isPending(`${path}::L${line}`),
  });
  const taskActions = new TaskActions({
    trackMenu: (menu, doc) => taskFilters.trackMenu(menu, doc),
    appendCopyMenu: (menu, target) => taskFilters.appendCopyMenu(menu, { task: target }),
    context,
    getWriter: () => host.getTaskWriteService?.() ?? null,
    getVisibleTasks: () => projection.getTaskSnapshot().copyGroups?.flatMap(group => group.tasks) ?? context.store.getVisibleTaskCards(),
    openNote: (path, destination, location) => host.openTaskNote
      ? host.openTaskNote(path, destination, location)
      : host.openNoteFromCard(path, destination),
  });
  gate.markAssembled();

  return {
    queryEditor: new QueryController(context, boxActions, scopeController, projection),
    boxDraw,
    timeGroup,
    cardDropActions,
    iconActions,
    projection,
    groupCollapse,
    taskView,
    taskFilters,
    hydration,
    images,
    hoverPreview,
    metadataImpact,
    search,
    bulk,
    navLayout,
    property,
    propertyActions,
    scopeController,
    fileActions,
    scopeNoteActions,
    templateActions,
    folderActions,
    boxActions,
    tagActions,
    bulkPropertyActions,
    cardBackgroundActions,
    tagManageActions,
    favoriteActions,
    linksActions,
    mergeActions,
    cardMenu,
    arrangementActions,
    taskActions,
  };
}
