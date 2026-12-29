import type { TFile } from "obsidian";
import type { GroupSpec } from "../card-grouping-settings";
import type { PropertyFilterClause, PropertyScalarRef } from "../property-filter-settings";
import type { SearchQueryExecutionState } from "../search";
import type { DefaultViewMode, LinksSortSpec, SortDirection, SortField } from "../settings";
import type { TaskGroupSpec, TaskSortSpec } from "../task-view-settings";
import type { CardFileKind } from "./file-kind";
import type { CardScope } from "./scope";
import type { CardTaskSummary } from "./task-summary";
import type { BrowseFilterTarget } from "./browse-filters";

export interface ToolbarActionPayload {
  anchor?: HTMLElement;
  groupKey?: string;
  action: string;
  position?: { x: number; y: number };
  filter?: BrowseFilterTarget;
}

export interface CardFileDragStartPayload {
  path: string;
  event: DragEvent;
}

/** A cleanup function signals native feedback; null keeps the private fallback. */
export type CardFileDragStarter = (payload: CardFileDragStartPayload) => (() => void) | null;

export type {
  SearchFieldScope,
  SearchIndexPersistenceHealth,
  SearchIndexReadinessState,
  SearchIndexRebuildReason,
  SearchStatus,
} from "../search/types";


/**
 * Search ownership model for Phase 3 architecture hardening.
 *
 * - `main.ts` owns plugin lifecycle and service wiring.
 * - `FolderCardView.ts` owns per-view runtime coordination and query changes.
 * - `panel-model.ts` bridges view-owned state into Svelte props only.
 * - `Toolbar.svelte` emits query/reset intent only.
 * - `pipeline.ts` is the single visible-card filtering path.
 */
export interface SearchOwnershipContract {
  readonly main: "plugin-lifecycle-and-service-wiring";
  readonly folderCardView: "per-view-runtime-coordination-and-query-changes";
  readonly panelModel: "state-bridge-only";
  readonly toolbar: "intent-emitter-only";
  readonly pipeline: "visible-card-filtering-only";
}

/**
 * Runtime-only search inputs passed into visible-card projection.
 *
 * Empty queries stay outside search filtering entirely.
 * For non-empty queries:
 * - `execution: "indexed-ready"` means `orderedPaths` is authoritative, including `[]` for ready-zero.
 * - Any other execution state means indexed filtering did not run and the query stays in a blocked empty-projection state.
 *
 * Score details remain internal to search runtime contracts and must not be surfaced on card records.
 */
export interface PipelineSearchInput {
  query: string;
  execution: SearchQueryExecutionState;
  orderedPaths?: string[];
  sort?: SearchResultSort;
  matchCountsByPath?: Readonly<Record<string, number>>;
}

export type SearchResultSort = keyof import("../i18n").ToolbarStrings["search"]["sorts"];

/**
 * A single membership rule for a card box.
 *
 * - `folder`: folder scope path (`""` = vault root).
 * - `includeSubfolders`: whether the folder scope descends recursively.
 * - `tags`: normalized tags applied with AND semantics (same as browse tag filter).
 * - `properties`: normalized property clauses applied with AND semantics (same
 *   as browse property filter); authored data, never trimmed by visible keys.
 * - `id`: stable identity; self-heals from rule content when absent.
 * - `name`: user override; `""` means "use the derived label".
 *
 * A path matches a rule when it is inside the folder scope AND matches every
 * tag and property clause. Rules within a box combine with OR semantics.
 */
export interface Rule {
  folder: string;
  includeSubfolders: boolean;
  tags: string[];
  properties: PropertyFilterClause[];
  id: string;
  name: string;
}

export interface CardBoxSortSpec {
  field: SortField;
  direction: SortDirection;
}

/**
 * A topic-oriented collection container.
 *
 * Membership = rule hits (folder + tags + properties) ∪ manualPaths − excludedPaths.
 * Invariant: `manualPaths ∩ excludedPaths = ∅`.
 */
export interface CardBoxDefinition {
  draw?: import("./box-draw").BoxDrawConfig;
  drawProgress?: import("./box-draw").BoxDrawProgress;
  id: string;
  name: string;
  rules: Rule[];
  query?: import("../query-types").QueryGroup;
  manualPaths: string[];
  excludedPaths: string[];
  pinnedPaths: string[];
  sort: CardBoxSortSpec;
  group: GroupSpec;
  /**
   * Optional task-view arrangement. Absent fields stay absent in persistence
   * and resolve to due/ascending and no grouping. View mode is global.
   */
  /** @deprecated Legacy input only; ignored and removed on normalization. */
  viewMode?: DefaultViewMode;
  taskSort?: TaskSortSpec;
  taskGroup?: TaskGroupSpec;
}

