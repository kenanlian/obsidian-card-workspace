import type { IconSettings } from "../icon-config";
import { UNSUPPORTED_CAPABILITIES, type RuntimeCapabilities } from "../runtime/capabilities";
import type { CardBackgroundColor, CardBackgroundTint } from "../card-background";
import type { CardImageState } from "../images/types";
import type { CardImageFit, CardImageMode, CardStyle, UiDensity, UiFontSize } from "../settings";
import type { GroupDimension, GroupSpec } from "../card-grouping-settings";
import type { CardCornerRadius, DefaultViewMode, SortDirection, LinksSortField } from "../settings";
import type { TaskGroupSpec, TaskSortSpec } from "../task-view-settings";
import type { UiStrings } from "../i18n";
import { isLinksScope, type CardScope } from "./scope";
import { resolveSourceCapabilities } from "./source-capabilities";
import type { CardGroupSegment } from "./card-grouping";
import type { BrowseFilterChip } from "./browse-filters";
import type {
  NavigationFocusRequest,
  NavigationProjection,
  NavigationRevealRequest,
  NavigationSemanticState,
} from "./navigation-model";
import type {
  BulkRuntimePanelState,
  FavoriteKind,
  FolderTreeNode,
  NavSectionId,
  NoteCardRecord,
  SearchIndexPersistenceHealth,
  SearchIndexReadinessState,
  SearchIndexRebuildReason,
  SearchStatus,
  TaskCardRecord,
  TaskViewStatus,
} from "./types";

export interface OpenNotePayload {
  path: string;
  snippetId?: string;
  referenceId?: string;
  referenceTarget?: boolean;
}

export interface BoxSummary {
  id: string;
  name: string;
  cardCount: number;
}

export interface FavoriteRowModel {
  kind: FavoriteKind;
  ref: string;
  label: string;
  icon: string;
  count: number;
  semanticState: NavigationSemanticState;
  missing: boolean;
}

export interface PanelScopeState {
  draw?: { revision: number; saveFailed: boolean; available: boolean; active: boolean; mode: "random" | "cycle" | "daily"; count: number; total: number; round: number; drawn: number; date?: string; canNext: boolean; paused: boolean };
  displayPath: string;
  includeSubfolders: boolean;
  activeBoxId: string | null;
  activeBoxName: string | null;
  boxExcludedCount: number;
  emptyStateMessage: string;
  /**
   * Precomputed `scopeIdentity(CardScope)`; the viewport identity input (C6).
   * Svelte never re-derives identity from `activeBoxId`.
   */
  sourceIdentity: string;
  /** Browse Tag filter availability for this source (C6 capability). */
  browseTagFilterEnabled: boolean;
  /** Browse property filter availability for this source (C6 capability). */
  browsePropertyFilterEnabled: boolean;
  /**
   * Host-derived, never persisted: workspace tag/property filters are active
   * but dormant in this non-filterable scope. Optional so existing panel defaults
   * stay valid; the Toolbar reads it with a false fallback and never derives.
   */
  browseFiltersPaused?: boolean;
  /** Effective browse filters, derived by the host; never persisted. */
  browseFilterState?: { tagCount: number; propertyValueCount: number; items: BrowseFilterChip[]; canClearEmptyResult: boolean };
  /** Include-subfolders control availability for this source (C6 capability). */
  supportsIncludeSubfolders: boolean;
  /** Save/add-current-source Box-rule seeding availability (C6 capability). */
  supportsBoxRuleSeeding: boolean;
  /**
   * Host-computed Links fields (C12). Optional so existing panel/nav defaults
   * stay valid; Toolbar consumes with null/false fallbacks and never derives.
   */
  linksDirection?: "backlinks" | "outgoing" | null;
  linksNoteName?: string | null;
  linksPinned?: boolean;
  linksLabel?: string | null;
  supportsLinksSnapshot?: boolean;
}

export interface LinksScopeGroupFields {
  linksDirection: "backlinks" | "outgoing" | null;
  linksNoteName: string | null;
  linksPinned: boolean;
  linksLabel: string | null;
  supportsLinksSnapshot: boolean;
}

