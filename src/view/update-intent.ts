import { navigationSortingEqual } from "../navigation-sorting";
import { folderSiblingOrdersEqual } from "../folder-sibling-orders";
import type { GroupSpec } from "../card-grouping-settings";
import { DEFAULT_TASK_GROUP, DEFAULT_TASK_SORT, type TaskGroupSpec, type TaskSortSpec } from "../task-view-settings";
import { propertyFilterClausesEqual } from "../property-filter-settings";
import type { PluginSettings } from "../settings";
import { getBoxMembershipSignature } from "./card-boxes";
import { NAVIGATION_SECTION_ORDER } from "./navigation-model";
import type { CardScope } from "./scope";
import type { CardBoxDefinition, FavoriteEntry, Rule } from "./types";

/**
 * Update strength, weakest to strongest. When a settings key is added, update
 * both resolveSettingsUpdateIntent and its exhaustive expectation table.
 */
export type ViewUpdateIntent = "patch" | "reproject" | "rehydrate" | "reload";

export const UPDATE_INTENT_RANK: Record<ViewUpdateIntent, number> = {
  patch: 0,
  reproject: 1,
  rehydrate: 2,
  reload: 3,
};

export function maxIntent(a: ViewUpdateIntent, b: ViewUpdateIntent): ViewUpdateIntent {
  return UPDATE_INTENT_RANK[a] >= UPDATE_INTENT_RANK[b] ? a : b;
}

function mergeIntent(
  current: ViewUpdateIntent | null,
  next: ViewUpdateIntent | null,
): ViewUpdateIntent | null {
  if (next === null) {
    return current;
  }
  return current === null ? next : maxIntent(current, next);
}

function stringArraysEqual(previous: readonly string[], next: readonly string[]): boolean {
  return previous.length === next.length && previous.every((value, index) => value === next[index]);
}

function favoritesEqual(
  previous: readonly FavoriteEntry[],
  next: readonly FavoriteEntry[],
): boolean {
  return previous.length === next.length && previous.every(
    (favorite, index) => favorite.kind === next[index]?.kind && favorite.ref === next[index]?.ref,
  );
}

function taskSortsEqual(previous: TaskSortSpec | undefined, next: TaskSortSpec | undefined): boolean {
  const left = previous ?? DEFAULT_TASK_SORT;
  const right = next ?? DEFAULT_TASK_SORT;
  return left.field === right.field && left.direction === right.direction;
}

function taskGroupsEqual(previous: TaskGroupSpec | undefined, next: TaskGroupSpec | undefined): boolean {
  const left = previous ?? DEFAULT_TASK_GROUP;
  const right = next ?? DEFAULT_TASK_GROUP;
  return left.dimension === right.dimension && left.timeGranularity === right.timeGranularity;
}

function groupsEqual(previous: GroupSpec, next: GroupSpec): boolean {
  return previous.dimension === next.dimension
    && previous.timeGranularity === next.timeGranularity
    && previous.propertyKey === next.propertyKey
    && previous.orderBy === next.orderBy
    && previous.orderDirection === next.orderDirection;
}

/**
 * Task buckets read `card.taskSummary` straight off the record and are
 * deliberately uncached, but a non-task scope load leaves that field `null` on
 * every card it has not hydrated yet. A reprojection would therefore drop the
 * unhydrated majority into the "no tasks" bucket, so switching *into* the task
 * dimension has to rebuild the records. Switching *out of* it needs nothing:
 * stale-but-correct summaries are harmless because nothing reads them.
 */
export function groupTransitionRequiresReload(previous: GroupSpec, next: GroupSpec): boolean {
  return next.dimension === "task" && previous.dimension !== "task";
}

/** Membership lives in the box signature; identity only changes header labels. */
function ruleIdentitiesEqual(previous: readonly Rule[], next: readonly Rule[]): boolean {
  return previous.length === next.length && previous.every(
    (rule, index) => rule.id === next[index]?.id && rule.name === next[index]?.name,
  );
}