export type FavoriteKind = "folder" | "file" | "tag" | "box";

/**
 * A navigation shortcut. `ref` is kind-dependent:
 * - `folder`: normalized folder path (`""` = vault root)
 * - `file`:   vault-relative file path
 * - `tag`:    tag normalized by `normalizeTagPath` (no leading `#`)
 * - `box`:    `CardBoxDefinition.id`
 */
export interface FavoriteEntry {
  kind: FavoriteKind;
  ref: string;
}

export interface NoteCardRecord {
  file: TFile;
  fileKind: CardFileKind;
  path: string;
  title: string;
  ctime: number;
  mtime: number;
  excerpt: string;
  previewHtml: string;
  previewMode: "text" | "code" | "empty" | "placeholder";
  hydrated: boolean;
  taskSummary: CardTaskSummary | null;
  /** Query-local preview; never stored in the index or settings. */
  searchPreview?: import("../search").SearchPreview;
  referenceCount?: number;
  linkPreview?: import("./link-reference-preview").LinkReferencePreview;
}

/** Valid first-token ISO dates (`YYYY-MM-DD`) of one task line. */
export interface TaskCardDates {
  readonly created: string | null;
  readonly done: string | null;
  readonly due: string | null;
}

/** One checkbox task with its nested checkbox subtasks; non-task list items are dropped. */
export interface TaskCardItem {
  /** Zero-based line in the source file. */
  readonly line: number;
  readonly lineText: string;
  /** Description without date tokens or a trailing block id. */
  readonly text: string;
  /** The checkbox status is lowercase `x`. */
  readonly completed: boolean;
  readonly statusChar: string;
  readonly dates: TaskCardDates;
  readonly children: readonly TaskCardItem[];
}

/** A root task projected as one row of the task stream. */
export interface TaskCardRecord extends TaskCardItem {
  readonly kind: "task";
  /** Synthetic stable id `${filePath}::L${line}`; a row key, never a vault path. */
  readonly path: string;
  readonly filePath: string;
  readonly file: TFile;
  /** File basename. */
  readonly fileTitle: string;
  /** Index of the file in the current base card order. */
  readonly fileOrder: number;
}

/** Checkbox intent for any task item; `completed` is the state the user saw before clicking. */
export interface TaskTogglePayload {
  id: string;
  filePath: string;
  line: number;
  lineText: string;
  completed: boolean;
}

/** Date chip intent; `value` is the current date of that kind and `anchor` positions the picker. */
export interface TaskDatePayload {
  id: string;
  filePath: string;
  line: number;
  lineText: string;
  kind: "created" | "done" | "due";
  value: string | null;
  anchor: HTMLElement;
}

/** Opens the note, at the task line when `line` and `lineText` are present. */
export interface TaskOpenPayload {
  filePath: string;
  line?: number;
  lineText?: string;
  destination?: "new-tab";
}

export interface TaskContextMenuPayload {
  filePath: string;
  line: number;
  lineText: string;
  text: string;
  mouseEvent?: MouseEvent;
  position?: { x: number; y: number };
}

/** `building` only covers the initial task read for a scope or a task-mode entry. */
export type TaskViewStatus = "idle" | "building" | "ready";

export type CardStreamMode = DefaultViewMode;

export interface CardHoverLinkPayload {
  path: string;
  targetEl: HTMLElement;
  mouseEvent: MouseEvent;
}

export type FolderSelectionSource = "programmatic" | "panel-picker" | "links-follow" | "history" | "restore";

export interface FolderSelectionRequest {
  stagedFilter?: import("../settings").PluginSettings["filter"];
  requestId: number;
  scope: CardScope;
  source: FolderSelectionSource;
  requestedAtMs: number;
  forceRefresh?: boolean;
}

export interface CardLoadKey {
  scope: CardScope;
  sort: LinksSortSpec;
}

export interface BulkRuntimeState {
  bulkMode: boolean;
  selectedPaths: Set<string>;
  bulkAnchorPath: string | null;
}

