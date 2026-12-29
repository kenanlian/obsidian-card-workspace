import { DEFAULT_VIEW_MODE_COLORS, normalizeViewModeColors, type ViewModeColors } from "./view-mode-colors";
import { normalizeQuery } from "./query";
import type { QueryGroup } from "./query-types";
import { normalizeBoxDraw, normalizeBoxDrawProgress } from "./view/box-draw";
import { normalizeEmojiSkinTone, normalizeIconDefaults, normalizeIconOverrides, normalizeRecentIcons, type EmojiSkinTone, type IconDefaults, type IconOverrides, type IconSpec } from "./icon-config";
import { isCardBackgroundColor, normalizeCardBackgroundOverrides, type CardBackgroundColor, type CardBackgroundTint } from "./card-background";
import { isFileVisibility, type FileVisibility } from "./file-visibility";
import { normalizeNavigationSorting, type NavigationSorting } from "./navigation-sorting";
import { DEFAULT_TEMPLATE_STORAGE_FOLDER, DEFAULT_QUICK_INPUT_VISIBILITY, normalizeQuickInputVisibility, type QuickInputVisibility, DEFAULT_QUICK_INPUT, normalizeNoteTemplates, normalizeQuickInput, type NoteTemplateDefinition, type QuickInputConfig } from "./note-input";
import { normalizeSearchHistory } from "./search-history";
import { normalizeFolderDescendingNameSorts, normalizeFolderSiblingOrders, type FolderSiblingOrders } from "./folder-sibling-orders";
import { DEFAULT_GROUP_SPEC, normalizeGroupSpec, normalizeVisibleGroupSpec, type GroupSpec } from "./card-grouping-settings";
import {
  DEFAULT_TASK_DATE_COLORS,
  normalizeTaskDateColors,
  type TaskDateColors,
  DEFAULT_TASK_GROUP,
  DEFAULT_TASK_SORT,
  normalizeDefaultViewMode,
  normalizeOptionalBoxTaskView,
  normalizeTaskDateButtonStyle,
  normalizeTaskDateButtonsMode,
  normalizeTaskGroupSpec,
  normalizeTaskSortSpec,
  type TaskDateButtonStyle,
  type TaskDateButtonsMode,
  type TaskGroupSpec,
  type TaskSortSpec,
} from "./task-view-settings";
import { normalizeExpandedFolderPaths, normalizeExpandedTagPaths } from "./navigation-expansion-settings";
import { normalizeHiddenFolderPaths, normalizeHiddenTagPaths, normalizeHiddenNavSections } from "./navigation-visibility";
import { defaultNavSectionOrder, normalizeNavSectionOrder } from "./navigation-section-order";
import {
  normalizeExpandedPropertyKeys,
  normalizePropertyFilterClauses,
  normalizeVisiblePropertyKeys,
  type PropertyFilterClause,
} from "./property-filter-settings";
import { assertSupportedSettingsSchema } from "./settings-schema";
import { deriveRuleId } from "./view/box-rule-identity";
import { isFavoriteKind, normalizeFavoriteRef } from "./view/favorites";
import type { CardBoxDefinition, CardBoxSortSpec, FavoriteEntry, NavSectionId, Rule } from "./view/types";

export type SortField = "mtime" | "ctime" | "name";

export type LinksSortField = SortField | "reference-count";
export interface LinksSortSpec { field: LinksSortField; direction: SortDirection }
export type BacklinkSnippetCount = 1 | 2 | 3 | "all";

export type SortDirection = "desc" | "asc";

export type DefaultViewMode = "cards" | "tasks" | "query";

export type OpenDestination = "current-area" | "new-tab" | "split-right" | "new-window";

export type DefaultCardOpenBehavior = "smart" | "new-tab" | "split-right" | "new-window";

export type DragInsertAction = "ask" | "wiki" | "embed" | "content" | "title-content";

export type CardCornerRadius = "compact" | "medium" | "rounded";

export type NewNoteTemplate = "tags-frontmatter" | "blank";

