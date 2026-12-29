import { hasPathAncestor } from "../../navigation-visibility";
import { getStreamViewConfig, getBrowseFilter, getQueryTree } from "../stream-browse-state";
import { moment } from "obsidian";
import type { GroupDimension, GroupSpec } from "../../card-grouping-settings";
import { normalizeTaskGroupSpec, normalizeTaskSortSpec } from "../../task-view-settings";
import type { TaskFileEntry } from "../../tasks";
import { boxGroupingRules, findCardBox } from "../card-boxes";
import {
  buildGroupBuckets,
  type CardGroupSegment,
  type GroupArrangement,
  type GroupBucket,
  type GroupLabels,
} from "../card-grouping";
import type { UiStrings } from "../../i18n";
import { collectScopeTagIndex, collectVaultTagIndex } from "../metadata-utils";
import { queryFiles, runPipeline, runTaskPipeline, stepsForScope, type PipelineContext, type TaskPipelineResult } from "../pipeline";
import { resolveSourceCapabilities } from "../source-capabilities";
import type { CardStreamMode, NoteCardRecord, PipelineSearchInput, Rule, TaskViewStatus } from "../types";
import type { ViewContext } from "../view-context";
import {
  FacetSnapshotCache, facetSourceKey, scopeTagDataEqual, type ScopeTagData,
} from "./facet-snapshot-cache";

export interface ProjectionControllerDeps {
  context: ViewContext;
  needsTagSources?: () => boolean;
  getSearchInput: () => PipelineSearchInput;
  getEffectivePinnedPaths: () => string[];
  getLoadKey: () => string | null;
  getGroupConfig: () => GroupSpec;
  getCollapsedGroupKeys: () => ReadonlySet<string>;
  /** Reconciles task-mode runtime (status, task reads) before every reprojection. */
  syncTaskView?: () => void;
  getTaskStatus?: () => TaskViewStatus;
  getTaskEntry?: (path: string) => TaskFileEntry | null;
  /** Committed local task-text query. */
  getTaskQuery?: () => string;
  getTaskCollapsedGroupKeys?: () => ReadonlySet<string>;
  onTaskSnapshotChange?: () => void;
  now?: () => Date;
  getFirstDayOfWeek?: () => number;
}

const EMPTY_TASK_RESULT: TaskPipelineResult = { cards: [], segments: [] };

/** Locale week start from the host moment instance; Monday when unavailable. */
export function resolveHostFirstDayOfWeek(): number {
  try {
    const day = (moment as unknown as { localeData?: () => { firstDayOfWeek?: () => unknown } })
      .localeData?.().firstDayOfWeek?.();
    return typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6 ? day : 1;
  } catch {
    return 1;
  }
}

const EMPTY_BUCKETS: ReadonlyMap<string, GroupBucket> = new Map<string, GroupBucket>();

/** Dimensions whose bucket resolution reads the metadata cache or the vault. */
function readsVaultMetadata(dimension: GroupDimension): boolean {
  return dimension === "tag" || dimension === "box-rule" || dimension === "property";
}

function segmentSignature(segments: readonly CardGroupSegment[]): string {
  return segments
    .map((segment) => `${segment.key}:${segment.visibleCount}:${segment.label}:${segment.collapsed}`)
    .join("|");
}

/**
 * Compares the stable `path + bucket key + label` signature of two full-set
 * bucket maps over the current base cards. Cardinality, per-card key/label
 * equality, and stale-path removal all count as movement.
 */
function bucketSignaturesDiffer(
  old: ReadonlyMap<string, GroupBucket>,
  fresh: ReadonlyMap<string, GroupBucket>,
  cards: readonly NoteCardRecord[],
): boolean {
  if (old.size !== fresh.size) {
    return true;
  }
  for (const card of cards) {
    const oldBucket = old.get(card.path);
    const freshBucket = fresh.get(card.path);
    if (oldBucket === undefined || freshBucket === undefined) {
      return true;
    }
    if (oldBucket.key !== freshBucket.key || oldBucket.label !== freshBucket.label) {
      return true;
    }
  }
  for (const path of old.keys()) {
    if (!fresh.has(path)) {
      return true;
    }
  }
  return false;
}