export function resolveBoxesUpdateIntent(
  previousBoxes: readonly CardBoxDefinition[],
  nextBoxes: readonly CardBoxDefinition[],
  activeBoxId: string | null,
): ViewUpdateIntent | null {
  if (JSON.stringify(previousBoxes) === JSON.stringify(nextBoxes)) {
    return null;
  }
  if (activeBoxId === null) {
    return "patch";
  }

  const previousBox = previousBoxes.find((box) => box.id === activeBoxId);
  const nextBox = nextBoxes.find((box) => box.id === activeBoxId);
  if (!previousBox || !nextBox) {
    return "patch";
  }
  if (getBoxMembershipSignature(previousBox) !== getBoxMembershipSignature(nextBox)) {
    return "reload";
  }
  if (groupTransitionRequiresReload(previousBox.group, nextBox.group)) {
    return "reload";
  }

  if (JSON.stringify(previousBox.draw) !== JSON.stringify(nextBox.draw)
    || JSON.stringify(previousBox.drawProgress) !== JSON.stringify(nextBox.drawProgress)) return "reproject";
  const sortChanged = previousBox.sort.field !== nextBox.sort.field
    || previousBox.sort.direction !== nextBox.sort.direction;
  const taskViewChanged = !taskSortsEqual(previousBox.taskSort, nextBox.taskSort)
    || !taskGroupsEqual(previousBox.taskGroup, nextBox.taskGroup);
  return sortChanged
    || !stringArraysEqual(previousBox.pinnedPaths, nextBox.pinnedPaths)
    || !groupsEqual(previousBox.group, nextBox.group)
    || taskViewChanged
    || JSON.stringify(previousBox.query) !== JSON.stringify(nextBox.query)
    || !ruleIdentitiesEqual(previousBox.rules, nextBox.rules)
    ? "reproject"
    : "patch";
}

/**
 * The box whose persistence drives this update's grade: the runtime scope's
 * box when a view dispatches with its scope, otherwise the persisted session
 * projection. Exhaustive so a future source must declare its box activity.
 */
function resolveActiveBoxIdForIntent(
  scope: CardScope | undefined,
  next: PluginSettings,
): string | null {
  if (scope === undefined) {
    return next.activeBoxId;
  }
  switch (scope.kind) {
    case "box":
      return scope.boxId;
    case "folder":
    case "links":
      return null;
    default: {
      const exhaustive: never = scope;
      throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
    }
  }
}

/**
 * Compares every PluginSettings key by semantic value. Keep this resolver and
 * its exhaustive test expectation table synchronized when adding a setting.
 */
