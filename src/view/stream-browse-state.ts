import type { GroupSpec } from "../card-grouping-settings";
import type { DefaultViewMode, LinksSortSpec, PluginSettings } from "../settings";
import type { TaskGroupSpec, TaskSortSpec } from "../task-view-settings";
import { fromSimple, queryFolders } from "../query";
import type { QueryGroup, QueryNode } from "../query-types";
import type { CardScope, FolderScope } from "./scope";
import { resolveSourceCapabilities } from "./source-capabilities";
import { resolveViewConfig, type ResolvedViewConfig } from "./view-config";
import type { ViewContext } from "./view-context";

/** Browse choices belong to a stream; authored membership and pins remain shared. */
export interface StreamBrowseState {
  filter: PluginSettings["filter"];
  sort: LinksSortSpec;
  group: GroupSpec;
  viewMode: DefaultViewMode;
  taskSort: TaskSortSpec;
  taskGroup: TaskGroupSpec;
}

export function createStreamBrowseState(scope: CardScope, sharedSettings: PluginSettings): StreamBrowseState {
  const config = resolveViewConfig(scope, sharedSettings);
  return {
    filter: { tags: [], properties: [] },
    sort: { ...config.sort },
    group: { ...config.group },
    viewMode: config.viewMode,
    taskSort: { ...config.taskSort },
    taskGroup: { ...config.taskGroup },
  };
}

export function getBrowseFilter(context: ViewContext): PluginSettings["filter"] {
  return context.browse?.get().filter ?? context.getSettings().filter;
}

export function getStreamViewConfig(context: ViewContext, scope = context.store.getScope()): ResolvedViewConfig {
  const shared = resolveViewConfig(scope, context.getSettings());
  const browse = context.browse?.get();
  if (!browse) return shared;
  return {
    ...shared,
    sort: browse.sort,
    group: browse.group,
    viewMode: resolveSourceCapabilities(scope).taskView ? browse.viewMode : "cards",
    taskSort: browse.taskSort,
    taskGroup: browse.taskGroup,
  };
}

/** Matches SettingsStore's partial-filter merge without creating a settings overlay. */
export async function setBrowseFilter(
  context: ViewContext,
  partialFilter: Partial<PluginSettings["filter"]>,
  options?: { skipViewUpdate: boolean },
): Promise<void> {
  const previous = getBrowseFilter(context);
  const scope = "tree" in partialFilter ? context.store.getScope() : undefined;
  const changedRange = !options?.skipViewUpdate && scope?.kind === "folder"
    && JSON.stringify(candidateFolders(scope, previous.tree)) !== JSON.stringify(candidateFolders(scope, partialFilter.tree));
  if (!context.browse) {
    if (changedRange) {
      const writing = context.saveSettings({ filter: partialFilter }, { skipViewUpdate: true });
      await Promise.all([writing, context.requestUpdate("reload", "settings-change")]);
      return;
    }
    await context.saveSettings({ filter: partialFilter }, options);
    return;
  }
  context.browse.update({ filter: { ...getBrowseFilter(context), ...partialFilter } });
  if (!options?.skipViewUpdate) await context.requestUpdate(changedRange ? "reload" : "reproject", "settings-change");
}

/** Desktop folder traversal follows the captured scope, mobile follows its device setting. */
export function getBrowseIncludeSubfolders(context: ViewContext): boolean {
  const scope = context.store.getScope();
  if (scope.kind === "folder" && (context.browse || getBrowseFilter(context).tree)) return scope.includeSubfolders;
  return context.getSettings().includeSubfolders;
}

/** Source changes reset defaults; changing a folder's recursion keeps its browse choices. */
export function isSameBrowseSource(left: CardScope, right: CardScope): boolean {
  switch (left.kind) {
    case "folder": return right.kind === "folder" && left.path === right.path;
    case "box": return right.kind === "box" && left.boxId === right.boxId;
    case "links": return right.kind === "links" && left.notePath === right.notePath && left.direction === right.direction;
  }
}

/** A saved editor tree includes the folder constraint. Navigation shortcuts
 * added afterwards are an outer conjunction, never inserted into a nested OR. */
export function getQueryTree(context: ViewContext): QueryGroup {
  const filter = getBrowseFilter(context);
  const scope = context.store.getScope();
  if (!filter.tree) return fromSimple(filter, scope.kind === "folder" ? scope : undefined);
  if (!filter.tags.length && !filter.properties.length) return filter.tree;
  const extra = fromSimple(filter);
  const ids = new Set<string>();
  function visit(node: QueryNode) {
    ids.add(node.id);
    if (node.kind === "group") node.children.forEach(visit);
  }
  visit(filter.tree);
  for (const node of [extra, ...extra.children]) {
    while (ids.has(node.id)) node.id = "quick-" + node.id;
    ids.add(node.id);
  }
  extra.children.unshift(filter.tree);
  return extra;
}

export function queryConditionCount(tree?: QueryGroup): number {
  return tree?.children.reduce((total, node) => total + (node.kind === "group" ? queryConditionCount(node) : 1), 0) ?? 0;
}

export function candidateFolders(scope: FolderScope, tree?: QueryGroup) {
  return tree ? queryFolders(tree) ?? [{ path: "", includeSubfolders: true }]
    : [{ path: scope.path, includeSubfolders: scope.includeSubfolders }];
}