export interface BulkRuntimePanelState {
  bulkMode: boolean;
  selectedPaths: string[];
  selectedCount: number;
  bulkAnchorPath: string | null;
  canBulkSelectAll: boolean;
  canBulkClearSelection: boolean;
  canBulkMoveSelected: boolean;
  canBulkEditTagsSelected: boolean;
  canBulkEditPropertiesSelected: boolean;
  canBulkDeleteSelected: boolean;
  canBulkMergeSelected: boolean;
}

export interface FolderLoadSnapshot {
  scope: CardScope | null;
  loadKey: string | null;
  generation: number;
  cards: NoteCardRecord[];
  selectedPath: string | null;
  loading: boolean;
  bulkMode: boolean;
  selectedPaths: Set<string>;
  bulkAnchorPath: string | null;
}

export interface RefreshQueueState {
  inFlightKey: string | null;
  inFlight: boolean;
  queuedRequest: FolderSelectionRequest | null;
  refreshQueued: boolean;
}

export type { VaultMutationEvent, VaultMutationEventType } from "../services/vault-events";

export type SelectionAction =
  | "noop"
  | "started"
  | "queued_latest"
  | "reused_inflight"
  | "rejected_invalid";

export interface SelectionResult {
  action: SelectionAction;
  scope: CardScope;
  generationChanged: boolean;
  preserveUiState: boolean;
}

export type SearchQueryResetSource = "clear-button" | "collapse";
export type SearchHistoryCommand =
  | { command: "record"; source: "enter" | "blur" }
  | { command: "select" | "delete"; query: string }
  | { command: "clear" };

export type RefreshReason = "vault-change" | "settings-change" | "manual";

export interface RefreshRequest {
  reason: RefreshReason;
  forceRefresh?: boolean;
}

export type RefreshAction =
  | "started"
  | "queued_latest"
  | "skipped_invalid_folder";

export interface RefreshResult {
  action: RefreshAction;
  inFlightKey: string | null;
}

export type VaultMutationQueueAction = "ignored" | "enqueued" | "deferred_while_inflight";

export type IncrementalAction =
  | "inserted"
  | "removed"
  | "updated"
  | "hydration_reset"
  | "skipped_not_found"
  | "skipped_folder_event"
  | "deferred_full_reload";

export interface IncrementalMutationResult {
  handled: boolean;
  action: IncrementalAction;
}

export interface VaultMutationResult {
  shouldRefresh: boolean;
  queueAction: VaultMutationQueueAction;
  selectedFolderPathAfterRename: string | null;
  incrementalResult: IncrementalMutationResult | null;
}

export interface CleanupResult {
  cancelledDebounce: boolean;
  clearedQueuedRequest: boolean;
  clearedPendingHydration: boolean;
}

export interface FolderTreeNode {
  name: string;                       // Leaf folder name (e.g., "Q1")
  path: string;                       // Full vault path (e.g., "Projects/2024/Q1") — "/" for vault root
  children: FolderTreeNode[];         // Sorted alphabetically by name
  depth: number;                      // 0 for root, 1 for top-level folders, etc.
  directCount: number;                // Supported card files directly in this folder
  recursiveCount: number;             // directCount plus every descendant folder's recursiveCount
  recursiveFolderCount: number;       // Every descendant folder, at any depth
}

export type FolderManagementAction = "create-child-folder";

export interface FolderActionPayload {
  action: FolderManagementAction;
  path: string;
}

export type NavSectionId = "favorites" | "folders" | "tags" | "properties" | "boxes" | "templates" | "links";

/**
 * Expansion and logical focus live in the host-owned navigation runtime.
 * Menu triggers carry either the original pointer event or a stable screen
 * position. Expansion truth and commands remain host-owned, not payload-owned.
 */
export type NavMenuTrigger =
  | { kind: "pointer"; mouseEvent: MouseEvent }
  | { kind: "position"; position: { x: number; y: number } };

export interface NavContextMenuPayload {
  section: NavSectionId;
  scope: "header" | "item";
  /** Folder UI path (`"/"` for root), normalized tag, or box id. Absent when `scope` is `"header"`. */
  itemId?: string;
  /** Present only for `section: "favorites"`, `scope: "item"`. */
  favorite?: FavoriteEntry;
  /** Present only for `section: "properties"`, `scope: "item"` on value rows. */
  value?: PropertyScalarRef;
  /** Stable row/section ID to restore logical focus when the menu closes. */
  originId: string;
  trigger: NavMenuTrigger;
}