export function resolveSettingsUpdateIntent(
  previous: PluginSettings,
  next: PluginSettings,
  scope?: CardScope,
): ViewUpdateIntent | null {
  let intent: ViewUpdateIntent | null = null;
  if (JSON.stringify(previous.iconDefaults) !== JSON.stringify(next.iconDefaults)
    || JSON.stringify(previous.iconOverrides) !== JSON.stringify(next.iconOverrides)
    || JSON.stringify(previous.recentIcons) !== JSON.stringify(next.recentIcons)
    || previous.emojiSkinTone !== next.emojiSkinTone) intent = "patch";
  if (previous.fileVisibility !== next.fileVisibility) intent = "reload";

  if (previous.backlinkSnippetCount !== next.backlinkSnippetCount) {
    intent = mergeIntent(intent, scope && scope.kind !== "links" ? "patch" : "rehydrate");
  }
  for (const direction of ["backlinks", "outgoing"] as const) {
    if (previous.linksSort[direction].field !== next.linksSort[direction].field || previous.linksSort[direction].direction !== next.linksSort[direction].direction) {
      intent = mergeIntent(intent, !scope || (scope.kind === "links" && scope.direction === direction) ? "reproject" : "patch");
    }
  }

  if (previous.includeSubfolders !== next.includeSubfolders) {
    intent = mergeIntent(intent, "reload");
  }

  if (JSON.stringify(previous.filter.tree) !== JSON.stringify(next.filter.tree)
    || !stringArraysEqual(previous.filter.tags, next.filter.tags)) {
    intent = mergeIntent(intent, "reproject");
  }
  if (!propertyFilterClausesEqual(previous.filter.properties, next.filter.properties)) {
    intent = mergeIntent(intent, "reproject");
  }
  if (!stringArraysEqual(previous.pinnedPaths, next.pinnedPaths)) {
    intent = mergeIntent(intent, "reproject");
  }
  if (previous.sort.field !== next.sort.field || previous.sort.direction !== next.sort.direction) {
    intent = mergeIntent(intent, "reproject");
  }
  if (!taskSortsEqual(previous.taskSort, next.taskSort)) {
    intent = mergeIntent(intent, "reproject");
  }
  if (!groupsEqual(previous.group, next.group)) {
    intent = mergeIntent(
      intent,
      groupTransitionRequiresReload(previous.group, next.group) ? "reload" : "reproject",
    );
  }
  if (!taskGroupsEqual(previous.taskGroup, next.taskGroup)) {
    intent = mergeIntent(intent, "reproject");
  }
  if (previous.defaultView !== next.defaultView) {
    intent = mergeIntent(intent, "reproject");
  }

  if (previous.skipLeadingTags !== next.skipLeadingTags
    || previous.previewLines !== next.previewLines
    || previous.searchPreviewSnippetCount !== next.searchPreviewSnippetCount) {
    intent = mergeIntent(intent, "rehydrate");
  }

  if (previous.enhancedTaskEditing !== next.enhancedTaskEditing) intent = mergeIntent(intent, "patch");
  if (previous.autoCreatedDate !== next.autoCreatedDate) intent = mergeIntent(intent, "patch");
  if (previous.autoDoneDate !== next.autoDoneDate) intent = mergeIntent(intent, "patch");
  if (previous.taskDateButtons !== next.taskDateButtons) intent = mergeIntent(intent, "patch");
  if (previous.taskDateButtonStyle !== next.taskDateButtonStyle) intent = mergeIntent(intent, "patch");
  if (previous.taskDateHideSource !== next.taskDateHideSource) intent = mergeIntent(intent, "patch");
  if (JSON.stringify(previous.taskDateColors) !== JSON.stringify(next.taskDateColors)) intent = mergeIntent(intent, "patch");
  if (JSON.stringify(previous.viewModeColors) !== JSON.stringify(next.viewModeColors)) intent = mergeIntent(intent, "patch");
  if (previous.taskReportWeekEndDay !== next.taskReportWeekEndDay || previous.taskCopyPreserveOriginal !== next.taskCopyPreserveOriginal) intent = mergeIntent(intent, "patch");
  if (previous.taskCompletedStyle !== next.taskCompletedStyle) intent = mergeIntent(intent, "patch");
  if (previous.taskCardShowFile !== next.taskCardShowFile) intent = mergeIntent(intent, "patch");
  if (previous.defaultCardOpenBehavior !== next.defaultCardOpenBehavior) intent = mergeIntent(intent, "patch");
  if (previous.locateLinkCardOnOpen !== next.locateLinkCardOnOpen) intent = mergeIntent(intent, "patch");
  if (previous.dragInsertAction !== next.dragInsertAction) intent = mergeIntent(intent, "patch");
  if (previous.enableHeadingDragInsert !== next.enableHeadingDragInsert) intent = mergeIntent(intent, "patch");
  if (previous.cardImageMode !== next.cardImageMode) intent = mergeIntent(intent, "patch");
  if (previous.cardImageFit !== next.cardImageFit) intent = mergeIntent(intent, "patch");
  if (previous.hoverPreviewWidth !== next.hoverPreviewWidth) intent = mergeIntent(intent, "patch");
  if (previous.hoverPreviewHeight !== next.hoverPreviewHeight) intent = mergeIntent(intent, "patch");
  if (previous.cardCornerRadius !== next.cardCornerRadius) intent = mergeIntent(intent, "patch");
  if (previous.uiFontSize !== next.uiFontSize) intent = mergeIntent(intent, "patch");
  if (previous.uiDensity !== next.uiDensity) intent = mergeIntent(intent, "patch");
  if (previous.cardBackgroundColor !== next.cardBackgroundColor
    || JSON.stringify(previous.cardBackgroundOverrides) !== JSON.stringify(next.cardBackgroundOverrides)) intent = mergeIntent(intent, "patch");
  if (previous.cardStyle !== next.cardStyle) intent = mergeIntent(intent, "patch");
  if (previous.newNoteTemplate !== next.newNoteTemplate) intent = mergeIntent(intent, "patch");
  if (previous.boxNewNoteFolderPath !== next.boxNewNoteFolderPath) intent = mergeIntent(intent, "patch");
  if (previous.templateStorageFolder !== next.templateStorageFolder) intent = mergeIntent(intent, "patch");
  if (previous.quickInputTemplateId !== next.quickInputTemplateId) intent = mergeIntent(intent, "patch");
  if (JSON.stringify(previous.quickInput) !== JSON.stringify(next.quickInput)) intent = mergeIntent(intent, "patch");
  if (JSON.stringify(previous.quickInputVisibility) !== JSON.stringify(next.quickInputVisibility)) intent = mergeIntent(intent, "patch");
  if (previous.quickInputGlobalShortcut !== next.quickInputGlobalShortcut) intent = mergeIntent(intent, "patch");
  if (previous.quickInputWidth !== next.quickInputWidth) intent = mergeIntent(intent, "patch");
  if (previous.quickInputHeight !== next.quickInputHeight) intent = mergeIntent(intent, "patch");
  if (previous.quickInputCornerRadius !== next.quickInputCornerRadius) intent = mergeIntent(intent, "patch");
  if (previous.quickInputColor !== next.quickInputColor) intent = mergeIntent(intent, "patch");
  if (JSON.stringify(previous.noteTemplates) !== JSON.stringify(next.noteTemplates)) intent = mergeIntent(intent, "patch");
  if (previous.lastFolderPath !== next.lastFolderPath) intent = mergeIntent(intent, "patch");
  if (!stringArraysEqual(previous.expandedFolderPaths, next.expandedFolderPaths)) intent = mergeIntent(intent, "patch");
  if (!stringArraysEqual(previous.expandedTagPaths, next.expandedTagPaths)) intent = mergeIntent(intent, "patch");
  // Removing a visible key also removes its clause in the same normalized save;
  // the reproject above then covers the card-facing effect of that removal.
  if (!stringArraysEqual(previous.visiblePropertyKeys, next.visiblePropertyKeys)) intent = mergeIntent(intent, "patch");
  if (!stringArraysEqual(previous.expandedPropertyKeys, next.expandedPropertyKeys)) intent = mergeIntent(intent, "patch");
  for (const key of ["ignoredTagSourceFolders", "hiddenFolderPaths", "hiddenTagPaths", "hiddenNavSections"] as const) {
    if (!stringArraysEqual(previous[key], next[key])) intent = mergeIntent(intent, "patch");
  }
  if (!stringArraysEqual(previous.navSectionOrder, next.navSectionOrder)) intent = mergeIntent(intent, "patch");
  if (!folderSiblingOrdersEqual(previous.folderSiblingOrders, next.folderSiblingOrders)) intent = mergeIntent(intent, "patch");
  if (!stringArraysEqual(previous.folderDescendingNameSorts, next.folderDescendingNameSorts)) intent = mergeIntent(intent, "patch");
  if (!navigationSortingEqual(previous.navigationSorting, next.navigationSorting)) intent = mergeIntent(intent, "patch");
  if (!stringArraysEqual(previous.searchHistory, next.searchHistory)) intent = mergeIntent(intent, "patch");
  if (!favoritesEqual(previous.favorites, next.favorites)) intent = mergeIntent(intent, "patch");
  if (previous.activeBoxId !== next.activeBoxId) intent = mergeIntent(intent, "patch");
  if (previous.navPaneWidth !== next.navPaneWidth) intent = mergeIntent(intent, "patch");
  if (previous.navPaneCollapsed !== next.navPaneCollapsed) intent = mergeIntent(intent, "patch");
  for (const section of NAVIGATION_SECTION_ORDER) {
    if (previous.sectionCollapsed[section] !== next.sectionCollapsed[section]) {
      intent = mergeIntent(intent, "patch");
      break;
    }
  }
  if (previous.showNavItemCounts !== next.showNavItemCounts) intent = mergeIntent(intent, "patch");

  // SettingsStore callers have no view scope and retain the global/default
  // classification. View dispatch must always pass its runtime scope (C7).
  const activeBoxId = resolveActiveBoxIdForIntent(scope, next);
  return mergeIntent(intent, resolveBoxesUpdateIntent(previous.boxes, next.boxes, activeBoxId));
}
