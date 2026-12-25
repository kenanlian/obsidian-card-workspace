import type {
  SearchFieldScope,
  SearchQueryExecutionState,
  SearchQueryResult,
  SearchMatchField,
  SearchService,
  SearchServiceSnapshot,
} from "../../search";
import { deleteSearchHistory, recordSearchHistory } from "../../search-history";
import type { DefaultViewMode } from "../../settings";
import { AsyncEpoch, type EpochToken } from "../async-epoch";
import { scopesEqual, type CardScope } from "../scope";
import type { PipelineSearchInput, SearchStatus, SearchHistoryCommand, SearchQueryResetSource, SearchResultSort } from "../types";
import type { DisposableController, DisposeReport, ViewContext } from "../view-context";

const SEARCH_DEBOUNCE_MS = 120;

export interface SearchControllerDeps {
  context: ViewContext;
  initialSearchOptions?: { fieldScope: SearchFieldScope; sort: SearchResultSort };
  getSearchService: () => SearchService | null;
  getSearchSnapshot: () => SearchServiceSnapshot | null;
  subscribeSearchSnapshots: (
    listener: (snapshot: SearchServiceSnapshot) => void,
  ) => () => void;
  publishSearchProjection: () => void;
  prepareSearchProjection?: (query: string, result: SearchQueryResult, revision: number, isCurrent: () => boolean) => Promise<() => void>;
  /** When omitted, the scope is treated as settled. */
  isScopeSettled?: () => boolean;
  /**
   * Task mode filters task text locally: the query still debounces and
   * commits, but the indexed search service is never queried.
   */
  isTaskMode?: () => boolean;
  isQueryMode?: () => boolean;
}

/** Options for {@link SearchController.refreshProjection}. */
export interface SearchRefreshOptions {
  /**
   * When false, suppresses the ordinary intermediate panel publication so a
   * coordinating caller can publish one coherent final batch itself. Default
   * true, preserving every existing caller's publishing behavior.
   */
  readonly publish?: boolean;
  /**
   * Load orchestration refreshes a finished base while `isScopeSettled()` is
   * still false. User-driven refreshes omit this and wait for the settled publish.
   */
  readonly allowUnsettled?: boolean;
}

/** Owns one view's indexed-search runtime, including both stale-result guards. */
export class SearchController implements DisposableController {
  private cardQuery = "";
  private taskQuery = "";
  private fieldScope: SearchFieldScope;
  private committedFieldScope: SearchFieldScope = "all";
  private sort: SearchResultSort;
  private inputRevision = 0;
  private endedInputRevision = 0;
  /** Query represented by `execution` / `orderedPaths` and the visible-card projection. */
  private committedQuery = "";
  private execution: SearchQueryExecutionState = "indexed-unavailable";
  private orderedPaths: string[] | undefined;
  private matchCountsByPath: Record<string, number> = {};
  private matchFieldsByPath: Record<string, SearchMatchField[]> = {};
  private contentRevision = 0;
  private status: SearchStatus = "idle";
  private focusToken = 0;
  private snapshot: SearchServiceSnapshot | null = null;
  private snapshotUnsubscribe: (() => void) | null = null;
  private debounceTimer: ReturnType<Window["setTimeout"]> | null = null;
  private readonly requestEpoch = new AsyncEpoch();
  private readonly snapshotEpoch = new AsyncEpoch();
  /** Stream the indexed state was last reconciled for; see {@link syncViewMode}. */
  private mode: DefaultViewMode = "cards";

  constructor(private readonly deps: SearchControllerDeps) {
    this.fieldScope = deps.initialSearchOptions?.fieldScope ?? "all";
    this.sort = deps.initialSearchOptions?.sort ?? "relevance";
  }

  private get context(): ViewContext {
    return this.deps.context;
  }

  private scopeSettled(): boolean {
    return this.deps.isScopeSettled?.() !== false;
  }

  private isTaskMode(): boolean {
    return this.deps.isTaskMode?.() === true;
  }

  private isQueryMode(): boolean {
    return this.deps.isQueryMode?.() === true;
  }

  private activeMode(): DefaultViewMode {
    return this.isQueryMode() ? "query" : this.isTaskMode() ? "tasks" : "cards";
  }

  private get query(): string {
    return this.isQueryMode() ? "" : this.isTaskMode() ? this.taskQuery : this.cardQuery;
  }

  private set query(value: string) {
    if (this.isTaskMode()) this.taskQuery = value;
    else this.cardQuery = value;
  }