export const PREVIEW_LINES_MIN = 0;
export const PREVIEW_LINES_MAX = 8;
export const DEFAULT_PREVIEW_LINES = 5;
export const SEARCH_PREVIEW_SNIPPET_COUNT_MIN = 1;
export const SEARCH_PREVIEW_SNIPPET_COUNT_MAX = 5;
export const DEFAULT_SEARCH_PREVIEW_SNIPPET_COUNT = 2;
export const HOVER_PREVIEW_WIDTH_MIN = 320;
export const HOVER_PREVIEW_WIDTH_MAX = 1600;
export const DEFAULT_HOVER_PREVIEW_WIDTH = 600;
export const HOVER_PREVIEW_HEIGHT_MIN = 200;
export const HOVER_PREVIEW_HEIGHT_MAX = 1200;
export const DEFAULT_HOVER_PREVIEW_HEIGHT = 400;
export const QUICK_INPUT_WIDTH_MIN = 320;
export const QUICK_INPUT_WIDTH_MAX = 1200;
export const DEFAULT_QUICK_INPUT_WIDTH = 480;
export const QUICK_INPUT_HEIGHT_MIN = 200;
export const QUICK_INPUT_HEIGHT_MAX = 800;
export const DEFAULT_QUICK_INPUT_HEIGHT = 400;
export const QUICK_INPUT_TINTS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const;
export type QuickInputTint = typeof QUICK_INPUT_TINTS[number];
export type QuickInputColor = "random" | "accent" | "primary" | "secondary" | QuickInputTint;
export function isQuickInputColor(value: unknown): value is QuickInputColor {
  return value === "random" || value === "accent" || value === "primary" || value === "secondary" || (QUICK_INPUT_TINTS as readonly unknown[]).includes(value);
}
export const NAV_PANE_WIDTH_MIN = 160;
export const NAV_PANE_WIDTH_MAX = 480;
export const DEFAULT_NAV_PANE_WIDTH = 240;
/** Minimum card pane width, including list padding, reserved by the dual layout. */
export const CARD_PANE_MIN_WIDTH = 160;
export const DEFAULT_CARD_OPEN_BEHAVIOR: DefaultCardOpenBehavior = "smart";
export const DEFAULT_DRAG_INSERT_ACTION: DragInsertAction = "ask";
export const DEFAULT_CARD_CORNER_RADIUS: CardCornerRadius = "rounded";
export const DEFAULT_NEW_NOTE_TEMPLATE: NewNoteTemplate = "blank";

export const DEFAULT_CARD_OPEN_BEHAVIOR_OPTIONS: ReadonlyArray<{
  value: DefaultCardOpenBehavior;
  label: string;
}> = [
  {
    value: "smart",
    label: "Current pane / current tab",
  },
  {
    value: "new-tab",
    label: "Open in new tab",
  },
  {
    value: "split-right",
    label: "Open to the right",
  },
  {
    value: "new-window",
    label: "Open in new window",
  },
];

export const DRAG_INSERT_ACTION_OPTIONS: ReadonlyArray<{
  value: DragInsertAction;
  label: string;
}> = [
  {
    value: "ask",
    label: "Ask every time",
  },
  {
    value: "wiki",
    label: "Insert wiki link",
  },
  {
    value: "embed",
    label: "Insert embed link",
  },
  {
    value: "content",
    label: "Insert card content",
  },
  {
    value: "title-content",
    label: "Insert card title & content",
  },
];

export const CARD_CORNER_RADIUS_OPTIONS: ReadonlyArray<{
  value: CardCornerRadius;
  label: string;
}> = [
  {
    value: "compact",
    label: "Compact",
  },
  {
    value: "medium",
    label: "Softer",
  },
  {
    value: "rounded",
    label: "Rounded",
  },
];

export const NEW_NOTE_TEMPLATE_OPTIONS: ReadonlyArray<{
  value: NewNoteTemplate;
  label: string;
}> = [
  {
    value: "tags-frontmatter",
    label: "Start with a tags property",
  },
  {
    value: "blank",
    label: "Start blank",
  },
];

export type CardImageMode = "off" | "right" | "inline";
export type CardImageFit = "contain" | "cover";
export function isCardImageMode(value: unknown): value is CardImageMode { return value === "off" || value === "right" || value === "inline"; }
export function isCardImageFit(value: unknown): value is CardImageFit { return value === "contain" || value === "cover"; }

export const UI_FONT_SIZES = ["small", "default", "large", "x-large"] as const;
export type UiFontSize = typeof UI_FONT_SIZES[number];
export function isUiFontSize(value: unknown): value is UiFontSize {
  return (UI_FONT_SIZES as readonly unknown[]).includes(value);
}
export const UI_DENSITIES = ["compact", "default", "comfortable"] as const;
export type UiDensity = typeof UI_DENSITIES[number];
export function isUiDensity(value: unknown): value is UiDensity {
  return (UI_DENSITIES as readonly unknown[]).includes(value);
}
export const CARD_STYLES = ["default", "outline", "list", "flat", "accent-bar"] as const;
export type CardStyle = typeof CARD_STYLES[number];
export function isCardStyle(value: unknown): value is CardStyle {
  return (CARD_STYLES as readonly unknown[]).includes(value);
}