/** Owns visible-card projection, group arrangement, and vault-derived caches. */
export class ProjectionController {
  private readonly scopeTagCache = new FacetSnapshotCache<ScopeTagData>(4);
  /**
   * Pre-invalidation snapshot kept for exactly one comparison so the metadata
   * lane can detect tag-data changes even though invalidation cleared the
   * live cache first. Cleared by the next `refreshScopeTagData`.
   */
  private scopeTagStash: {
    key: string;
    value: ScopeTagData;
  } | null = null;
  private vaultTagCountsCache: { seq: number; counts: Record<string, number> } | null = null;
  private groupBucketCache: { key: string; buckets: ReadonlyMap<string, GroupBucket> } | null = null;
  private groupSegments: readonly CardGroupSegment[] = [];
  private groupSegmentSignature = "";
  private groupRevision = 0;
  /**
   * Segment table of the arrangement currently being derived.
   *
   * `deriveArrangement` reads its cards back through `deriveVisibleCards`, which
   * host tests substitute wholesale; a `NoteCardRecord[]` return type cannot
   * carry the segments, so they land here instead.
   */
  private arrangedSegments: CardGroupSegment[] = [];
  /** Stream represented by the store's current visible rows. */
  queryCount = 0;
  private streamMode: CardStreamMode = "cards";
  private taskSnapshot: TaskPipelineResult = EMPTY_TASK_RESULT;
  getTaskSnapshot(): TaskPipelineResult { return this.taskSnapshot; }

  constructor(private readonly deps: ProjectionControllerDeps) {}

  private get context(): ViewContext {
    return this.deps.context;
  }

  deriveVisibleCards(): NoteCardRecord[] {
    return this.deriveVisibleCardsFrom(this.context.store.getBaseCards());
  }

  /** Cards only; `ScopeController` uses this to pick startup hydration paths. */
  deriveVisibleCardsFrom(cards: readonly NoteCardRecord[]): NoteCardRecord[] {
    return this.deriveArrangementFrom(cards).cards;
  }

  deriveArrangement(): GroupArrangement {
    this.arrangedSegments = [];
    const cards = this.deriveVisibleCards();
    return { cards, segments: this.arrangedSegments };
  }

  /** Derives a candidate projection without changing the committed group arrangement. */
  previewSearchCards(search: PipelineSearchInput): NoteCardRecord[] {
    return this.computeArrangement(this.context.store.getBaseCards(), search).cards;
  }

  deriveArrangementFrom(cards: readonly NoteCardRecord[]): GroupArrangement {
    const result = this.computeArrangement(cards, this.deps.getSearchInput());
    this.arrangedSegments = result.segments;
    return result;
  }

  /** Compile a mixed navigation/editor query as one predicate. This also
   * prevents a second metadata lookup for every shortcut added to a tree. */
  private fileFilters() {
    const filter = getBrowseFilter(this.context);
    if (filter.tree) return { tree: getQueryTree(this.context), filterTags: [], propertyFilters: [] };
    return { filterTags: filter.tags, propertyFilters: filter.properties };
  }

  private computeArrangement(cards: readonly NoteCardRecord[], search: PipelineSearchInput): GroupArrangement {
    const spec = this.resolveGroupSpec();
    const pipelineContext: PipelineContext = {
      drawPaths: resolveSourceCapabilities(this.context.store.getScope()).supportsCardDraw ? this.context.store.getDrawPaths() : null,
      app: this.context.getApp(),
      ...this.fileFilters(),
      search,
      pinnedPaths: this.deps.getEffectivePinnedPaths(),
      group: { spec, buckets: this.resolveGroupBuckets(spec, cards) },
      collapsedGroupKeys: this.deps.getCollapsedGroupKeys(),
    };

    const result = runPipeline(
      [...cards],
      stepsForScope(this.context.store.getScope(), this.context.store.getDrawPaths() !== null),
      pipelineContext,
    );
    return result;
  }