  getCardQuery(): string { return this.cardQuery; }
  getTaskQuery(): string { return this.taskQuery; }

  /** Restore both drafts silently. The caller coordinates the next projection. */
  restoreQueries(card: string, task: string): void {
    this.cardQuery = card;
    this.taskQuery = task;
    this.mode = this.activeMode();
    this.endedInputRevision = this.inputRevision;
    this.resetForLoad();
  }

  /** Cancel old work and restore the destination stream's own search draft. */
  syncViewMode(): void {
    const mode = this.activeMode();
    if (mode === this.mode) return;
    this.mode = mode;
    this.endedInputRevision = this.inputRevision;
    this.clearDebounce();
    this.requestEpoch.bump();
    if (mode === "cards" && this.query.trim() && this.isIndexReady()) {
      // Keep browse cards visible until a ready index supplies the full result.
      this.setCommittedQuery("");
      this.execution = this.derivePendingExecution();
      this.orderedPaths = undefined;
      this.clearMatchCounts();
      this.status = this.deriveStatus();
      void this.refreshProjection();
      return;
    }
    this.commitPendingProjection();
    this.status = this.deriveStatus();
  }

  getQuery(): string {
    return this.query;
  }

  getCommittedQuery(): string {
    return this.committedQuery;
  }

  getFieldScope(): SearchFieldScope { return this.fieldScope; }
  getSort(): SearchResultSort { return this.sort; }
  getContentRevision(): number { return this.contentRevision; }
  isCommittedQueryCurrent(): boolean {
    return this.query.trim() === this.committedQuery
      && (!this.committedQuery || this.fieldScope === this.committedFieldScope);
  }
  getMatchFields(path: string): readonly SearchMatchField[] | undefined { return this.matchFieldsByPath[path]; }

  private invalidateSearchPreviews(advanceContent: boolean = false): void {
    if (advanceContent) this.contentRevision += 1;
    this.context.store.advanceHydrationRevision();
    this.context.store.patchCardPreviews(this.context.store.getBaseCards()
      .filter((card) => card.searchPreview !== undefined).map((card) => ({
        path: card.path, patch: {
          searchPreview: undefined,
          hydrated: card.previewHtml.length > 0 || card.previewMode === "placeholder",
        },
      })));
  }

  private setCommittedQuery(query: string): void {
    query = query.trim();
    const changed = this.committedQuery !== query || (query !== "" && this.committedFieldScope !== this.fieldScope);
    this.committedQuery = query;
    this.committedFieldScope = this.fieldScope;
    if (changed) this.invalidateSearchPreviews();
  }

  getStatus(): SearchStatus {
    return this.status;
  }

  getMatchCountsByPath(): Record<string, number> {
    return this.matchCountsByPath;
  }

  getSnapshot(): SearchServiceSnapshot | null {
    return this.snapshot;
  }

  getFocusToken(): number {
    return this.focusToken;
  }

  bumpFocusToken(): void {
    this.focusToken += 1;
    this.context.publishGroups("search");
  }

  buildPipelineSearchInput(): PipelineSearchInput {
    if (this.execution !== "indexed-ready") {
      return { query: this.committedQuery, execution: this.execution };
    }

    return {
      query: this.committedQuery,
      execution: this.execution,
      orderedPaths: this.orderedPaths ?? [],
      ...(this.sort !== "relevance" ? { sort: this.sort, matchCountsByPath: this.matchCountsByPath } : {}),
    };
  }

  initializeSnapshotState(): void {
    this.clearSnapshotSubscription();
    this.applySnapshot(this.deps.getSearchSnapshot(), false);
    this.snapshotUnsubscribe = this.deps.subscribeSearchSnapshots((snapshot) => {
      this.applySnapshot(snapshot, true);
    });
  }

  onSearchSnapshot(snapshot: SearchServiceSnapshot): void {
    this.applySnapshot(snapshot, true);
  }