export interface PluginSettings {
  iconDefaults: IconDefaults;
  iconOverrides: IconOverrides;
  recentIcons: IconSpec[];
  emojiSkinTone: EmojiSkinTone;
  fileVisibility: FileVisibility;
  linksSort: { backlinks: LinksSortSpec; outgoing: LinksSortSpec };
  backlinkSnippetCount: BacklinkSnippetCount;
  sort: {
    field: SortField;
    direction: SortDirection;
  };
  group: GroupSpec;
  taskSort: TaskSortSpec;
  taskGroup: TaskGroupSpec;
  filter: { tags: string[]; properties: PropertyFilterClause[]; tree?: QueryGroup };
  pinnedPaths: string[];
  searchHistory: string[];
  includeSubfolders: boolean;
  defaultView: DefaultViewMode;
  enhancedTaskEditing: boolean;
  autoCreatedDate: boolean;
  autoDoneDate: boolean;
  taskDateButtons: TaskDateButtonsMode;
  taskDateButtonStyle: TaskDateButtonStyle;
  /** Hides task date text in Live Preview; the date buttons show the dates. */
  taskDateHideSource: boolean;
  /** Task cards show their source note in the footer. */
  taskReportWeekEndDay: number;
  taskCopyPreserveOriginal: boolean;
  taskCompletedStyle: "none" | "strikethrough" | "muted";
  taskCardShowFile: boolean;
  taskDateColors: TaskDateColors;
  viewModeColors: ViewModeColors;
  defaultCardOpenBehavior: DefaultCardOpenBehavior;
  locateLinkCardOnOpen: boolean;
  dragInsertAction: DragInsertAction;
  enableHeadingDragInsert: boolean;
  cardCornerRadius: CardCornerRadius;
  uiFontSize: UiFontSize;
  uiDensity: UiDensity;
  cardStyle: CardStyle;
  cardBackgroundColor: CardBackgroundColor;
  cardBackgroundOverrides: Record<string, CardBackgroundTint>;
  newNoteTemplate: NewNoteTemplate;
  boxNewNoteFolderPath: string;
  noteTemplates: NoteTemplateDefinition[];
  templateStorageFolder: string;
  quickInput: QuickInputConfig;
  quickInputTemplateId: string | null;
  quickInputVisibility: QuickInputVisibility;
  quickInputWidth: number;
  quickInputHeight: number;
  quickInputColor: QuickInputColor;
  quickInputCornerRadius: CardCornerRadius;
  quickInputGlobalShortcut: string;
  previewLines: number;
  skipLeadingTags: boolean;
  searchPreviewSnippetCount: number;
  hoverPreviewWidth: number;
  hoverPreviewHeight: number;
  cardImageMode: CardImageMode;
  cardImageFit: CardImageFit;
  lastFolderPath: string;
  folderSiblingOrders: FolderSiblingOrders;
  folderDescendingNameSorts: string[];
  navigationSorting: NavigationSorting;
  expandedFolderPaths: string[];
  expandedTagPaths: string[];
  visiblePropertyKeys: string[];
  expandedPropertyKeys: string[];
  boxes: CardBoxDefinition[];
  favorites: FavoriteEntry[];
  activeBoxId: string | null;
  navPaneWidth: number;
  navPaneCollapsed: boolean;
  sectionCollapsed: Record<NavSectionId, boolean>;
  showNavItemCounts: boolean;
  navSectionOrder: NavSectionId[];
  ignoredTagSourceFolders: string[];
  hiddenFolderPaths: string[];
  hiddenTagPaths: string[];
  hiddenNavSections: NavSectionId[];
}

export type PartialPluginSettings = Omit<Partial<PluginSettings>, "sort" | "taskSort" | "filter" | "sectionCollapsed"> & {
  sort?: Partial<PluginSettings["sort"]>;
  taskSort?: Partial<PluginSettings["taskSort"]>;
  filter?: Partial<PluginSettings["filter"]>;
  sectionCollapsed?: Partial<PluginSettings["sectionCollapsed"]>;
};