  /**
   * Publishes a fresh visible-card array while preserving shared record objects.
   *
   * Task mode replaces the note-card stream with root tasks: visible note cards
   * become empty so hydration, images and bulk selection stay idle, and the
   * group segments describe the task rows instead.
   */
  reprojectCards(): void {
    this.deps.syncTaskView?.();
    if (this.resolveViewMode() === "query") {
      const store = this.context.store;
      this.queryCount = queryFiles([...store.getBaseCards()], {
        app: this.context.getApp(), scope: store.getScope(), ...this.fileFilters(),
      }).length;
      this.taskSnapshot = EMPTY_TASK_RESULT;
      this.streamMode = "query";
      store.replaceVisibleCards([]);
      store.replaceVisibleTaskCards([]);
      this.storeGroupSegments([]);
      return;
    }
    if (this.resolveViewMode() === "tasks") {
      const result = this.deriveTaskArrangement();
      this.taskSnapshot = result;
      this.deps.onTaskSnapshotChange?.();
      this.streamMode = "tasks";
      this.context.store.replaceVisibleCards([]);
      this.context.store.replaceVisibleTaskCards(result.cards);
      this.storeGroupSegments(result.segments);
      return;
    }
    this.taskSnapshot = EMPTY_TASK_RESULT;
    const arrangement = this.deriveArrangement();
    this.streamMode = "cards";
    this.context.store.replaceVisibleCards(arrangement.cards);
    this.context.store.replaceVisibleTaskCards([]);
    this.storeGroupSegments(arrangement.segments);
  }

  getStreamMode(): CardStreamMode {
    return this.streamMode;
  }

  private resolveViewMode(): CardStreamMode {
    return getStreamViewConfig(this.context).viewMode;
  }

  /** No task list is derived until the scope's task entries are complete. */
  deriveTaskArrangement(): TaskPipelineResult {
    if ((this.deps.getTaskStatus?.() ?? "idle") !== "ready") {
      return EMPTY_TASK_RESULT;
    }
    const scope = this.context.store.getScope();
    const config = getStreamViewConfig(this.context, scope);
    return runTaskPipeline([...this.context.store.getBaseCards()], {
      app: this.context.getApp(),
      scope,
      ...this.fileFilters(),
      query: this.deps.getTaskQuery?.() ?? "",
      taskFilters: this.context.store.getTaskFilters(),
      sort: normalizeTaskSortSpec(config.taskSort),
      group: normalizeTaskGroupSpec(config.taskGroup),
      getTaskEntry: (path) => this.deps.getTaskEntry?.(path) ?? null,
      today: this.deps.now?.() ?? new Date(),
      firstDayOfWeek: this.deps.getFirstDayOfWeek?.() ?? resolveHostFirstDayOfWeek(),
      strings: this.context.getUiStrings().sortGroup,
      collapsedGroupKeys: this.deps.getTaskCollapsedGroupKeys?.() ?? new Set<string>(),
    });
  }

  /** Metadata may resolve a previously missing wiki-link target outside this scope. */
  taskMetadataGroupsChanged(path: string): boolean {
    const config = getStreamViewConfig(this.context);
    if (this.resolveViewMode() !== "tasks" || (config.taskGroup?.dimension !== "link" && config.taskGroup?.dimension !== "tag")) return false;
    if (config.taskGroup?.dimension === "tag" && !this.context.store.getBaseCard(path)) return false;
    const fresh = this.deriveTaskArrangement();
    return segmentSignature(fresh.segments) !== segmentSignature(this.taskSnapshot.segments);
  }

  getGroupSegments(): readonly CardGroupSegment[] {
    return this.groupSegments;
  }

  getGroupRevision(): number {
    return this.groupRevision;
  }

  getOrderedVisiblePaths(): string[] {
    return this.context.store.getVisibleCards().map((card) => card.path);
  }

  private storeGroupSegments(segments: readonly CardGroupSegment[]): void {
    this.groupSegments = segments;
    const signature = segmentSignature(segments);
    if (signature !== this.groupSegmentSignature) {
      this.groupSegmentSignature = signature;
      this.groupRevision += 1;
    }
  }

  /**
   * `box-rule` is meaningless outside a box: `buildGroupBuckets` would receive
   * an empty rule list and drop every card into the manual bucket. Coerce to
   * `none` for this projection only, without rewriting the persisted value.
   */
  private resolveGroupSpec(): GroupSpec {
    const spec = this.deps.getGroupConfig();
    const { groupDimensions } = resolveSourceCapabilities(this.context.store.getScope());
    if (spec.dimension === "box-rule" && !groupDimensions.includes("box-rule")) {
      return { ...spec, dimension: "none" };
    }
    return spec;
  }

  private resolveGroupLabels(strings: UiStrings): GroupLabels {
    const group = strings.sortGroup;
    return {
      vaultRoot: group.bucketVaultRoot,
      noTag: group.bucketNoTag,
      noTask: group.bucketNoTask,
      manual: group.bucketManual,
    };
  }