  private applySnapshot(snapshot: SearchServiceSnapshot | null, publish: boolean): void {
    const previous = this.snapshot;
    this.snapshot = snapshot;
    if (this.activeMode() !== "cards") {
      // Card mode re-evaluates index health on return.
      this.status = this.deriveStatus();
      if (publish) this.context.publishGroups("search");
      return;
    }
    const ready = this.isIndexReady();
    const wasReady = previous?.initialized && !previous.disposed && previous.mode === "indexed" && previous.status === "ready";
    const sameIndex = previous?.indexGeneration === snapshot?.indexGeneration;
    const sameContent = previous?.contentRevision === snapshot?.contentRevision
      && previous?.matchCountRevision === snapshot?.matchCountRevision;
    if (ready && wasReady && sameIndex && sameContent) {
      this.status = this.deriveStatus();
      if (publish) this.context.publishGroups("search");
      return;
    }
    this.snapshotEpoch.bump();
    this.requestEpoch.bump();
    if (ready && wasReady && sameIndex) {
      // Incremental updates and newly available counts retain unaffected previews.
      this.status = this.deriveStatus();
      if (publish) this.context.publishGroups("search");
    } else {
      if (this.query.trim() || this.committedQuery.trim()) this.invalidateSearchPreviews(true);
      this.setCommittedQuery(this.query);
      this.clearMatchCounts();
      this.execution = this.derivePendingExecution();
      this.orderedPaths = undefined;
      this.status = this.deriveStatus();
      if (publish) this.deps.publishSearchProjection();
    }
    if (this.query.trim() && ready) void this.refreshProjection();
  }

  private clearSnapshotSubscription(): void {
    this.snapshotUnsubscribe?.();
    this.snapshotUnsubscribe = null;
  }

  onFieldScopeChange(fieldScope: SearchFieldScope): void {
    if (fieldScope === this.fieldScope || this.activeMode() !== "cards") return;
    this.fieldScope = fieldScope;
    this.clearDebounce();
    this.requestEpoch.bump();
    this.context.publishGroups("search");
    this.context.onBrowseChange?.();
    void this.refreshProjection();
  }

  onSortChange(sort: SearchResultSort): void {
    if (sort === this.sort || this.activeMode() !== "cards") return;
    this.sort = sort;
    if (this.scopeSettled() && this.committedQuery && this.execution === "indexed-ready") {
      this.deps.publishSearchProjection();
    } else {
      this.context.publishGroups("search");
    }
    this.context.onBrowseChange?.();
  }

  onQueryChange(detail: { query?: unknown }): void {
    if (this.isQueryMode()) return;
    const nextQuery = typeof detail.query === "string" ? detail.query : "";
    if (nextQuery === this.query) {
      return;
    }

    this.query = nextQuery;
    this.context.onBrowseChange?.();
    this.inputRevision += 1;
    this.requestEpoch.bump();
    this.status = this.deriveStatus();
    if (!this.scopeSettled()) {
      this.context.publishGroups("cards", "search");
      return;
    }

    if (this.isTaskMode()) {
      if (this.query.trim().length > 0) {
        this.context.publishGroups("cards", "search");
        this.scheduleDebouncedProjection();
        return;
      }
      this.clearDebounce();
      this.commitPendingProjection();
      this.deps.publishSearchProjection();
      return;
    }

    if (this.query.trim().length > 0) {
      if (this.isIndexReady()) {
        // Keep the last committed cards and highlights mounted while the next
        // ready-index query is inside the debounce window. Only the toolbar's
        // draft text changes now; the projection swaps atomically on success.
        this.context.publishGroups("cards", "search");
      } else {
        // A genuinely non-ready index must retain the indexed-only invariant:
        // non-empty queries block immediately rather than exposing browse data.
        this.commitPendingProjection();
        this.deps.publishSearchProjection();
      }
      this.scheduleDebouncedProjection();
      return;
    }

    this.clearDebounce();
    this.commitPendingProjection();
    this.deps.publishSearchProjection();
  }

  /** Automatic endings record at most once per edited input; Enter is explicit. */
  private recordQuery(explicit: boolean = false): void {
    if (!explicit && this.endedInputRevision === this.inputRevision) return;
    this.endedInputRevision = this.inputRevision;
    if (!this.query.trim()) return;
    this.persistHistory(recordSearchHistory(this.context.getSettings().searchHistory, this.query));
  }

  onHistoryCommand(detail: SearchHistoryCommand): void {
    if (this.isQueryMode()) return;
    switch (detail.command) {
      case "record":
        this.recordQuery(detail.source === "enter");
        return;
      case "select":
        this.onQueryChange({ query: detail.query });
        this.recordQuery(true);
        return;
      case "delete":
        this.endedInputRevision = this.inputRevision;
        this.persistHistory(deleteSearchHistory(this.context.getSettings().searchHistory, detail.query));
        return;
      case "clear":
        this.endedInputRevision = this.inputRevision;
        this.persistHistory([]);
        return;
    }
  }