function noteBasename(notePath: string): string {
  const name = notePath.split("/").pop() ?? notePath;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Host-only composition of C12 Links scope-group fields; Svelte never re-derives them. */
export function buildLinksScopeGroupFields(
  scope: CardScope,
  store: { getLinksPinned(): boolean },
  strings: UiStrings,
): LinksScopeGroupFields {
  const linksPinned = store.getLinksPinned();
  if (!isLinksScope(scope)) {
    return {
      linksDirection: null,
      linksNoteName: null,
      linksPinned,
      linksLabel: null,
      supportsLinksSnapshot: false,
    };
  }

  const linksNoteName = noteBasename(scope.notePath);
  const directionLabel = scope.direction === "backlinks"
    ? strings.links.directionBacklinks
    : strings.links.directionOutgoing;
  return {
    linksDirection: scope.direction,
    linksNoteName,
    linksPinned,
    linksLabel: `\u201c${linksNoteName}\u201d${strings.toolbar.scope.separator}${directionLabel}`,
    supportsLinksSnapshot: true,
  };
}

/**
 * Host-derived, never persisted: workspace tag/property filters are active
 * but dormant in this non-filterable scope. Drives the toolbar's paused hint.
 */
export function resolveBrowseFiltersPaused(
  scope: CardScope,
  filter: { tags: readonly string[]; properties: readonly unknown[]; tree?: import("../query-types").QueryGroup },
): boolean {
  const { browseTagFilter, browsePropertyFilter } = resolveSourceCapabilities(scope);
  return (!browseTagFilter || !browsePropertyFilter)
    && (filter.tags.length > 0 || filter.properties.length > 0 || !!filter.tree?.children.length);
}

export interface PanelCardsState {
  records: NoteCardRecord[];
  searchMatchCountsByPath: Record<string, number>;
  selectedPath: string | null;
  loading: boolean;
  generation: number;
  sequenceRevision: number;
  hydrationRevision: number;
  groupSegments: CardGroupSegment[];
  /**
   * Bumped only when the segment table's content changes. `groupSegments` is a
   * fresh array on every `cards` publish, so its identity says nothing; this is
   * the equality signal, published alongside the segments it describes.
   */
  groupRevision: number;
  /** Compatibility field; virtualization renders only the materialized records. */
  extentCount: number;
  /**
   * Stream the published rows belong to. In `"tasks"` mode `records` is empty
   * and `groupSegments` index into `taskRecords`. Optional so existing panel
   * defaults stay valid; absent means `"cards"`.
   */
  streamMode?: DefaultViewMode;
  /** Root tasks in display order (post filter/sort/group/collapse); absent or empty in card mode. */
  taskRecords?: TaskCardRecord[];
  taskGroupCounts?: Record<string, number>;
  /** `"building"` while the scope's tasks are read; no task rows are published then. Absent means `"idle"`. */
  taskStatus?: TaskViewStatus;
  /** Task item ids (`${filePath}::L${line}`, any depth) with a write in flight or awaiting refresh. */
  pendingTaskIds?: string[];
  pendingTaskStatuses?: Record<string, boolean>;
}

export interface PanelSearchState {
  history: string[];
  /** Draft text currently shown in the toolbar input. */
  query: string;
  /** Query represented by the currently published cards and highlights. */
  committedQuery: string;
  fieldScope?: import("../search").SearchFieldScope;
  sort?: import("./types").SearchResultSort;
  status: SearchStatus;
  readiness?: SearchIndexReadinessState;
  persistence?: SearchIndexPersistenceHealth;
  rebuildReason?: SearchIndexRebuildReason | null;
  manualRebuildRevision?: number;
  /** Monotonic nonce; each increment asks the toolbar to open and focus its search input. */
  focusToken: number;
}

export interface PanelProjectionState {
  taskFilters?: import("./task-filters").TaskFilterSpec;
  taskDateLabel?: string;
  taskDateTooltip?: string;
  sortField: LinksSortField;
  sortDirection: SortDirection;
  availableTags: string[];
  tagCounts: Record<string, number>;
  activeFilterTags: string[];
  pinnedPaths: string[];
  group: GroupSpec;
  availableGroupDimensions: GroupDimension[];
  /**
   * Segment presence for the toolbar, which never receives the cards group and
   * so cannot read `groupSegments` itself.
   */
  groupSegmentCount: number;
  /** Compatibility field; metadata facets publish with the complete scope commit. */
  metadataStatus: "pending" | "ready";
  /**
   * Resolved stream mode and task arrangement for the current scope's owner
   * (global mode, with Box-specific task sort/group). Optional so
   * existing panel defaults stay valid.
   */
  viewMode?: DefaultViewMode;
  queryConditionCount?: number;
  taskSort?: TaskSortSpec;
  taskGroup?: TaskGroupSpec;
  /** Capability: whether this source offers the cards/tasks toggle (all current sources support it). */
  taskViewAvailable?: boolean;
}

export interface PanelNavState {
  filterVisible?: boolean;
  folderTree: FolderTreeNode[];
  favorites: FavoriteRowModel[];
  boxSummaries: BoxSummary[];
  paneWidth: number;
  layoutMode: "dual" | "single";
  visible: boolean;
  sectionCollapsed: Record<NavSectionId, boolean>;
  showItemCounts: boolean;
  tooltipSide: "left" | "right";
  /** Active property value refs (including missing); drives the section summary/header action. */
  propertyFilterCount: number;
  /** Enabled property keys and display names for the sort menu. */
  visibleGroupProperties?: Array<{ key: string; label: string }>;
  projection: NavigationProjection;
  query: string;
  focusId: string | null;
  focusRequest: NavigationFocusRequest | null;
  revealRequest: NavigationRevealRequest | null;
}

export interface PanelAppearanceState extends IconSettings {
  taskEditingTip?: { editing: boolean; created: boolean; done: boolean };
  cardBackgroundColor?: CardBackgroundColor;
  cardBackgroundOverrides?: Record<string, CardBackgroundTint>;
  cardCornerRadius: CardCornerRadius;
  previewLines: number;
  searchPreviewSnippetCount: number;
  cardImageMode?: CardImageMode;
  cardImageFit?: CardImageFit;
  uiFontSize?: UiFontSize;
  uiDensity?: UiDensity;
  cardStyle?: CardStyle;
  taskCompletedStyle?: "none" | "strikethrough" | "muted";
  taskCardShowFile?: boolean;
  taskDateColors?: import("../task-view-settings").TaskDateColors;
  viewModeColors?: import("../view-mode-colors").ViewModeColors;
}

export interface PanelModelState {
  queryEditor?: import("../query-types").QueryPanelState & {language: import("../i18n").UiLanguage};
  capabilities?: Readonly<RuntimeCapabilities>;
  strings: UiStrings;
  scope: PanelScopeState;
  cards: PanelCardsState;
  search: PanelSearchState;
  projection: PanelProjectionState;
  bulk: BulkRuntimePanelState;
  nav: PanelNavState;
  appearance: PanelAppearanceState;
  images: { byPath: Record<string, CardImageState>; requestVersion: number; generation?: number };
}

export type PanelGroup = keyof PanelModelState;

export const PANEL_GROUPS: readonly PanelGroup[] = [
  "capabilities",
  "strings",
  "scope",
  "cards",
  "search",
  "projection",
  "queryEditor",
  "bulk",
  "nav",
  "appearance",
  "images",
];

/** Groups are replaced wholesale; deeply readonly values prevent in-place changes. */
type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

export type PanelStateDraft = {
  [K in PanelGroup]: DeepReadonly<PanelModelState[K]>;
};

export interface PanelModel {
  getState(): PanelModelState;
  subscribe(listener: (state: PanelModelState) => void): () => void;
  /** Replaces assigned groups and notifies once; untouched groups retain their references. */
  mutate(mutateState: (state: PanelStateDraft) => void): void;
  /** As with mutate, but nested calls notify only when the outermost batch exits. */
  batch(mutateState: (state: PanelStateDraft) => void): void;
}

export function createPanelModel(initialState: PanelModelState): PanelModel {
  let state = { ...initialState, capabilities: initialState.capabilities ?? UNSUPPORTED_CAPABILITIES };
  let batchDepth = 0;
  let pendingNotification = false;
  const listeners = new Set<(state: PanelModelState) => void>();

  const notify = (): void => {
    for (const listener of listeners) {
      listener(state);
    }
  };

  const applyMutation = (mutateState: (state: PanelStateDraft) => void): void => {
    const assigned = new Map<PanelGroup, unknown>();
    const draft = {} as PanelStateDraft;

    for (const group of PANEL_GROUPS) {
      Object.defineProperty(draft, group, {
        enumerable: true,
        get: () => assigned.has(group) ? assigned.get(group) : state[group],
        set: (value: unknown) => {
          assigned.set(group, value);
        },
      });
    }

    mutateState(draft);

    if (assigned.size === 0) {
      return;
    }

    const nextState = { ...state };
    Object.assign(nextState, Object.fromEntries(assigned));
    state = nextState;

    if (batchDepth > 0) {
      pendingNotification = true;
      return;
    }

    notify();
  };

  const model: PanelModel = {
    getState(): PanelModelState {
      return state;
    },
    subscribe(listener: (state: PanelModelState) => void): () => void {
      listeners.add(listener);
      listener(state);

      return () => {
        listeners.delete(listener);
      };
    },
    mutate(mutateState: (state: PanelStateDraft) => void): void {
      applyMutation(mutateState);
    },
    batch(mutateState: (state: PanelStateDraft) => void): void {
      batchDepth += 1;
      try {
        applyMutation(mutateState);
      } finally {
        batchDepth -= 1;
        if (batchDepth === 0 && pendingNotification) {
          pendingNotification = false;
          notify();
        }
      }
    },
  };

  return model;
}