  /**
   * A metadata-only edit never bumps `epochs.vaultContent`, so the cached
   * `tag` / `box-rule` / `property` buckets would keep serving the pre-edit header until an
   * unrelated vault mutation. Recompute the buckets for the **full base-card
   * set** and compare a stable `path + bucket key + label` signature before the
   * old cache is discarded.
   *
   * Unlike the per-path refresh it replaced, the full-set rebuild can compare
   * labels safely: the label is canonical across the whole scope, so this
   * catches both bucket movement and canonical label-only changes such as
   * `#Work` to `#work`, while a full no-op re-save still reports no move.
   *
   * The freshly built buckets are always retained as the refreshed cache, so
   * the caller's reprojection serves them without a second rebuild. Returns
   * whether the signature moved and the caller should reproject.
   */
  refreshMetadataGroupBuckets(): boolean {
    const spec = this.resolveGroupSpec();
    if (!readsVaultMetadata(spec.dimension)) {
      return false;
    }
    if (this.streamMode === "tasks") {
      // No card header is rendered; drop the cache so returning to cards rebuilds it.
      this.groupBucketCache = null;
      return false;
    }

    const cached = this.groupBucketCache?.buckets ?? null;
    if (cached === null && this.groupSegments.length === 0) {
      // Nothing has been projected and no cache is warm, so there is no
      // rendered header that could be stale; skip the rebuild entirely.
      return false;
    }

    const cards = this.context.store.getBaseCards();
    const strings = this.context.getUiStrings();
    const labels = this.resolveGroupLabels(strings);
    const rules = this.resolveGroupRules();
    const fresh = buildGroupBuckets(
      this.context.getApp(),
      cards,
      spec,
      rules,
      labels,
      strings,
    );

    const moved = cached === null
      ? true
      : bucketSignaturesDiffer(cached, fresh, cards);

    this.groupBucketCache = {
      key: this.groupBucketCacheKey(spec, labels, rules),
      buckets: fresh,
    };
    return moved;
  }

  /**
   * Recomputes the scope tag snapshot (available tags + counts) from current
   * metadata and reinstalls it as the refreshed cache. Returns whether the
   * values changed, so a metadata event that touched no tag data can stay on
   * the minimal publication path. When invalidation just cleared the live
   * cache, the one-shot stash installed by that invalidation serves as the
   * baseline (key-matched); a genuinely cold cache with no stash reports no
   * change and the next derive serves the refreshed value.
   */
  refreshScopeTagData(): boolean {
    const key = this.scopeTagCacheKey();
    const stashed = this.scopeTagStash;
    const previous = this.scopeTagCache.get(key)
      ?? (stashed?.key === key
        ? stashed.value
        : null);
    const value = this.collectScopeTags();
    this.scopeTagStash = null;
    this.scopeTagCache.set(key, value);
    return previous !== null && !scopeTagDataEqual(previous, value);
  }

  private resolveGroupRules(): Rule[] {
    const { arrangementOwner } = resolveSourceCapabilities(this.context.store.getScope());
    if (arrangementOwner.kind !== "box") {
      return [];
    }
    const box = findCardBox(this.context.getSettings().boxes ?? [], arrangementOwner.boxId);
    return box ? boxGroupingRules(box) : [];
  }

  private resolveGroupBuckets(
    spec: GroupSpec,
    cards: readonly NoteCardRecord[],
  ): ReadonlyMap<string, GroupBucket> {
    if (spec.dimension === "none") {
      return EMPTY_BUCKETS;
    }

    const strings = this.context.getUiStrings();
    const labels = this.resolveGroupLabels(strings);
    const rules = this.resolveGroupRules();
    const build = (): ReadonlyMap<string, GroupBucket> =>
      buildGroupBuckets(this.context.getApp(), cards, spec, rules, labels, strings);

    // `folder` reads `card.path` and `task` reads `card.taskSummary`; both are
    // free, so only the vault-reading dimensions are worth caching.
    if (!readsVaultMetadata(spec.dimension)) {
      return build();
    }

    const key = this.groupBucketCacheKey(spec, labels, rules);
    const cached = this.groupBucketCache;
    if (cached && cached.key === key) {
      return cached.buckets;
    }

    const buckets = build();
    this.groupBucketCache = { key, buckets };
    return buckets;
  }