  private persistHistory(history: string[]): void {
    // saveSettings installs memory synchronously before waiting for disk. Each
    // operation above reads the latest shared snapshot, including other views.
    void this.context.saveSettings({ searchHistory: history }).catch((error: unknown) => {
      console.warn("[Card Workspace] Search history save failed.", error);
    });
  }

  resetQuery(source?: SearchQueryResetSource): void {
    if (this.isQueryMode()) return;
    if (source === "collapse" || source === "clear-button") this.recordQuery();
    if (this.query.trim() || this.committedQuery.trim()) this.invalidateSearchPreviews();
    this.clearDebounce();
    this.requestEpoch.bump();
    const changed = this.query !== "";
    this.query = "";
    if (changed) this.context.onBrowseChange?.();
    this.inputRevision += 1;
    this.endedInputRevision = this.inputRevision;
    this.status = this.deriveStatus();
    this.commitPendingProjection();
    if (!this.scopeSettled()) {
      this.context.publishGroups("cards", "search");
      return;
    }
    this.deps.publishSearchProjection();
  }

  resetForLoad(): void {
    this.setCommittedQuery(this.query);
    this.execution = this.derivePendingExecution();
    this.orderedPaths = undefined;
    this.clearMatchCounts();
    this.clearDebounce();
    this.requestEpoch.bump();
    this.status = this.deriveStatus();
  }

  /**
   * Re-runs the current query against the current base-card candidates.
   *
   * Empty queries return immediately. State updates stay behind the existing
   * request/load/snapshot/query stale guards: a request that went stale (a
   * newer query, load, or search snapshot won the race) is dropped and cannot
   * overwrite the winning request, which owns its normal publication. With
   * `publish: false` the intermediate `publishSearchProjection` calls are
   * suppressed — including the failure fallback — so the caller can await the
   * silent state update and publish one coherent batch afterwards.
   */
  async refreshProjection(options: SearchRefreshOptions = {}): Promise<void> {
    if (this.isQueryMode()) return;
    if (options.allowUnsettled !== true && !this.scopeSettled()) return;
    const publish = options.publish !== false;
    if (this.isTaskMode()) {
      this.refreshTaskQuery(publish);
      return;
    }
    const query = this.query.trim();
    if (query.length === 0) {
      return;
    }

    const service = this.deps.getSearchService();
    if (!service) {
      this.fallBackToPendingExecution(publish);
      return;
    }

    const requestToken = this.requestEpoch.bump();
    const loadToken = this.context.epochs.load.token();
    const requestScope = this.context.store.getScope();
    const snapshotToken = this.snapshotEpoch.token();

    try {
      const result = await service.query({
        query,
        candidatePaths: this.context.store.getBaseCards().map((card) => card.path),
        ...(this.fieldScope === "title" ? { fieldScope: this.fieldScope } : {}),
      });

      if (!this.isRequestCurrent(requestToken, loadToken, requestScope, snapshotToken, query)) {
        return;
      }

      const isCurrent = () => this.isRequestCurrent(requestToken, loadToken, requestScope, snapshotToken, query);
      const installPrepared = result.execution === "indexed-ready" && options.allowUnsettled !== true && this.deps.prepareSearchProjection
        ? await this.deps.prepareSearchProjection(query, result,
          this.contentRevision, isCurrent)
        : undefined;
      if (!isCurrent()) return;
      this.execution = result.execution;
      this.setCommittedQuery(this.query);
      if (result.execution === "indexed-ready") {
        this.orderedPaths = result.orderedPaths ?? [];
        this.matchCountsByPath = { ...result.matchCountsByPath };
        this.matchFieldsByPath = { ...result.matchFieldsByPath };
      } else {
        this.orderedPaths = undefined;
        this.clearMatchCounts();
      }
      this.status = this.toRuntimeStatus(result);
      installPrepared?.();
      if (publish) {
        this.deps.publishSearchProjection();
      }
    } catch {
      if (!this.isRequestCurrent(requestToken, loadToken, requestScope, snapshotToken, query)) {
        return;
      }
      this.fallBackToPendingExecution(publish);
    }
  }

  /** Commits the draft as the local task query; a no-op once it is committed. */
  private refreshTaskQuery(publish: boolean): void {
    if (this.committedQuery === this.query.trim()) return;
    this.requestEpoch.bump();
    this.commitPendingProjection();
    this.status = this.deriveStatus();
    if (publish) {
      this.deps.publishSearchProjection();
    }
  }

