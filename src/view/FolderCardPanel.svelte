<script lang="ts">
  import { DragSession } from "./drag-session";
  import type { CardDropTarget } from "./card-drop";
  import { installVisualViewport } from "../runtime/visual-viewport";
  import { onDestroy, untrack, tick } from "svelte";
  import type { CardImageState } from "../images/types";
  import { DEFAULT_GROUP_SPEC } from "../card-grouping-settings";
  import { getUiStrings } from "../i18n";
  import QueryEditor from "./QueryEditor.svelte";
  import Toolbar from "./Toolbar.svelte";
  import type { AttachSearchHistorySuggest } from "./search-history-suggest";
  import NavigationPane from "./NavigationPane.svelte";
  import CardItem from "./CardItem.svelte";
  import { taskDateColorStyle } from "../task-view-settings";
  import { viewModeColorStyle } from "../view-mode-colors";
  import TaskCardItem from "./TaskCardItem.svelte";
  import { formatIsoDate } from "../tasks";
  import GroupHeaderRow from "./GroupHeaderRow.svelte";
  import type {
    OpenNotePayload,
    PanelModel,
    PanelModelState,
    PanelSearchState,
  } from "./panel-model";
  import {
    captureLayoutAnchor,
    captureRowAnchor,
    clampLayoutScrollTop,
    computeScrollAnchorDelta,
    resolveAnchoredScrollTop,
    type RowAnchorRef,
  } from "./scroll-anchoring";
  import {
    computeColumnCount,
    computeVirtualRowWindow,
    FALLBACK_GRID_GAP,
    FALLBACK_MIN_CARD_WIDTH,
    findIndexAtOffset,
    getHydrateRangeForPanelRows,
    projectPanelRows,
    type PanelRow as ProjectedRow,
  } from "./row-projection";
  import { pinnedHeaderAnchorOffset, resolveStickyGroupHeader } from "./sticky-group-header";
  import { estimateRowHeight, estimateTaskRowHeight, resolveAppearanceLayoutIdentity } from "./appearance-layout";
  import { buildRowPositions, createViewportRequest, getSpacerStyle, isBrowseFilterSwitch,
    readFiniteNumber, resolveBrowseFilterMode, resolvePanelScopeIdentity, type BrowseFilterMode } from "./virtual-layout";
  import type {
    CardFileDragStarter,
    CardHoverLinkPayload,
    FavoriteEntry,
    FolderActionPayload,
    NavContextMenuPayload,
    NavSectionId,
    NoteCardRecord,
    TaskCardRecord,
    TaskContextMenuPayload,
    TaskDatePayload,
    TaskOpenPayload,
    TaskTogglePayload,
    ToolbarActionPayload,
  } from "./types";
  interface BulkSelectCardPayload {
    path: string;
    shiftKey: boolean;
  }
  interface CardContextMenuPayload {
    path: string;
    mouseEvent?: MouseEvent;
    trigger?: "button";
    position?: { x: number; y: number };
  }
  interface PinTogglePayload {
    path: string;
    pinned: boolean;
  }
  interface BoxCommandPayload {
    command: string;
    boxId?: string;
  }

  interface SortChangePayload {
    field: string;
    direction: string;
  }

  interface GroupChangePayload {
    dimension: string;
    propertyKey?: string;
    timeGranularity?: import("../card-grouping-settings").TimeGroupGranularity;
    orderBy: string;
    orderDirection: string;
  }

  interface GroupCollapseCommandPayload {
    command: string;
    key?: string;
  }

  interface FilterChangePayload {
    tags: string[];
  }

  interface PropertyCommandPayload {
    command: "choose-visible" | "clear-filters";
  }
  interface IncludeSubfoldersChangePayload {
    value: boolean;
  }

  interface SearchQueryChangePayload {
    query: string;
  }

  interface SearchQueryResetPayload {
    source: import("./types").SearchQueryResetSource;
  }

  type SelectFolderPayload = Pick<FolderActionPayload, "path">;

  interface FolderCardPanelProps {
    onRegionReady?: (element: HTMLElement | null) => void;
    onInteractionCleanup?: (cancel: (() => void) | null) => void;
    onReadingPositionChange?: () => void;
    onReadingPosition?: (bridge: import("./scope-history").ReadingPositionBridge | null) => void;
    runtimeDevice?: import("../runtime/platform").RuntimeDevice;
    panelModel: PanelModel;
    showNavigation?: boolean;
    workspaceNavVisible?: boolean;
    stream?: import("./stream-panel-model").StreamToolbarState;
    onStreamMenu?: (anchor: HTMLElement) => void;
    onStreamClose?: () => void;
    initialSearchOpen?: boolean;
    onSearchOpenChange?: (open: boolean) => void;
    attachSearchHistorySuggest?: AttachSearchHistorySuggest;
    onOpenNote?: (payload: OpenNotePayload) => void;
    onSearchSnippetsCommand?: (payload: { path: string; command: "expand" | "more" | "collapse" }) => void;
    onToggleReferences?: (payload: { path: string }) => void;
    onBulkSelectCard?: (payload: BulkSelectCardPayload) => void;
    onCardIcon?: (payload: { path: string; anchor: HTMLElement }) => void;
    onCardContextMenu?: (payload: CardContextMenuPayload) => void;
    onPinToggle?: (payload: PinTogglePayload) => void;
    onCardHoverLink?: (payload: CardHoverLinkPayload) => void;
    onCardDragStart?: CardFileDragStarter;
    resolveCardDragPaths?: (path: string) => string[];
    onBeginCardDrag?: (paths: string[]) => void;
    onDropCards?: (target: CardDropTarget, paths: string[]) => void;
    onDismissTaskEditingTip?: () => void;
    onToolbarAction?: (payload: ToolbarActionPayload) => void;
    onSortChange?: (payload: SortChangePayload) => void;
    onGroupChange?: (payload: GroupChangePayload) => void;
    onGroupCollapseCommand?: (payload: GroupCollapseCommandPayload) => void;
    onQueryAction?: (event: import("../query-types").QueryAction) => void;
    onViewModeChange?: (payload: { mode: import("../settings").DefaultViewMode }) => void;
    onTaskSortChange?: (payload: Partial<import("../task-view-settings").TaskSortSpec>) => void;
    onTaskGroupChange?: (payload: Partial<import("../task-view-settings").TaskGroupSpec>) => void;
    onTaskToggle?: (payload: TaskTogglePayload) => void;
    onTaskDate?: (payload: TaskDatePayload) => void;
    onTaskOpen?: (payload: TaskOpenPayload) => void;
    onTaskContextMenu?: (payload: TaskContextMenuPayload) => void;
    onFilterChange?: (payload: FilterChangePayload) => void;
    onPropertyCommand?: (payload: PropertyCommandPayload) => void;
    onIncludeSubfoldersChange?: (payload: IncludeSubfoldersChangePayload) => void;
    onSearchQueryChange?: (payload: SearchQueryChangePayload) => void;
    onSearchQueryReset?: (payload: SearchQueryResetPayload) => void;
    onSearchFieldScopeChange?: (fieldScope: import("./types").SearchFieldScope) => void;
    onSearchSortChange?: (sort: import("./types").SearchResultSort) => void;
    onSearchHistoryCommand?: (payload: import("./types").SearchHistoryCommand) => void;
    onSelectFolder?: (payload: SelectFolderPayload) => void;
    onFolderAction?: (payload: FolderActionPayload) => void;
    onBoxCommand?: (payload: BoxCommandPayload) => void;
    onNavContextMenu?: (payload: NavContextMenuPayload) => void;
    onNavigationIntent?: (payload: import("./navigation-model").NavigationIntent) => void;
    onFavoriteActivate?: (payload: { favorite: FavoriteEntry }) => void;
    onImageViewport?: (payload: import("./image-request").ImageViewportRequest) => void;
    onImageReveal?: (payload: import("./image-request").CardImageRevealRequest) => boolean;
    resolveImagePlaceholder?: (path: string, generation: number) => CardImageState | undefined;
    onHydrateViewport?: (payload: ReturnType<typeof createViewportRequest>["request"]) => void;
    onNavPaneResize?: (width: number) => void;
    onShellResize?: (width: number) => void;
    onToggleNavPane?: () => void;
    onToggleNavSection?: (section: NavSectionId) => void;
  }

  const EMPTY_PANEL_STATE: PanelModelState = {
    strings: getUiStrings("en"),
    scope: {
      displayPath: "",
      includeSubfolders: true,
      activeBoxId: null,
      activeBoxName: null,
      boxExcludedCount: 0,
      emptyStateMessage: "",
      sourceIdentity: "folder::true",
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
      generation: 0, sequenceRevision: 0, hydrationRevision: 0, extentCount: 0,
      groupSegments: [], groupRevision: 0,
    },
    search: { history: [], query: "", committedQuery: "", status: "idle", focusToken: 0 },
    projection: {
      sortField: "mtime",
      sortDirection: "desc",
      availableTags: [],
      tagCounts: {},
      activeFilterTags: [],
      pinnedPaths: [],
      group: DEFAULT_GROUP_SPEC,
      availableGroupDimensions: [],
      groupSegmentCount: 0, metadataStatus: "ready",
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
      focusId: null, focusRequest: null,
      revealRequest: null,
    },
    appearance: { cardCornerRadius: "compact", previewLines: 5, searchPreviewSnippetCount: 2, cardImageMode: "off", cardImageFit: "contain",
      uiFontSize: "default", uiDensity: "default", cardStyle: "default" },
    images: { byPath: {}, requestVersion: 0 },
  };

  let {
    panelModel,
    showNavigation = true, workspaceNavVisible, stream, onStreamMenu, onStreamClose, initialSearchOpen = false, onSearchOpenChange,
    attachSearchHistorySuggest,
    onOpenNote,
    onSearchSnippetsCommand,
    onToggleReferences,
    onBulkSelectCard,
    onCardIcon,
    onCardContextMenu,
    onPinToggle,
    onCardHoverLink,
    onCardDragStart, resolveCardDragPaths, onBeginCardDrag, onDropCards,
    onRegionReady, onInteractionCleanup, onReadingPosition, onReadingPositionChange, runtimeDevice = "desktop",
    onDismissTaskEditingTip,
    onToolbarAction,
    onSortChange,
    onGroupChange,
    onGroupCollapseCommand,
    onQueryAction, onViewModeChange,
    onTaskSortChange,
    onTaskGroupChange,
    onTaskToggle,
    onTaskDate,
    onTaskOpen,
    onTaskContextMenu,
    onFilterChange,
    onPropertyCommand,
    onIncludeSubfoldersChange,
    onSearchQueryChange,
    onSearchQueryReset,
    onSearchFieldScopeChange,
    onSearchSortChange,
    onSearchHistoryCommand,
    onSelectFolder,
    onFolderAction,
    onBoxCommand,
    onNavContextMenu,
    onNavigationIntent,
    onFavoriteActivate,
    onHydrateViewport,
    onImageViewport,
    onImageReveal,
    resolveImagePlaceholder,
    onNavPaneResize,
    onShellResize,
    onToggleNavPane,
    onToggleNavSection,
  }: FolderCardPanelProps = $props();

  let panelState = $state.raw<PanelModelState>(EMPTY_PANEL_STATE);

  $effect(() => {
    if (!panelModel || typeof panelModel.getState !== "function" || typeof panelModel.subscribe !== "function") {
      panelState = EMPTY_PANEL_STATE;
      return;
    }
    panelState = panelModel.getState();
    const unsubscribe = panelModel.subscribe((nextState) => {
      panelState = nextState;
    });
    return () => unsubscribe();
  });

  const strings = $derived(panelState.strings);
  const scope = $derived(panelState.scope);
  const cards = $derived(panelState.cards);
  const search = $derived(panelState.search);
  const searchActive = $derived(search.committedQuery.trim().length > 0);
  const projection = $derived(panelState.projection);
  const bulk = $derived(panelState.bulk);
  const nav = $derived(panelState.nav);
  const appearance = $derived(panelState.appearance);
  const images = $derived(panelState.images);
  const cardRecords = $derived(cards.records);
  const groupSegments = $derived(cards.groupSegments);
  // Task mode publishes `records: []`; row indices and group segments address `taskRecords`.
  const queryMode = $derived(projection.viewMode === "query");
  const taskMode = $derived(cards.streamMode === "tasks");
  const taskRecords = $derived(cards.taskRecords ?? []);
  const rowSource = $derived<readonly (NoteCardRecord | TaskCardRecord)[]>(taskMode ? taskRecords : cardRecords);
  const taskBuilding = $derived(taskMode && (cards.taskStatus === "building" || (cards.loading && taskRecords.length === 0)));
  const taskFiltered = $derived((projection.taskFilters?.status ?? "all") !== "all" || projection.taskFilters?.date != null || searchActive || (scope.browseFilterState?.items.length ?? 0) > 0);
  const pendingTaskIds = $derived<ReadonlySet<string>>(new Set(cards.pendingTaskIds ?? []));
  // Recomputed on every cards publish; the day-rollover refresh republishes cards.
  const todayIso = $derived.by(() => {
    void cards;
    return formatIsoDate(new Date());
  });

  function isBlockedSearchState(state: PanelSearchState): boolean {
    return (
      state.query.trim().length > 0 &&
      state.status !== "idle" &&
      state.status !== "ready"
    );
  }

  function getBlockedSearchLabel(state: PanelSearchState): string {
    const searchStrings = strings.toolbar.searchStatus;
    const status = state.status;
    const readiness = state.readiness ?? "ready";
    const persistence = state.persistence ?? "healthy";
    const rebuildReason = state.rebuildReason ?? null;

    if (status === "building") {
      return readiness === "restoring" ? searchStrings.buildingRestoring : searchStrings.building;
    }

    if (status === "rebuild-required") {
      if (rebuildReason === "version-drift") return searchStrings.rebuildVersionDrift;
      if (rebuildReason === "corrupt") return searchStrings.rebuildCorrupt;
      if (rebuildReason === "auto-build-suspended") return searchStrings.suspended;
      if (rebuildReason === "folder-rebuild-required") return searchStrings.rebuildFolderChanged;
      return searchStrings.rebuildRequired;
    }

    if (status === "storage-unavailable" || persistence === "storage-unavailable") {
      return searchStrings.storageUnavailable;
    }

    if (status === "error") {
      return searchStrings.error;
    }

    return searchStrings.unavailable;
  }

  const showSearchMatchCounts = $derived(!isBlockedSearchState(search));

  function handleCardOpenNote(detail: OpenNotePayload): void {
    onOpenNote?.(detail);
  }

  function handleCardBulkSelect(detail: BulkSelectCardPayload): void {
    onBulkSelectCard?.(detail);
  }

  function handleCardContextMenu(detail: CardContextMenuPayload): void {
    onCardContextMenu?.(detail);
  }

  function handleCardPinToggle(detail: PinTogglePayload): void {
    onPinToggle?.(detail);
  }

  function handleCardHoverLink(detail: CardHoverLinkPayload): void {
    onCardHoverLink?.(detail);
  }

  function handleBoxCommand(detail: BoxCommandPayload): void {
    onBoxCommand?.(detail);
  }

  function handleToolbarAction(detail: ToolbarActionPayload): void {
    onToolbarAction?.(detail);
  }

  function handleSortChange(detail: SortChangePayload): void {
    onSortChange?.(detail);
  }

  function handleGroupChange(detail: GroupChangePayload): void {
    onGroupChange?.(detail);
  }

  function handleGroupCollapseCommand(detail: GroupCollapseCommandPayload): void {
    onGroupCollapseCommand?.(detail);
  }

  function handleFilterChange(detail: FilterChangePayload): void {
    onFilterChange?.(detail);
  }

  function handleIncludeSubfoldersChange(detail: IncludeSubfoldersChangePayload): void {
    onIncludeSubfoldersChange?.(detail);
  }

  function handleSearchQueryChange(detail: SearchQueryChangePayload): void {
    onSearchQueryChange?.(detail);
  }

  function handleSearchQueryReset(detail: SearchQueryResetPayload): void {
    onSearchQueryReset?.(detail);
  }

  function handleSelectFolder(detail: SelectFolderPayload): void {
    onSelectFolder?.(detail);
  }

  function handleFolderAction(detail: FolderActionPayload): void {
    onFolderAction?.(detail);
  }

  function handleNavContextMenu(detail: NavContextMenuPayload): void {
    onNavContextMenu?.(detail);
  }

  function handleFavoriteActivate(detail: { favorite: FavoriteEntry }): void {
    onFavoriteActivate?.(detail);
  }

  function handleNavPaneResize(width: number): void {
    onNavPaneResize?.(width);
  }

  function handleToggleNavPane(): void {
    onToggleNavPane?.();
  }

  function handleToggleNavSection(section: NavSectionId): void {
    onToggleNavSection?.(section);
  }

  const estimatedRowHeight = $derived(taskMode ? estimateTaskRowHeight(appearance) : estimateRowHeight(appearance));
  const OVERSCAN = 5;
  const USER_SCROLL_LOCK_MS = 180;
  const panelInstanceId = $props.id();

  type ProjectedCardRow = Extract<ProjectedRow, { kind: "cards" }>;

  let viewportEl = $state<HTMLDivElement | null>(null);
  let viewportHeight = $state(0);
  let viewportWidth = $state(0);
  let viewportActive = $state(false);
  let taskTipClosed = $state(false);
  const taskTip = $derived(appearance.taskEditingTip);
  $effect(() => {
    if (!taskMode || !taskTip) taskTipClosed = false;
  });
  let scrollTop = $state(0);
  let listPaddingTop = $state(0);
  let followingHeaderLead = $state(0);
  let listScrollbarWidth = $state(0);
  let stickyHeaderHeight = $state(0);
  let columnCount = $state(1);

  let lastRequestIdentity = $state<string | null>(null), lastProjectedScopeIdentity = $state<string | null>(null);
  let lastArrangementIdentity = $state<string | null>(null), lastBrowseFilterMode = $state<BrowseFilterMode>("none");

  /**
   * Read the old projected rows rather than incoming `groupSegments`: anchor
   * capture must describe the old layout during grouped-to-flat transitions.
   */
  function isFlatLayout(rows: readonly ProjectedRow[]): boolean {
    return rows[0]?.segmentIndex === -1;
  }

  let snippetInteraction: {
    anchor: { ref: RowAnchorRef; offset: number };
    preview: NoteCardRecord["searchPreview"];
    identity: string;
    query: string;
  } | null = null;
  let pendingLayoutAnchor = $state<{ ref: RowAnchorRef; offset: number } | null>(null);
  let rowHeightMap = $state<Map<string, number>>(new Map());
  let projectedRows = $state.raw<ProjectedRow[]>([]);
  let rowPositions = $state.raw<number[]>([]);
  let totalHeight = $state(0);
  let isAdjustingScroll = $state(false);
  let userScrollLockUntilMs = $state(0);
  let lastMeasuredColumnCount = $state(1);

  const scopeIdentity = $derived(resolvePanelScopeIdentity(scope));
  const baseStartRowIndex = $derived(findIndexAtOffset(scrollTop, rowPositions));
  const baseEndRowIndex = $derived(findIndexAtOffset(scrollTop + viewportHeight, rowPositions));
  const virtualWindow = $derived(computeVirtualRowWindow(
    projectedRows.length, baseStartRowIndex, baseEndRowIndex, OVERSCAN,
  ));
  const startRowIndex = $derived(virtualWindow.start);
  const endRowIndex = $derived(virtualWindow.end);
  const topPadding = $derived(rowPositions[startRowIndex] || 0);
  const bottomPadding = $derived(
    endRowIndex < projectedRows.length ? totalHeight - (rowPositions[endRowIndex] || 0) : 0,
  );
  const visibleRows = $derived(projectedRows.slice(startRowIndex, endRowIndex));
  const stickyGroupHeader = $derived(resolveStickyGroupHeader({
    scrollTop,
    listPaddingTop,
    followingHeaderLead,
    rowPositions,
    rows: projectedRows,
    headerHeight: stickyHeaderHeight,
  }));
  const viewportBounds = $derived(getHydrateRangeForPanelRows(projectedRows, startRowIndex, endRowIndex));
  const actualVisibleWindow = $derived(computeVirtualRowWindow(projectedRows.length,
    findIndexAtOffset(Math.max(0, scrollTop - listPaddingTop), rowPositions),
    findIndexAtOffset(Math.max(0, scrollTop + viewportHeight - listPaddingTop - 1), rowPositions), 0));
  const actualVisibleBounds = $derived(getHydrateRangeForPanelRows(projectedRows, actualVisibleWindow.start, actualVisibleWindow.end));
  const hydratePaths = $derived(taskMode ? [] : cardRecords
    .slice(viewportBounds.start, viewportBounds.end)
    .map((card) => card.path));

  let lastImageRequestIdentity: string | null = null;
  const imageWindow = $derived(computeVirtualRowWindow(projectedRows.length, baseStartRowIndex, baseEndRowIndex, 1));
  const imageBounds = $derived(getHydrateRangeForPanelRows(projectedRows, imageWindow.start, imageWindow.end));
  const imagePaths = $derived(cardRecords.slice(imageBounds.start, imageBounds.end).map((card) => card.path));
  $effect(() => {
    // Task rows have no preview images; card requests resume on the way back.
    if (taskMode || queryMode) { lastImageRequestIdentity = null; return; }
    const mode = appearance.cardImageMode ?? "off";
    if (!viewportActive || searchActive) {
      const identity = `empty:${cards.generation}:${cards.sequenceRevision}:${images.requestVersion}`;
      if (identity !== lastImageRequestIdentity) {
        lastImageRequestIdentity = identity;
        onImageViewport?.({ generation: cards.generation, sequenceRevision: cards.sequenceRevision,
          requestVersion: images.requestVersion, start: 0, end: 0, paths: [] });
      }
      return;
    }
    if (cards.loading || !viewportEl || viewportWidth === 0) { lastImageRequestIdentity = null; return; }
    const request = { generation: cards.generation, sequenceRevision: cards.sequenceRevision,
      requestVersion: images.requestVersion, start: imageBounds.start, end: imageBounds.end, paths: imagePaths };
    const identity = JSON.stringify([mode, request.generation, request.sequenceRevision, request.requestVersion, request.paths]);
    if (identity === lastImageRequestIdentity) return;
    lastImageRequestIdentity = identity;
    onImageViewport?.(request);
  });

  $effect(() => {
    onReadingPosition?.({
      capture: () => captureLayoutAnchor({ scrollTop, listPaddingTop, rowPositions, rows: projectedRows }),
      restore: (anchor, identity) => {
        void tick().then(() => {
          if (scopeIdentity !== identity || !viewportEl) return;
          pendingLayoutAnchor = anchor;
          const resolved = resolveAnchoredScrollTop({ anchor, rows: projectedRows, rowPositions });
          if (resolved !== null) applyScrollTop(clampLayoutScrollTop(resolved, totalHeight, viewportHeight));
          pendingLayoutAnchor = null;
        });
      },
    });
    return () => onReadingPosition?.(null);
  });
  // Capture the reading position before a layout switch changes mounted card sizes.
  let previousImageMode: string | null = null;
  $effect.pre(() => {
    const mode = appearance.cardImageMode ?? "off";
    untrack(() => {
      if (previousImageMode !== null && mode !== previousImageMode && projectedRows.length) {
        pendingLayoutAnchor = captureLayoutAnchor({ scrollTop, listPaddingTop, rowPositions, rows: projectedRows, preferCardIndex: false });
      }
      previousImageMode = mode;
    });
  });

  function markUserScrolling(): void {
    snippetInteraction = null;
    userScrollLockUntilMs = Date.now() + USER_SCROLL_LOCK_MS;
  }

  function applyScrollTop(nextScrollTop: number): void {
    if (!viewportEl) {
      return;
    }

    isAdjustingScroll = true;
    viewportEl.scrollTop = Math.max(0, nextScrollTop);
    scrollTop = viewportEl.scrollTop;
    isAdjustingScroll = false;
  }

  function rebuildPositionsFrom(fromIndex: number, heightDelta?: number): void {
    const start = Math.max(0, fromIndex);
    const layout = buildRowPositions(
      projectedRows, rowHeightMap, estimatedRowHeight, rowPositions, start,
    );
    totalHeight = layout.totalHeight;

    const anchorDelta = computeScrollAnchorDelta({
      heightDelta: heightDelta ?? 0,
      changedRowIndex: start,
      firstVisibleRowIndex: baseStartRowIndex,
      nowMs: Date.now(),
      userScrollLockUntilMs,
    });

    if (anchorDelta !== 0 && viewportEl) {
      applyScrollTop(viewportEl.scrollTop + anchorDelta);
    }

    rowPositions = layout.positions;
    const clamped = clampLayoutScrollTop(scrollTop, totalHeight, viewportHeight);
    if (clamped !== scrollTop) applyScrollTop(clamped);
  }

  function syncViewportMetrics(node: HTMLDivElement): void {
    // A hidden pane measures 0 and would otherwise reset every cached row height.
    viewportActive = node.clientWidth > 0 && node.clientHeight > 0;
    if (!viewportActive) {
      return;
    }

    const styles = getComputedStyle(node);
    const horizontalPadding = readFiniteNumber(styles.paddingLeft, 0) + readFiniteNumber(styles.paddingRight, 0);
    listPaddingTop = readFiniteNumber(styles.paddingTop, 0);
    // Half the wall gap, matching `.fce-wall-group-row.is-following`. Absent in
    // unstyled tests, where the following row has no lead either.
    followingHeaderLead = readFiniteNumber(styles.getPropertyValue("--fce-wall-gap"), 0) * 0.5;
    listScrollbarWidth = Math.max(0, node.offsetWidth - node.clientWidth);
    const availableWidth = Math.max(0, node.clientWidth - horizontalPadding);
    const nextColumnCount = runtimeDevice === "phone" ? 1 : computeColumnCount({
      availableWidth,
      minCardWidth: readFiniteNumber(
        styles.getPropertyValue("--fce-card-min-width"),
        FALLBACK_MIN_CARD_WIDTH,
      ),
      columnGap: readFiniteNumber(styles.getPropertyValue("--fce-wall-gap"), FALLBACK_GRID_GAP),
    });

    if (nextColumnCount !== columnCount && projectedRows.length > 0) {
      pendingLayoutAnchor = captureLayoutAnchor({
        scrollTop,
        listPaddingTop,
        rowPositions,
        rows: projectedRows,
        preferCardIndex: isFlatLayout(projectedRows),
      });
    }

    viewportWidth = availableWidth;
    viewportHeight = node.clientHeight;
    columnCount = nextColumnCount;
    applyScrollTop(clampLayoutScrollTop(scrollTop, totalHeight, viewportHeight));
  }

  const dragSession = new DragSession();
  $effect(() => { untrack(() => onInteractionCleanup?.(() => dragSession.cancel())); return () => { onInteractionCleanup?.(null); }; });
  let frozenDragSource: import("./drag-session").DragSource | null = null;
  let dragNavigation = $state(false);
  const displayedNav = $derived(dragNavigation ? { ...nav, visible: true } : nav);
  const stopDragSubscription = dragSession.subscribe((snapshot) => {
    if (snapshot?.source.kind === "cards" && snapshot.source !== frozenDragSource) {
      if (snapshot.mode === "touch" && runtimeDevice !== "desktop" && nav.layoutMode === "single" && !nav.visible) dragNavigation = true;
      frozenDragSource = snapshot.source;
      onBeginCardDrag?.([...snapshot.source.paths]);
    } else if (!snapshot) { frozenDragSource = null; dragNavigation = false; }
  });
  function cardDragPaths(path: string): string[] { return resolveCardDragPaths?.(path) ?? [path]; }
  $effect(() => { scope.sourceIdentity; untrack(() => dragSession.cancel()); });
  $effect(() => { if (cards.loading) untrack(() => dragSession.cancel()); });
  onDestroy(() => { dragSession.dispose(); stopDragSubscription(); });
  function bindShell(node: HTMLDivElement): { destroy: () => void } {
    const stopViewport = runtimeDevice !== "desktop" ? installVisualViewport(node) : () => undefined;
    const report = (): void => {
      onShellResize?.(node.clientWidth);
    };

    report();
    const resizeObserver = new ResizeObserver(report);
    resizeObserver.observe(node);

    return {
      destroy() {
        stopViewport(); resizeObserver.disconnect();
      },
    };
  }

  // Keep the activity region alive while the editor replaces the virtual list.
  function bindRegion(node: HTMLDivElement) {
    onRegionReady?.(node);
    return { destroy() { onRegionReady?.(null); } };
  }

  function bindViewport(node: HTMLDivElement): { destroy: () => void } {
    viewportEl = node;

    syncViewportMetrics(node);

    const resizeObserver = new ResizeObserver(() => {
      syncViewportMetrics(node);
    });

    resizeObserver.observe(node);

    return {
      destroy() {
        resizeObserver.disconnect();
        if (viewportEl === node) viewportEl = null;
      },
    };
  }

  $effect(() => {
    if (columnCount !== lastMeasuredColumnCount) {
      lastMeasuredColumnCount = columnCount;
      rowHeightMap = new Map();
    }
  });

  // Presets change row heights and the gap/min-width metrics that are otherwise
  // only read on viewport resize, while the viewport itself keeps its size.
  let lastAppearanceLayoutIdentity: string | null = null;
  $effect(() => {
    const identity = resolveAppearanceLayoutIdentity(appearance);
    untrack(() => {
      const previous = lastAppearanceLayoutIdentity;
      lastAppearanceLayoutIdentity = identity;
      if (previous === null || previous === identity || !viewportEl) return;
      const anchor = projectedRows.length > 0
        ? captureLayoutAnchor({ scrollTop, listPaddingTop, rowPositions, rows: projectedRows, preferCardIndex: isFlatLayout(projectedRows) })
        : null;
      const previousColumnCount = columnCount;
      syncViewportMetrics(viewportEl);
      // A column change re-projects, re-anchors, and clears measurements itself.
      if (columnCount !== previousColumnCount) return;
      rowHeightMap = new Map();
      rebuildPositionsFrom(0);
      pendingLayoutAnchor = anchor;
      forceRowMeasurement = true;
      scheduleRowMeasurement();
    });
  });

  // The host replaces the cards group when previews arrive. Keep only scalar
  // structure dependencies here; mounted rows read current records by index.
  const sequenceRevision = $derived(cards.sequenceRevision);
  const groupRevision = $derived(cards.groupRevision);
  const materializedCount = $derived(rowSource.length);
  const arrangementIdentity = $derived(taskMode
      ? ["tasks", projection.taskSort?.field ?? "", projection.taskSort?.direction ?? "", projection.taskGroup?.dimension ?? "", projection.taskGroup?.timeGranularity ?? ""].join("\u0000")
      : [scope.draw?.active ? `draw:${scope.draw.revision}` : "browse", projection.sortField, projection.sortDirection, projection.group.dimension, projection.group.propertyKey ?? "", projection.group.timeGranularity ?? "", projection.group.orderBy, projection.group.orderDirection].join("\u0000"));
  const browseFilterMode = $derived(resolveBrowseFilterMode(scope, projection.activeFilterTags.length, nav.propertyFilterCount));

  $effect(() => {
    void panelModel;
    void sequenceRevision;
    void groupRevision;
    void materializedCount;
    const nextScopeIdentity = scopeIdentity;
    const nextArrangementIdentity = arrangementIdentity;
    const nextBrowseFilterMode = browseFilterMode;
    const columns = columnCount;
    untrack(() => {
      const scopeChanged = nextScopeIdentity !== lastProjectedScopeIdentity;
      const arrangementChanged = lastArrangementIdentity !== null && nextArrangementIdentity !== lastArrangementIdentity;
      const browseFilterSwitched = isBrowseFilterSwitch(lastBrowseFilterMode, nextBrowseFilterMode); lastBrowseFilterMode = nextBrowseFilterMode;
      lastProjectedScopeIdentity = nextScopeIdentity; lastArrangementIdentity = nextArrangementIdentity;
      if (scopeChanged) {
        // Keep old rows mounted through load start. On the complete scope
        // snapshot, reset scroll and project the replacement directly so no
        // empty row frame can appear between the two scopes.
        lastRequestIdentity = null;
        pendingLayoutAnchor = null;
        snippetInteraction = null;
        rowHeightMap = new Map();
        rowPositions = [];
        totalHeight = 0;
        applyScrollTop(0);
      } else if (arrangementChanged || browseFilterSwitched) {
        pendingLayoutAnchor = null; applyScrollTop(0);
      } else if (projectedRows.length > 0 && pendingLayoutAnchor === null) {
        // Ungrouped reorders hold the viewport position, as they did before
        // groups existed; only a grouped layout needs the card/group ref.
        pendingLayoutAnchor = captureLayoutAnchor({
          scrollTop, listPaddingTop, rowPositions, rows: projectedRows,
          preferCardIndex: isFlatLayout(projectedRows),
        });
      }
      projectedRows = projectPanelRows(rowSource, groupSegments, columns);
      rebuildPositionsFrom(0);
    });
  });

  $effect(() => {
    if (cards.loading || taskMode || queryMode) {
      lastRequestIdentity = null;
      return;
    }
    if (!viewportEl || viewportWidth === 0 || hydratePaths.length === 0) return;
    const viewportRequest = createViewportRequest(
      cards.generation, cards.hydrationRevision, viewportBounds.start, viewportBounds.end, hydratePaths,
    );
    const request = { ...viewportRequest.request, visibleStart: actualVisibleBounds.start, visibleEnd: actualVisibleBounds.end };
    const identity = `${viewportRequest.identity}:${request.visibleStart}:${request.visibleEnd}`;
    if (identity === lastRequestIdentity) return;
    lastRequestIdentity = identity;
    onHydrateViewport?.(request);
  });

  $effect(() => {
    if (pendingLayoutAnchor && viewportEl) {
      const resolved = resolveAnchoredScrollTop({
        anchor: pendingLayoutAnchor,
        rows: projectedRows,
        rowPositions,
      });
      if (resolved !== null) {
        const next = clampLayoutScrollTop(resolved, totalHeight, viewportHeight);
        if (next !== scrollTop) applyScrollTop(next);
      }
      pendingLayoutAnchor = null;
    }
  });

  $effect(() => {
    if (rowSource.length === 0 && groupSegments.length === 0 && pendingLayoutAnchor) {
      pendingLayoutAnchor = null;
    }
  });

  $effect(() => {
    if (viewportWidth === 0 && viewportEl) {
      syncViewportMetrics(viewportEl);
    }
  });

  // Task cards use a wider minimum column width, read only on viewport sync.
  let lastSyncedTaskMode: boolean | null = null;
  $effect(() => {
    const mode = taskMode;
    untrack(() => {
      const previous = lastSyncedTaskMode;
      lastSyncedTaskMode = mode;
      if (previous !== null && previous !== mode && viewportEl) syncViewportMetrics(viewportEl);
    });
  });

  function getRowCards(row: ProjectedCardRow): NoteCardRecord[] {
    return cardRecords.slice(row.startIndex, row.endIndex);
  }

  /** Same-id task refreshes keep the projected rows; read current content by index. */
  function getRowTasks(row: ProjectedCardRow): TaskCardRecord[] {
    return taskRecords.slice(row.startIndex, row.endIndex);
  }

  function getCardImage(path: string): CardImageState | undefined {
    if (searchActive) return undefined;
    const committed = cards.loading || images.generation === undefined || images.generation === cards.generation;
    return (committed ? images.byPath[path] : undefined)
      ?? (cards.loading ? undefined : resolveImagePlaceholder?.(path, cards.generation));
  }

  function rowNeedsMeasuredHeight(row: ProjectedRow): boolean {
    return taskMode || row.kind === "group-header" || getRowCards(row).every((card) => card.hydrated || card.searchPreview?.status === "pending");
  }

  function getGroupHeaderId(segmentIndex: number): string {
    return `${panelInstanceId}-group-${segmentIndex}`;
  }

  function getGroupAriaLabel(segmentIndex: number): string {
    const segment = groupSegments[segmentIndex];
    return segment ? strings.sortGroup.groupHeaderAria(segment.label, segment.count) : "";
  }

  function collapsesPinnedHeader(key: string): boolean {
    const segment = stickyGroupHeader ? groupSegments[stickyGroupHeader.segmentIndex] : undefined;
    return segment?.key === key && !segment.collapsed;
  }

  function handleGroupToggle(key: string): void {
    const rowIndex = projectedRows.findIndex((row) => row.kind === "group-header" && row.key === `h:${key}`);
    const row = projectedRows[rowIndex];
    const anchor = captureRowAnchor({ scrollTop, rowPositions, rows: projectedRows, rowIndex });
    // A pinned header has already left the viewport. Collapsing it parks that
    // header on the pin line, so the next group follows with no jump into later cards.
    pendingLayoutAnchor = anchor && row?.kind === "group-header" && collapsesPinnedHeader(key)
      ? {
          ref: anchor.ref,
          offset: pinnedHeaderAnchorOffset({
            listPaddingTop,
            followingHeaderLead,
            segmentIndex: row.segmentIndex,
          }),
        }
      : anchor;
    onGroupCollapseCommand?.({ command: "toggle", key });
  }

  function handleSearchSnippetsCommand(payload: { path: string; command: "expand" | "more" | "collapse" }): void {
    const rowIndex = projectedRows.findIndex(row => row.kind === "cards" && row.paths.includes(payload.path));
    const rowAnchor = captureRowAnchor({ scrollTop, rowPositions, rows: projectedRows, rowIndex });
    snippetInteraction = rowAnchor ? {
      anchor: { ref: { kind: "card", path: payload.path }, offset: rowAnchor.offset },
      preview: cardRecords.find(card => card.path === payload.path)?.searchPreview,
      identity: scopeIdentity, query: search.committedQuery,
    } : null;
    onSearchSnippetsCommand?.(payload);
  }

  const mountedRows = new Map<string, { node: HTMLDivElement; row: ProjectedRow }>();
  let forceRowMeasurement = false;
  let measureWindow: Window | null = null;
  const pendingRowSizes = new Map<string, { row: ProjectedRow; height: number }>();
  let measureFrame: number | null = null;
  function scheduleRowMeasurement(): void {
    if (measureFrame !== null) return;
    measureWindow = viewportEl?.ownerDocument.defaultView ?? window;
    measureFrame = measureWindow.requestAnimationFrame(flushRowSizes);
  }
  $effect(() => {
    void cardRecords;
    void taskRecords;
    void pendingTaskIds;
    // A hydrated single-line/empty preview may have the same height as its
    // loading text. Recheck it even when ResizeObserver has no new size event.
    forceRowMeasurement = true;
    scheduleRowMeasurement();
  });
  function flushRowSizes(): void {
    measureFrame = null;
    if (forceRowMeasurement) {
      forceRowMeasurement = false;
      for (const [key, item] of mountedRows) if (rowNeedsMeasuredHeight(item.row)) {
        const height = item.node.getBoundingClientRect().height;
        if (height > 0) pendingRowSizes.set(key, { row: item.row, height });
      }
    }
    let first = projectedRows.length;
    let interactionAnchor: { ref: RowAnchorRef; offset: number } | null = null;
    if (snippetInteraction) {
      const path = snippetInteraction.anchor.ref.kind === "card" ? snippetInteraction.anchor.ref.path : "";
      const preview = cardRecords.find(card => card.path === path)?.searchPreview;
      if (snippetInteraction.identity !== scopeIdentity || snippetInteraction.query !== search.committedQuery || !preview) snippetInteraction = null;
      else if (preview !== snippetInteraction.preview && preview.status !== "pending") {
        interactionAnchor = snippetInteraction.anchor;
        snippetInteraction = null;
      }
    }
    const anchor = interactionAnchor ?? pendingLayoutAnchor ?? captureLayoutAnchor({ scrollTop, listPaddingTop, rowPositions, rows: projectedRows, preferCardIndex: false });
    for (const [key, item] of pendingRowSizes) {
      const current = projectedRows[item.row.index];
      if (current?.key !== key || !rowNeedsMeasuredHeight(current)) continue;
      const oldHeight = rowHeightMap.get(key) ?? estimatedRowHeight;
      if (oldHeight !== item.height) { rowHeightMap.set(key, item.height); first = Math.min(first, current.index); }
    }
    pendingRowSizes.clear();
    if (first === projectedRows.length) return;
    const layout = buildRowPositions(projectedRows, rowHeightMap, estimatedRowHeight, rowPositions, first);
    rowPositions = layout.positions; totalHeight = layout.totalHeight;
    const resolved = anchor && resolveAnchoredScrollTop({ anchor, rows: projectedRows, rowPositions });
    if (viewportEl) applyScrollTop(clampLayoutScrollTop(resolved ?? scrollTop, totalHeight, viewportHeight));
    pendingLayoutAnchor = null;
  }
  onDestroy(() => {
    if (measureFrame !== null) measureWindow?.cancelAnimationFrame(measureFrame);
    pendingRowSizes.clear(); mountedRows.clear();
  });
  function measureRow(node: HTMLDivElement, row: ProjectedRow): { update: (nextRow: ProjectedRow) => void; destroy: () => void } {
    let currentRow = row;
    mountedRows.set(row.key, { node, row });
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (!rowNeedsMeasuredHeight(currentRow)) continue;
        const height = entry.borderBoxSize && entry.borderBoxSize.length > 0
          ? entry.borderBoxSize[0].blockSize : entry.target.getBoundingClientRect().height;
        if (height > 0) pendingRowSizes.set(currentRow.key, { row: currentRow, height });
      }
      if (pendingRowSizes.size) scheduleRowMeasurement();
    });
    resizeObserver.observe(node);
    return { update(nextRow) { mountedRows.delete(currentRow.key); currentRow = nextRow; mountedRows.set(nextRow.key, { node, row: nextRow }); }, destroy() { resizeObserver.disconnect(); pendingRowSizes.delete(currentRow.key); mountedRows.delete(currentRow.key); } };
  }

  function isLastRow(rowIndex: number): boolean {
    return rowIndex === projectedRows.length - 1;
  }

  function getRowClass(rowIndex: number): string {
    return `fce-wall-row${rowIndex === 0 ? " is-first" : ""}${isLastRow(rowIndex) ? " is-last" : ""}`;
  }

  function getTopPaddingStyle(): string {
    return getSpacerStyle(topPadding);
  }

  function getBottomPaddingStyle(): string {
    return getSpacerStyle(bottomPadding);
  }

  let readingPositionTimer: number | undefined;
  let readingPositionWindow: Window | null = null;
  onDestroy(() => readingPositionWindow?.clearTimeout(readingPositionTimer));

  function saveSettledPosition(): void {
    const remaining = userScrollLockUntilMs - Date.now();
    if (remaining > 0 && readingPositionWindow) {
      readingPositionTimer = readingPositionWindow.setTimeout(saveSettledPosition, remaining);
    } else {
      readingPositionTimer = undefined;
      onReadingPositionChange?.();
    }
  }

  function handleScroll(): void {
    if (!viewportEl) {
      return;
    }

    // applyScrollTop already recorded programmatic moves before their DOM scroll event.
    if (!isAdjustingScroll && viewportEl.scrollTop !== scrollTop) {
      markUserScrolling();
      if (onReadingPositionChange && readingPositionTimer === undefined) {
        readingPositionWindow = viewportEl.ownerDocument.defaultView ?? window;
        readingPositionTimer = readingPositionWindow.setTimeout(saveSettledPosition, USER_SCROLL_LOCK_MS);
      }
    }

    scrollTop = viewportEl.scrollTop;
    viewportHeight = viewportEl.clientHeight;
    listScrollbarWidth = Math.max(0, viewportEl.offsetWidth - viewportEl.clientWidth);
  }

  function handleStickyWheel(event: WheelEvent): void {
    if (!viewportEl || event.deltaY === 0) {
      return;
    }

    viewportEl.scrollTop += event.deltaY;
  }

  function measureStickyHeader(node: HTMLElement): { destroy: () => void } {
    const read = (): void => {
      const height = Math.round(node.offsetHeight);
      if (height > 0 && height !== stickyHeaderHeight) {
        stickyHeaderHeight = height;
      }
    };

    read();
    const resizeObserver = new ResizeObserver(read);
    resizeObserver.observe(node);

    return {
      destroy() {
        resizeObserver.disconnect();
      },
    };
  }