  /**
   * The membership signature inside the load key governs whether cards are
   * re-collected; the trailing label signature governs whether buckets are
   * re-labelled. A rule rename and a UI language switch both change labels
   * without touching vault state, so neither is visible in the first four
   * terms alone.
   */
  private groupBucketCacheKey(
    spec: GroupSpec,
    labels: GroupLabels,
    rules: readonly Rule[],
  ): string {
    let labelSignature = `${labels.noTag}\u0000${labels.manual}`;
    if (spec.dimension === "box-rule") {
      labelSignature += `::${rules.map((rule) => `${rule.id}:${rule.name ?? ""}`).join("|")}`;
    }
    return JSON.stringify([spec.dimension, spec.propertyKey ?? null, this.scopeTagCacheKey(),
      labelSignature, this.context.getUiStrings().property]);
  }

  private scopeTagCacheKey(): string {
    return facetSourceKey(
      this.context.store.getScope(),
      this.deps.getLoadKey(),
      this.context.store.getBaseCards().length,
      this.context.epochs.vaultContent.value,
    );
  }

  private collectScopeTags(): ScopeTagData {
    const files = this.context.store.getBaseCards().map(card => card.file);
    const tagsByFolder = this.deps.needsTagSources?.() ? new Map<string, Set<string>>() : undefined;
    const index = collectScopeTagIndex(this.context.getApp(), files, tagsByFolder);
    if (!this.hasMetadataCache()) return { availableTags: [], tagCounts: index.tagCounts };
    return tagsByFolder ? { ...index, tagsByFolder } : index;
  }

  deriveNavigationTags(ignoredFolders: readonly string[]): string[] {
    const { tagsByFolder } = this.deriveScopeTags();
    if (!tagsByFolder) return [];
    const ignored = new Set(ignoredFolders);
    const visible = new Set<string>();
    for (const [folder, tags] of tagsByFolder) {
      if (!hasPathAncestor(folder, ignored)) {
        for (const tag of tags) visible.add(tag);
      }
    }
    return [...visible];
  }

  deriveScopeTags(): ScopeTagData {
    const key = this.scopeTagCacheKey();
    const cached = this.scopeTagCache.get(key);
    if (cached) {
      return cached;
    }

    const value = this.collectScopeTags();
    this.scopeTagCache.set(key, value);
    return value;
  }

  private hasMetadataCache(): boolean {
    const metadataCache = (this.context.getApp() as unknown as { metadataCache?: unknown })
      .metadataCache;
    return (
      typeof metadataCache === "object" &&
      metadataCache !== null &&
      "getFileCache" in metadataCache &&
      typeof (metadataCache as { getFileCache?: unknown }).getFileCache === "function"
    );
  }

  deriveAvailableTags(): string[] {
    return this.deriveScopeTags().availableTags;
  }

  deriveTagCounts(): Record<string, number> {
    return this.deriveScopeTags().tagCounts;
  }

  getVaultTagCounts(): Record<string, number> {
    const seq = this.context.epochs.navCount.value;
    const cached = this.vaultTagCountsCache;
    if (cached && cached.seq === seq) {
      return cached.counts;
    }

    const index = collectVaultTagIndex(this.context.getApp());
    if (index === null) {
      // Unavailable metadata must remain retryable within the same count epoch.
      return {};
    }

    const counts = index.counts;
    this.vaultTagCountsCache = { seq, counts };
    return counts;
  }

  invalidateVaultCaches(): void {
    this.scopeTagCache.clear();
    this.scopeTagStash = null;
    this.vaultTagCountsCache = null;
    this.groupBucketCache = null;
  }

  /** Drop snapshots from prior scopes when metadata changed outside this base set. */
  invalidateRetainedScopeTags(): void {
    const key = this.scopeTagCacheKey();
    this.scopeTagCache.retain(key);
    if (this.scopeTagStash?.key !== key) {
      this.scopeTagStash = null;
    }
  }
  /**
   * Metadata-lane invalidation: clears the scope/vault tag caches only, so a
   * caller can still compare metadata-derived group-bucket signatures against
   * the pre-edit cache before deciding to reproject. The cleared scope-tag
   * snapshot is stashed (key-matched) for exactly one `refreshScopeTagData`
   * comparison so tag-data change detection survives this invalidation.
   * Box-rule/tag bucket staleness is owned by {@link refreshMetadataGroupBuckets},
   * which reinstalls a refreshed cache under the current key.
   */
  invalidateMetadataDerivedCaches(): void {
    const key = this.scopeTagCacheKey();
    const current = this.scopeTagCache.get(key);
    this.scopeTagStash = current ? { key, value: current } : null;
    this.scopeTagCache.clear();
    this.vaultTagCountsCache = null;
  }
}