  private fallBackToPendingExecution(publish: boolean = true): void {
    this.commitPendingProjection();
    this.status = this.deriveStatus();
    if (publish) {
      this.deps.publishSearchProjection();
    }
  }

  private isRequestCurrent(
    requestToken: EpochToken,
    loadToken: EpochToken,
    requestScope: CardScope,
    snapshotToken: EpochToken,
    requestQuery: string,
  ): boolean {
    return (
      this.activeMode() === "cards"
      && this.requestEpoch.isCurrent(requestToken)
      && this.context.epochs.load.isCurrent(loadToken)
      && scopesEqual(requestScope, this.context.store.getScope())
      && this.snapshotEpoch.isCurrent(snapshotToken)
      && requestQuery === this.query.trim()
    );
  }

  private deriveStatus(): SearchStatus {
    if (this.isQueryMode()) return "idle";
    if (this.isTaskMode()) {
      return this.query.trim().length === 0 ? "idle" : "ready";
    }
    return this.deriveIndexedStatus(this.query.trim().length === 0);
  }

  private deriveIndexedStatus(emptyQuery: boolean): SearchStatus {
    const snapshot = this.snapshot;
    if (!snapshot || !snapshot.initialized || snapshot.disposed) {
      return emptyQuery ? "idle" : "unavailable";
    }
    if (snapshot.status === "error") {
      return "error";
    }
    if (snapshot.status === "building") {
      if (snapshot.health.outcome === "rebuild-required") {
        return this.isStorageUnavailable(snapshot) ? "storage-unavailable" : "rebuild-required";
      }
      return "building";
    }
    return "ready";
  }

  private toRuntimeStatus(result: SearchQueryResult): SearchStatus {
    switch (result.execution) {
      case "indexed-ready": return "ready";
      case "indexed-building": return "building";
      case "indexed-rebuild-required": return "rebuild-required";
      case "indexed-storage-unavailable": return "storage-unavailable";
      case "indexed-error": return "error";
      case "indexed-unavailable":
      default: return "unavailable";
    }
  }

  private derivePendingExecution(): SearchQueryExecutionState {
    const snapshot = this.snapshot;
    if (!snapshot || !snapshot.initialized || snapshot.disposed) {
      return "indexed-unavailable";
    }
    if (snapshot.status === "error") {
      return "indexed-error";
    }
    if (snapshot.status === "building") {
      if (snapshot.health.outcome === "rebuild-required") {
        return this.isStorageUnavailable(snapshot)
          ? "indexed-storage-unavailable"
          : "indexed-rebuild-required";
      }
      return "indexed-building";
    }
    return "indexed-unavailable";
  }

  private isIndexReady(): boolean {
    return this.snapshot?.initialized === true
      && !this.snapshot.disposed
      && this.snapshot.mode === "indexed"
      && this.snapshot.status === "ready";
  }

  private commitPendingProjection(): void {
    this.setCommittedQuery(this.query);
    this.execution = this.derivePendingExecution();
    this.orderedPaths = undefined;
    this.clearMatchCounts();
  }

  private isStorageUnavailable(snapshot: SearchServiceSnapshot): boolean {
    return snapshot.health.persistence === "storage-unavailable"
      || snapshot.health.rebuildReason === "storage-unavailable";
  }

  clearMatchCounts(): void {
    this.matchCountsByPath = {};
    this.matchFieldsByPath = {};
  }

  clearDebounce(): boolean {
    if (this.debounceTimer === null) {
      return false;
    }
    this.context.getViewWindow().clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
    return true;
  }

  private scheduleDebouncedProjection(): void {
    this.clearDebounce();
    this.debounceTimer = this.context.getViewWindow().setTimeout(() => {
      this.debounceTimer = null;
      void this.refreshProjection();
    }, SEARCH_DEBOUNCE_MS);
  }

  dispose(): DisposeReport {
    const cancelledDebounce = this.clearDebounce();
    this.clearSnapshotSubscription();
    this.snapshot = null;
    this.cardQuery = "";
    this.taskQuery = "";
    this.committedQuery = "";
    this.fieldScope = "all";
    this.committedFieldScope = "all";
    this.sort = "relevance";
    this.execution = "indexed-unavailable";
    this.orderedPaths = undefined;
    this.clearMatchCounts();
    this.status = "idle";
    this.mode = "cards";
    this.requestEpoch.bump();
    this.snapshotEpoch.bump();
    return { cancelledDebounce };
  }
}