</script>

<div
  style={taskDateColorStyle(appearance.taskDateColors) + " " + viewModeColorStyle(appearance.viewModeColors)}
  data-fce-device={runtimeDevice}
  class="fce-shell {dragNavigation ? 'is-drag-navigation' : ''} {bulk.bulkMode ? 'is-bulk-mode' : ''} {showNavigation && nav.layoutMode === 'single' ? 'is-single' : 'is-dual'} {showNavigation && displayedNav.visible ? 'is-nav-visible' : 'is-nav-hidden'}"
  data-fce-font-size={appearance.uiFontSize ?? "default"}
  data-fce-density={appearance.uiDensity ?? "default"}
  data-fce-card-style={appearance.cardStyle ?? "default"}
  use:bindShell
>
  {#if showNavigation}
  <NavigationPane
    {dragSession} {onDropCards}
    {strings}
    nav={displayedNav}
    {scope}
    activeFilterTags={projection.activeFilterTags}
    onFolderAction={handleFolderAction}
    onFilterChange={handleFilterChange}
    {onPropertyCommand}
    onIncludeSubfoldersChange={handleIncludeSubfoldersChange}
    onBoxCommand={handleBoxCommand}
    onNavContextMenu={handleNavContextMenu}
    {onNavigationIntent}
    onNavPaneResize={handleNavPaneResize}
    onToggleNavPane={handleToggleNavPane}
  />
  {/if}
  <div use:bindRegion class="fce-main-pane {bulk.bulkMode ? 'is-bulk-mode' : ''}">
  <Toolbar
    {initialSearchOpen} {onSearchOpenChange} {stream} {onStreamMenu} {onStreamClose}
    {runtimeDevice}
    {attachSearchHistorySuggest}
    {strings}
    {scope}
    {search}
    {projection}
    visibleGroupProperties={nav.visibleGroupProperties ?? []}
    {bulk}
    boxSummaries={nav.boxSummaries}
    navVisible={workspaceNavVisible ?? nav.visible}
    onToggleNavPane={handleToggleNavPane}
    tooltipSide={nav.tooltipSide}
    onToolbarAction={handleToolbarAction}
    onSortChange={handleSortChange}
    onGroupChange={handleGroupChange}
    onGroupCollapseCommand={handleGroupCollapseCommand}
    {onViewModeChange}
    {onTaskSortChange}
    {onTaskGroupChange}
    onSearchQueryChange={handleSearchQueryChange}
    onSearchQueryReset={handleSearchQueryReset}
    {onSearchFieldScopeChange}
    {onSearchSortChange}
    {onSearchHistoryCommand}
    onBoxCommand={handleBoxCommand}
  />
  {#if taskMode && taskTip && !taskTipClosed}
    <div class="fce-task-editing-tip">
      <div>
        <div>{strings.tasks.view.tipPath}</div>
        {#if taskTip.editing}
          <div><strong>{strings.settingTab.enhancedTaskEditingName}</strong> {strings.tasks.view.editingTip}</div>
        {/if}
        {#if taskTip.created || taskTip.done}
          <div><strong>{strings.settingTab.groups.automatic}</strong> {strings.tasks.view.automaticTip(taskTip.created, taskTip.done)}</div>
        {/if}
        <button type="button" class="fce-task-tip-dismiss" onclick={() => {
          taskTipClosed = true;
          onDismissTaskEditingTip?.();
        }}>{strings.tasks.view.dismissTip}</button>
      </div>
      <button type="button" class="clickable-icon" aria-label={strings.icons.close} onclick={() => taskTipClosed = true}>×</button>
    </div>
  {/if}
  {#if queryMode}
    {#if panelState.queryEditor}
      {#key scope.activeBoxId ?? "browse"}
        <QueryEditor state={panelState.queryEditor} language={panelState.queryEditor.language}
          onAction={event => onQueryAction?.(event)} />
      {/key}
    {/if}
  {:else}
  <div class="fce-list-frame">
  <div
    class="fce-list {bulk.bulkMode ? 'is-bulk-mode' : ''}"
    class:is-task-stream={taskMode}
    bind:this={viewportEl}
    use:bindViewport
    onscroll={handleScroll}
    onwheel={markUserScrolling}
    aria-busy={cards.loading || taskBuilding}
  >
    {#if taskBuilding}
      <div class="fce-empty fce-task-building" role="status">
        <div class="fce-task-skeleton" aria-hidden="true">
          <span class="fce-task-skeleton-line"></span>
          <span class="fce-task-skeleton-line"></span>
          <span class="fce-task-skeleton-line"></span>
        </div>
        <div>{strings.tasks.view.building}</div>
      </div>
    {:else if taskMode && taskRecords.length === 0 && groupSegments.length === 0}
      <div class="fce-empty fce-task-empty" data-empty-reason={taskFiltered ? "filtered" : "scope"}>
        {#if taskFiltered}
          <div>{strings.tasks.view.emptyFiltered}</div>
          {#if (projection.taskFilters?.status ?? "all") !== "all" || projection.taskFilters?.date}
            <button type="button" onclick={() => handleToolbarAction({ action: "task-clear-filters" })}>{strings.tasks.tools.clear}</button>
          {/if}
          {#if scope.browseFilterState?.canClearEmptyResult}
            <button type="button" onclick={() => handleToolbarAction({ action: "clear-browse-filters" })}>{strings.toolbar.clearBrowseFilters}</button>
          {/if}
        {:else}
          <div>{strings.tasks.view.emptyScope}</div>
        {/if}
      </div>
    {:else if !taskMode && cards.loading && cardRecords.length === 0}
      <div class="fce-empty">{strings.panel.loadingCards}</div>
   {:else if !taskMode && cardRecords.length === 0 && groupSegments.length === 0}
    {#if isBlockedSearchState(search)}
      <div class="fce-empty fce-search-blocked">
        <div class="fce-search-blocked-title">{strings.panel.searchBlockedTitle}</div>
        <div class="fce-search-blocked-status">
          {strings.panel.searchBlockedStatusPrefix} {getBlockedSearchLabel(search)}
        </div>
      </div>
    {:else}
      <div class="fce-empty">
        <div>{scope.emptyStateMessage}</div>
        {#if scope.browseFilterState?.canClearEmptyResult}
          <button type="button" onclick={() => handleToolbarAction({ action: "clear-browse-filters" })}>{strings.toolbar.clearBrowseFilters}</button>
        {/if}
      </div>
    {/if}
    {:else}
      <div class="fce-virtual-spacer" style={getTopPaddingStyle()}></div>
      {#each visibleRows as row (row.key)}
        {#if row.kind === "group-header"}
          <!-- Segments render a frame ahead of the projection effect, so a shrinking table can briefly orphan a header row. -->
          {@const segment = groupSegments[row.segmentIndex]}
          {@const pinnedSource = stickyGroupHeader?.headerRowIndex === row.index}
          <div
            class="fce-wall-group-row"
            class:is-following={row.segmentIndex > 0}
            class:is-pinned-source={pinnedSource}
            aria-hidden={pinnedSource ? true : undefined}
            use:measureRow={row}
          >
            {#if segment}
              <GroupHeaderRow
                {segment}
                {strings}
                headerId={pinnedSource ? "" : getGroupHeaderId(row.segmentIndex)}
                onMenu={taskMode ? (key, anchor, position) => handleToolbarAction({ action: "task-group-menu", groupKey: key, anchor, position }) : undefined}
                taskCount={taskMode ? cards.taskGroupCounts?.[segment.key] : undefined}
                onToggle={handleGroupToggle}
              />
            {/if}
          </div>
        {:else}
        <div
          class={getRowClass(row.index)}
          use:measureRow={row}
          role={row.segmentIndex === -1 ? undefined : "group"}
          aria-labelledby={row.segmentIndex === -1 ? undefined : `${panelInstanceId}-row-${row.index}-label`}
        >
          {#if row.segmentIndex !== -1}<span class="fce-sr-only" id={`${panelInstanceId}-row-${row.index}-label`}>{getGroupAriaLabel(row.segmentIndex)}</span>{/if}
          <div class="fce-wall-row-grid" style={`--fce-column-count: ${columnCount};`}>
            {#if taskMode}
              {#each getRowTasks(row) as task (task.path)}
                <TaskCardItem
                  {task}
                  today={todayIso}
                  {strings}
                  {appearance}
                  pendingIds={pendingTaskIds}
                  pendingStatuses={cards.pendingTaskStatuses}
                  touch={runtimeDevice !== "desktop"}
                  searchQuery={search.committedQuery}
                  {onTaskToggle}
                  {onTaskDate}
                  {onTaskOpen}
                  {onTaskContextMenu}
                />
              {/each}
            {:else}
            {#each getRowCards(row) as card (card.path)}
              <CardItem
                {card}
                {dragSession} resolveCardDragPaths={cardDragPaths}
                nativeFileDrag={panelState.capabilities?.nativeFileDrag ?? false}
                editorDrop={panelState.capabilities?.editorDrop ?? false}
                {strings}
                {appearance}
                {onCardIcon}
                image={getCardImage(card.path)}
                {onImageReveal}
                pinnedPaths={projection.pinnedPaths}
                searchQuery={search.committedQuery}
                bulkMode={bulk.bulkMode}
                searchMatchCount={showSearchMatchCounts ? (cards.searchMatchCountsByPath[card.path] ?? 0) : 0}
                bulkSelected={bulk.bulkMode && bulk.selectedPaths.includes(card.path)}
                selected={cards.selectedPath === card.path}
                onOpenNote={handleCardOpenNote}
                {onToggleReferences}
                onSearchSnippetsCommand={handleSearchSnippetsCommand}
                onBulkSelectCard={handleCardBulkSelect}
                onCardContextMenu={handleCardContextMenu}
                onPinToggle={handleCardPinToggle}
                onCardHoverLink={handleCardHoverLink}
                {onCardDragStart}
              />
            {/each}
            {/if}
          </div>
        </div>
        {/if}
      {/each}
      <div class="fce-virtual-spacer" style={getBottomPaddingStyle()}></div>
    {/if}
  </div>
  {#if stickyGroupHeader}
    {@const segment = groupSegments[stickyGroupHeader.segmentIndex]}
    {#if segment}
      <div
        class="fce-sticky-group-header"
        style={`transform: translateY(${stickyGroupHeader.offset}px); right: ${listScrollbarWidth}px`}
        onwheel={handleStickyWheel}
      >
        <div class="fce-sticky-group-header-bar" use:measureStickyHeader>
          <GroupHeaderRow
            {segment}
            {strings}
            headerId={getGroupHeaderId(stickyGroupHeader.segmentIndex)}
            onMenu={taskMode ? (key, anchor, position) => handleToolbarAction({ action: "task-group-menu", groupKey: key, anchor, position }) : undefined}
            taskCount={taskMode ? cards.taskGroupCounts?.[segment.key] : undefined}
            onToggle={handleGroupToggle}
          />
        </div>
      </div>
    {/if}
  {/if}
  </div>
  {/if}
  </div>
</div>