export const DEFAULT_SETTINGS: PluginSettings = {
  iconDefaults: {},
  iconOverrides: {},
  recentIcons: [],
  emojiSkinTone: "",
  linksSort: { backlinks: { field: "reference-count", direction: "desc" }, outgoing: { field: "reference-count", direction: "desc" } },
  backlinkSnippetCount: 3,
  sort: {
    field: "mtime",
    direction: "desc",
  },
  group: { ...DEFAULT_GROUP_SPEC },
  taskSort: { ...DEFAULT_TASK_SORT },
  taskGroup: { ...DEFAULT_TASK_GROUP },
  filter: { tags: [], properties: [] },
  pinnedPaths: [],
  searchHistory: [],
  fileVisibility: "supported",
  includeSubfolders: true,
  defaultView: "cards",
  enhancedTaskEditing: false,
  autoCreatedDate: false,
  autoDoneDate: false,
  taskDateButtons: "compact",
  taskDateButtonStyle: "chips",
  taskDateHideSource: false,
  taskReportWeekEndDay: 4,
  taskCopyPreserveOriginal: false,
  taskCompletedStyle: "none",
  taskCardShowFile: false,
  taskDateColors: { ...DEFAULT_TASK_DATE_COLORS },
  viewModeColors: { ...DEFAULT_VIEW_MODE_COLORS },
  defaultCardOpenBehavior: DEFAULT_CARD_OPEN_BEHAVIOR,
  locateLinkCardOnOpen: false,
  dragInsertAction: DEFAULT_DRAG_INSERT_ACTION,
  enableHeadingDragInsert: false,
  cardCornerRadius: DEFAULT_CARD_CORNER_RADIUS,
  uiFontSize: "default",
  uiDensity: "default",
  cardStyle: "default",
  cardBackgroundColor: "theme",
  cardBackgroundOverrides: {},
  newNoteTemplate: DEFAULT_NEW_NOTE_TEMPLATE,
  boxNewNoteFolderPath: "",
  noteTemplates: [],
  templateStorageFolder: DEFAULT_TEMPLATE_STORAGE_FOLDER,
  quickInput: { ...DEFAULT_QUICK_INPUT },
  quickInputTemplateId: null,
  quickInputVisibility: { ...DEFAULT_QUICK_INPUT_VISIBILITY },
  quickInputWidth: DEFAULT_QUICK_INPUT_WIDTH,
  quickInputHeight: DEFAULT_QUICK_INPUT_HEIGHT,
  quickInputColor: "random",
  quickInputCornerRadius: "rounded",
  quickInputGlobalShortcut: "",
  previewLines: DEFAULT_PREVIEW_LINES,
  skipLeadingTags: false,
  searchPreviewSnippetCount: DEFAULT_SEARCH_PREVIEW_SNIPPET_COUNT,
  hoverPreviewWidth: DEFAULT_HOVER_PREVIEW_WIDTH,
  hoverPreviewHeight: DEFAULT_HOVER_PREVIEW_HEIGHT,
  cardImageMode: "right",
  cardImageFit: "cover",
  lastFolderPath: "",
  folderSiblingOrders: {},
  folderDescendingNameSorts: [],
  navigationSorting: normalizeNavigationSorting(undefined),
  expandedFolderPaths: [], expandedTagPaths: [],
  visiblePropertyKeys: [], expandedPropertyKeys: [],
  boxes: [],
  favorites: [],
  activeBoxId: null,
  navPaneWidth: DEFAULT_NAV_PANE_WIDTH,
  navPaneCollapsed: false,
  sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
  showNavItemCounts: false,
  navSectionOrder: defaultNavSectionOrder(),
  ignoredTagSourceFolders: [], hiddenFolderPaths: [], hiddenTagPaths: [], hiddenNavSections: [],
};

export { SETTINGS_SCHEMA_VERSION } from "./settings-schema";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeSortField(value: unknown): SortField {
  return value === "ctime" || value === "name" ? value : "mtime";
}

function normalizeSortDirection(value: unknown): SortDirection {
  return value === "asc" ? "asc" : "desc";
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0);
}

function normalizePinnedPaths(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((path): path is string => typeof path === "string" && path.trim().length > 0);
}

function normalizeDefaultView(value: unknown): DefaultViewMode {
  return normalizeDefaultViewMode(value);
}

export function isDefaultCardOpenBehavior(value: string): value is DefaultCardOpenBehavior {
  return value === "smart" || value === "new-tab" || value === "split-right" || value === "new-window";
}

export function isDragInsertAction(value: string): value is DragInsertAction {
  return value === "ask" || value === "wiki" || value === "embed" || value === "content" || value === "title-content";
}

export function isCardCornerRadius(value: string): value is CardCornerRadius {
  return value === "compact" || value === "medium" || value === "rounded";
}

export function isNewNoteTemplate(value: string): value is NewNoteTemplate {
  return value === "tags-frontmatter" || value === "blank";
}

function normalizeDefaultCardOpenBehavior(value: unknown): DefaultCardOpenBehavior {
  return typeof value === "string" && isDefaultCardOpenBehavior(value)
    ? value
    : DEFAULT_CARD_OPEN_BEHAVIOR;
}

function normalizeDragInsertAction(value: unknown): DragInsertAction {
  return typeof value === "string" && isDragInsertAction(value)
    ? value
    : DEFAULT_DRAG_INSERT_ACTION;
}

function normalizeCardCornerRadius(value: unknown): CardCornerRadius {
  return typeof value === "string" && isCardCornerRadius(value)
    ? value
    : DEFAULT_CARD_CORNER_RADIUS;
}

function normalizeNewNoteTemplate(value: unknown): NewNoteTemplate {
  return typeof value === "string" && isNewNoteTemplate(value)
    ? value
    : DEFAULT_NEW_NOTE_TEMPLATE;
}

function normalizeLastFolderPath(value: unknown, rawLastViewMode: unknown): string {
  if (typeof value === "string") {
    return value === "/" ? "" : value;
  }

  return rawLastViewMode === "all-notes" ? "" : DEFAULT_SETTINGS.lastFolderPath;
}

function normalizeNavPaneWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_NAV_PANE_WIDTH;
  }

  const rounded = Math.round(value);
  if (rounded < NAV_PANE_WIDTH_MIN) {
    return NAV_PANE_WIDTH_MIN;
  }
  if (rounded > NAV_PANE_WIDTH_MAX) {
    return NAV_PANE_WIDTH_MAX;
  }
  return rounded;
}

function normalizeBooleanSetting(value: unknown, defaultValue: boolean): boolean {
  return typeof value === "boolean" ? value : defaultValue;
}

function normalizeSearchPreviewSnippetCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_SEARCH_PREVIEW_SNIPPET_COUNT;
  }
  return Math.min(SEARCH_PREVIEW_SNIPPET_COUNT_MAX,
    Math.max(SEARCH_PREVIEW_SNIPPET_COUNT_MIN, Math.round(value)));
}

function normalizeHoverPreviewDimension(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;
}

function normalizePreviewLines(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_PREVIEW_LINES;
  }

  const rounded = Math.round(value);
  if (rounded < PREVIEW_LINES_MIN) {
    return PREVIEW_LINES_MIN;
  }
  if (rounded > PREVIEW_LINES_MAX) {
    return PREVIEW_LINES_MAX;
  }
  return rounded;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") {
      continue;
    }
    const trimmed = entry.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function normalizeBoxSort(value: unknown): CardBoxSortSpec {
  const sort = isRecord(value) ? value : {};
  return {
    field: normalizeSortField(sort.field),
    direction: normalizeSortDirection(sort.direction),
  };
}

function normalizeRule(value: unknown): Rule | null {
  if (!isRecord(value)) {
    return null;
  }

  const folder = typeof value.folder === "string" ? (value.folder === "/" ? "" : value.folder) : "";
  const includeSubfolders =
    typeof value.includeSubfolders === "boolean" ? value.includeSubfolders : true;
  const tags = normalizeTags(value.tags);
  const rawId = typeof value.id === "string" ? value.id.trim() : "";
  const content = { folder, includeSubfolders, tags, properties: normalizePropertyFilterClauses(value.properties) };

  return {
    ...content,
    id: rawId.length > 0 ? rawId : deriveRuleId(content),
    name: typeof value.name === "string" ? value.name.trim() : "",
  };
}

function normalizeRules(value: unknown): Rule[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const result: Rule[] = [];
  const seenIds = new Set<string>();
  for (const [index, entry] of value.entries()) {
    const rule = normalizeRule(entry);
    if (rule === null) {
      continue;
    }
    if (seenIds.has(rule.id)) {
      // A hand-edited box can carry an explicit id equal to the indexed
      // candidate, so keep advancing the suffix until it is genuinely free.
      const derived = deriveRuleId(rule);
      let candidate = derived;
      let suffix = index;
      while (seenIds.has(candidate)) {
        candidate = `${derived}#${suffix}`;
        suffix += 1;
      }
      rule.id = candidate;
    }
    seenIds.add(rule.id);
    result.push(rule);
  }
  return result;
}

function normalizeBox(value: unknown): CardBoxDefinition | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = typeof value.id === "string" ? value.id.trim() : "";
  if (id.length === 0) {
    return null;
  }

  const name = typeof value.name === "string" && value.name.trim().length > 0 ? value.name : id;
  const query = normalizeQuery(value.query);
  const manualPaths = normalizeStringArray(value.manualPaths);
  const manualSet = new Set(manualPaths);
  // Invariant: manualPaths ∩ excludedPaths = ∅ (manual add wins over exclude).
  const excludedPaths = normalizeStringArray(value.excludedPaths).filter(
    (path) => !manualSet.has(path),
  );

  return {
    id,
    name,
    rules: query ? [] : normalizeRules(value.rules),
    ...(query ? { query } : {}),
    ...(value.draw !== undefined ? { draw: normalizeBoxDraw(value.draw) } : {}),
    ...(normalizeBoxDrawProgress(value.drawProgress) ? { drawProgress: normalizeBoxDrawProgress(value.drawProgress) } : {}),
    manualPaths,
    excludedPaths,
    pinnedPaths: normalizeStringArray(value.pinnedPaths),
    sort: normalizeBoxSort(value.sort),
    group: normalizeGroupSpec(value.group),
    ...normalizeOptionalBoxTaskView(value),
  };
}

function normalizeBoxes(value: unknown): CardBoxDefinition[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const result: CardBoxDefinition[] = [];
  const seenIds = new Set<string>();
  for (const entry of value) {
    const box = normalizeBox(entry);
    if (box === null || seenIds.has(box.id)) {
      continue;
    }
    seenIds.add(box.id);
    result.push(box);
  }
  return result;
}

function normalizeFavorites(value: unknown): FavoriteEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const result: FavoriteEntry[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || !isFavoriteKind(entry.kind) || typeof entry.ref !== "string") {
      continue;
    }
    const ref = normalizeFavoriteRef(entry.kind, entry.ref);
    if (ref === null) {
      continue;
    }
    const dedupeKey = `${entry.kind}\u0000${ref}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    result.push({ kind: entry.kind, ref });
  }
  // The array order is the user's manual order: new favorites append to the
  // tail and drag reorders write straight into it, so persistence must never
  // re-sort. Kind grouping for display happens in the navigation projection.
  return result;
}

function normalizeActiveBoxId(value: unknown, boxes: CardBoxDefinition[]): string | null {
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }

  return boxes.some((box) => box.id === value) ? value : null;
}

function flattenLayers(raw: Record<string, unknown>): Record<string, unknown> {
  const preferences = isRecord(raw.preferences) ? raw.preferences : {};
  const workspace = isRecord(raw.workspace) ? raw.workspace : {};
  const userData = isRecord(raw.userData) ? raw.userData : {};
  return {
    ...preferences,
    lastFolderPath: workspace.lastFolderPath,
    expandedFolderPaths: workspace.expandedFolderPaths, expandedTagPaths: workspace.expandedTagPaths,
    expandedPropertyKeys: workspace.expandedPropertyKeys,
    activeBoxId: workspace.activeBoxId,
    filter: { tags: workspace.filterTags, properties: workspace.filterProperties, tree: workspace.filterTree },
    navPaneWidth: workspace.navPaneWidth,
    navPaneCollapsed: workspace.navPaneCollapsed,
    sectionCollapsed: workspace.sectionCollapsed,
    boxes: userData.boxes,
    noteTemplates: userData.noteTemplates,
    folderSiblingOrders: userData.folderSiblingOrders,
    folderDescendingNameSorts: userData.folderDescendingNameSorts,
    navigationSorting: userData.navigationSorting,
    favorites: userData.favorites,
    pinnedPaths: userData.pinnedPaths,
    searchHistory: userData.searchHistory,
    cardBackgroundOverrides: userData.cardBackgroundOverrides,
    iconOverrides: userData.iconOverrides,
    recentIcons: userData.recentIcons,
    ignoredTagSourceFolders: userData.ignoredTagSourceFolders, hiddenFolderPaths: userData.hiddenFolderPaths, hiddenTagPaths: userData.hiddenTagPaths,
  };
}

function normalizeSectionCollapsed(data: Record<string, unknown>): Record<NavSectionId, boolean> {
  const record = isRecord(data.sectionCollapsed) ? data.sectionCollapsed : {};
  const legacyKeys: Partial<Record<NavSectionId, string>> = {
    favorites: "favoritesSectionCollapsed",
    folders: "folderSectionCollapsed",
    tags: "tagSectionCollapsed",
    boxes: "boxSectionCollapsed",
  };
  const result = { ...DEFAULT_SETTINGS.sectionCollapsed };
  for (const section of Object.keys(result) as NavSectionId[]) {
    const legacyKey = legacyKeys[section];
    const legacy = legacyKey === undefined ? undefined : data[legacyKey];
    if (typeof legacy === "boolean") result[section] = legacy;
    if (typeof record[section] === "boolean") result[section] = record[section];
  }
  return result;
}

export function normalizeLinksSort(value: unknown): LinksSortSpec {
  const sort = isRecord(value) ? value : {};
  return { field: sort.field === "name" || sort.field === "mtime" || sort.field === "ctime" ? sort.field : "reference-count", direction: sort.direction === "asc" ? "asc" : "desc" };
}

function normalizeFlatSettings(raw: unknown): PluginSettings {
  const data = isRecord(raw) ? raw : {};
  const sort = isRecord(data.sort) ? data.sort : {};
  const filter = isRecord(data.filter) ? data.filter : {};
  const tree = normalizeQuery(filter.tree);
  const linksSort = isRecord(data.linksSort) ? data.linksSort : {};
  const boxes = normalizeBoxes(data.boxes);
  // Cross-field pass: visible keys first, then expansion/filters against them,
  // so no active clause or expansion can survive a hidden key.
  const visiblePropertyKeys = normalizeVisiblePropertyKeys(data.visiblePropertyKeys);
  const visiblePropertyKeySet = new Set(visiblePropertyKeys);

  return {
    sort: {
      field: normalizeSortField(sort.field),
      direction: normalizeSortDirection(sort.direction),
    },
    linksSort: { backlinks: normalizeLinksSort(linksSort.backlinks), outgoing: normalizeLinksSort(linksSort.outgoing) },
    backlinkSnippetCount: data.backlinkSnippetCount === "all" || data.backlinkSnippetCount === 1 || data.backlinkSnippetCount === 2 ? data.backlinkSnippetCount : 3,
    group: normalizeVisibleGroupSpec(data.group, visiblePropertyKeySet),
    taskSort: normalizeTaskSortSpec(data.taskSort),
    taskGroup: normalizeTaskGroupSpec(data.taskGroup),
    taskDateColors: normalizeTaskDateColors(data.taskDateColors),
    viewModeColors: normalizeViewModeColors(data.viewModeColors),
    filter: {
      tags: normalizeTags(filter.tags),
      ...(tree ? { tree } : {}),
      properties: normalizePropertyFilterClauses(filter.properties, visiblePropertyKeySet),
    },
    pinnedPaths: normalizePinnedPaths(data.pinnedPaths),
    searchHistory: normalizeSearchHistory(data.searchHistory),
    fileVisibility: isFileVisibility(data.fileVisibility) ? data.fileVisibility : DEFAULT_SETTINGS.fileVisibility,
    includeSubfolders: normalizeBooleanSetting(data.includeSubfolders, DEFAULT_SETTINGS.includeSubfolders),
    defaultView: normalizeDefaultView(data.defaultView),
    enhancedTaskEditing: normalizeBooleanSetting(data.enhancedTaskEditing, DEFAULT_SETTINGS.enhancedTaskEditing),
    autoCreatedDate: normalizeBooleanSetting(data.autoCreatedDate, DEFAULT_SETTINGS.autoCreatedDate),
    autoDoneDate: normalizeBooleanSetting(data.autoDoneDate, DEFAULT_SETTINGS.autoDoneDate),
    taskDateButtons: normalizeTaskDateButtonsMode(data.taskDateButtons),
    taskDateButtonStyle: normalizeTaskDateButtonStyle(data.taskDateButtonStyle),
    taskDateHideSource: normalizeBooleanSetting(data.taskDateHideSource, DEFAULT_SETTINGS.taskDateHideSource),
    taskReportWeekEndDay: typeof data.taskReportWeekEndDay === "number" && Number.isInteger(data.taskReportWeekEndDay) && data.taskReportWeekEndDay >= 0 && data.taskReportWeekEndDay <= 6 ? data.taskReportWeekEndDay : 4,
    taskCopyPreserveOriginal: normalizeBooleanSetting(data.taskCopyPreserveOriginal, false),
    taskCompletedStyle: data.taskCompletedStyle === "strikethrough" || data.taskCompletedStyle === "muted" ? data.taskCompletedStyle : "none",
    taskCardShowFile: normalizeBooleanSetting(data.taskCardShowFile, DEFAULT_SETTINGS.taskCardShowFile),
    defaultCardOpenBehavior: normalizeDefaultCardOpenBehavior(data.defaultCardOpenBehavior),
    locateLinkCardOnOpen: normalizeBooleanSetting(data.locateLinkCardOnOpen, false),
    dragInsertAction: normalizeDragInsertAction(data.dragInsertAction),
    enableHeadingDragInsert: normalizeBooleanSetting(data.enableHeadingDragInsert, false),
    cardCornerRadius: normalizeCardCornerRadius(data.cardCornerRadius),
    uiFontSize: isUiFontSize(data.uiFontSize) ? data.uiFontSize : DEFAULT_SETTINGS.uiFontSize,
    uiDensity: isUiDensity(data.uiDensity) ? data.uiDensity : DEFAULT_SETTINGS.uiDensity,
    cardBackgroundColor: isCardBackgroundColor(data.cardBackgroundColor) ? data.cardBackgroundColor : "theme",
    cardBackgroundOverrides: normalizeCardBackgroundOverrides(data.cardBackgroundOverrides),
    iconDefaults: normalizeIconDefaults(data.iconDefaults),
    iconOverrides: normalizeIconOverrides(data.iconOverrides),
    recentIcons: normalizeRecentIcons(data.recentIcons),
    emojiSkinTone: normalizeEmojiSkinTone(data.emojiSkinTone),
    cardStyle: isCardStyle(data.cardStyle) ? data.cardStyle : DEFAULT_SETTINGS.cardStyle,
    newNoteTemplate: normalizeNewNoteTemplate(data.newNoteTemplate),
    boxNewNoteFolderPath: typeof data.boxNewNoteFolderPath === "string" ? data.boxNewNoteFolderPath.trim().replace(/^\/$/, "") : "",
    noteTemplates: normalizeNoteTemplates(data.noteTemplates),
    templateStorageFolder: typeof data.templateStorageFolder === "string" ? data.templateStorageFolder : DEFAULT_SETTINGS.templateStorageFolder,
    quickInputGlobalShortcut: typeof data.quickInputGlobalShortcut === "string" ? data.quickInputGlobalShortcut.trim() : "",
    quickInput: normalizeQuickInput(data.quickInput),
    quickInputTemplateId: typeof data.quickInputTemplateId === "string" ? data.quickInputTemplateId.trim() || null : null,
    quickInputVisibility: normalizeQuickInputVisibility(data.quickInputVisibility),
    quickInputWidth: normalizeHoverPreviewDimension(data.quickInputWidth,
      DEFAULT_QUICK_INPUT_WIDTH, QUICK_INPUT_WIDTH_MIN, QUICK_INPUT_WIDTH_MAX),
    quickInputHeight: normalizeHoverPreviewDimension(data.quickInputHeight,
      DEFAULT_QUICK_INPUT_HEIGHT, QUICK_INPUT_HEIGHT_MIN, QUICK_INPUT_HEIGHT_MAX),
    quickInputCornerRadius: normalizeCardCornerRadius(data.quickInputCornerRadius),
    quickInputColor: isQuickInputColor(data.quickInputColor) ? data.quickInputColor : DEFAULT_SETTINGS.quickInputColor,
    previewLines: normalizePreviewLines(data.previewLines),
    skipLeadingTags: typeof data.skipLeadingTags === "boolean" ? data.skipLeadingTags : DEFAULT_SETTINGS.skipLeadingTags,
    searchPreviewSnippetCount: normalizeSearchPreviewSnippetCount(data.searchPreviewSnippetCount),
    hoverPreviewWidth: normalizeHoverPreviewDimension(data.hoverPreviewWidth,
      DEFAULT_HOVER_PREVIEW_WIDTH, HOVER_PREVIEW_WIDTH_MIN, HOVER_PREVIEW_WIDTH_MAX),
    hoverPreviewHeight: normalizeHoverPreviewDimension(data.hoverPreviewHeight,
      DEFAULT_HOVER_PREVIEW_HEIGHT, HOVER_PREVIEW_HEIGHT_MIN, HOVER_PREVIEW_HEIGHT_MAX),
    cardImageMode: isCardImageMode(data.cardImageMode) ? data.cardImageMode : DEFAULT_SETTINGS.cardImageMode,
    cardImageFit: isCardImageFit(data.cardImageFit) ? data.cardImageFit : DEFAULT_SETTINGS.cardImageFit,
    lastFolderPath: normalizeLastFolderPath(data.lastFolderPath, data.lastViewMode),
    expandedFolderPaths: normalizeExpandedFolderPaths(data.expandedFolderPaths), expandedTagPaths: normalizeExpandedTagPaths(data.expandedTagPaths),
    visiblePropertyKeys,
    expandedPropertyKeys: normalizeExpandedPropertyKeys(data.expandedPropertyKeys, visiblePropertyKeySet),
    boxes: boxes.map((box) => ({ ...box, group: normalizeVisibleGroupSpec(box.group, visiblePropertyKeySet) })),
    folderSiblingOrders: normalizeFolderSiblingOrders(data.folderSiblingOrders),
    folderDescendingNameSorts: normalizeFolderDescendingNameSorts(data.folderDescendingNameSorts),
    navigationSorting: normalizeNavigationSorting(data.navigationSorting),
    favorites: normalizeFavorites(data.favorites),
    activeBoxId: normalizeActiveBoxId(data.activeBoxId, boxes),
    navPaneWidth: normalizeNavPaneWidth(data.navPaneWidth),
    navPaneCollapsed: normalizeBooleanSetting(data.navPaneCollapsed, DEFAULT_SETTINGS.navPaneCollapsed),
    sectionCollapsed: normalizeSectionCollapsed(data),
    showNavItemCounts: normalizeBooleanSetting(data.showNavItemCounts, DEFAULT_SETTINGS.showNavItemCounts),
    navSectionOrder: normalizeNavSectionOrder(data.navSectionOrder),
    ignoredTagSourceFolders: normalizeHiddenFolderPaths(data.ignoredTagSourceFolders), hiddenFolderPaths: normalizeHiddenFolderPaths(data.hiddenFolderPaths),
    hiddenTagPaths: normalizeHiddenTagPaths(data.hiddenTagPaths),
    hiddenNavSections: normalizeHiddenNavSections(data.hiddenNavSections),
  };
}

export function migrateSettings(raw: unknown): PluginSettings {
  const data = isRecord(raw) ? raw : {};
  // Refuse a future schema before flattenLayers could reinterpret its layers.
  assertSupportedSettingsSchema(data.schemaVersion);
  return normalizeFlatSettings(data.schemaVersion === 2 || data.schemaVersion === 3 ? flattenLayers(data) : data);
}

export function normalizeSettings(raw: unknown): PluginSettings {
  return migrateSettings(raw);
}

export function mergeSettings(current: PluginSettings, patch: PartialPluginSettings): PluginSettings {
  return normalizeSettings({
    ...current,
    ...patch,
    sort: { ...current.sort, ...patch.sort },
    taskSort: { ...current.taskSort, ...patch.taskSort },
    filter: { ...current.filter, ...patch.filter },
    sectionCollapsed: { ...current.sectionCollapsed, ...patch.sectionCollapsed },
  });
}
