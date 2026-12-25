import { mapBoxDrawProgress } from "./box-draw";
import type { App } from "obsidian";
import { DEFAULT_GROUP_SPEC } from "../card-grouping-settings";
import { normalizeOptionalBoxTaskView } from "../task-view-settings";
import {
  normalizePropertyFilterClauses, propertyFilterClausesEqual, type PropertyFilterClause,
} from "../property-filter-settings";
import {
  prunePathList,
  rewritePathListAfterRename,
  rewritePathReference,
} from "../path-references";
import { deriveRuleId, legacyRuleContent, type BoxGroupingRule } from "./box-rule-identity";
import { fromRules, newQueryId, normalizeQuery, queryEffective } from "../query";
import type { QueryGroup, QueryNode } from "../query-types";
import type { CardBoxDefinition, CardBoxSortSpec, Rule } from "./types";
import { boxQuery, compileBoxPathMatcher } from "./card-box-membership";
export const DEFAULT_BOX_SORT: CardBoxSortSpec = { field: "mtime", direction: "desc" };
export const DEFAULT_BOX_NAME = "New card box";
/** Projects membership fields only: renaming a rule is a label change, not a reload. */
export function getBoxMembershipSignature(box: CardBoxDefinition): string {
  const tree = box.query;
  const legacy = tree?.operator === "or"
    ? tree.children.map(child => child.kind === "group" ? legacyRuleContent(child) : undefined)
    : undefined;
  const rules = !tree
    ? box.rules.map(({ folder, includeSubfolders, tags, properties }) => ({ folder, includeSubfolders, tags, properties }))
    : legacy?.every(Boolean) ? legacy : undefined;
  return JSON.stringify({
    query: rules ? undefined : tree,
    rules,
    manual: box.manualPaths,
    excluded: box.excludedPaths,
  }, omitQueryLabels);
}
function omitQueryLabels(key: string, value: unknown): unknown {
  return key === "id" || key === "name" || key === "rule" ? undefined : value;
}

/** A named group gets its own bucket. The complete query is the final
 * fallback for automatic members outside the named branches. */
export function boxGroupingRules(box: CardBoxDefinition): Rule[] {
  if (!box.query) return box.rules;
  if (!queryEffective(box.query)) return [];
  const rules: BoxGroupingRule[] = [];
  function add(group: QueryGroup): void {
    rules.push({
      id: group.id, name: group.name ?? "", query: group,
      folder: "", includeSubfolders: true, tags: [], properties: [],
    });
  }
  function visit(group: QueryGroup): void {
    if (group.rule || group.name?.trim()) {
      if (queryEffective(group)) add(group);
      return;
    }
    if (group.operator === "not") return;
    for (const child of group.children) if (child.kind === "group") visit(child);
  }
  visit(box.query);
  if (rules.at(-1)?.query !== box.query) add(box.query);
  return rules;
}

/** Appending is a union with the complete existing expression. Copy the
 * incoming subtree with distinct ids even when both came from one view. */
export function addQueryToBox(box: CardBoxDefinition, incoming: QueryGroup): CardBoxDefinition {
  if (!queryEffective(incoming)) return box;
  const current = boxQuery(box);
  const union = current.operator === "or" && !current.rule && !current.name?.trim();
  const signature = (tree: QueryGroup) => JSON.stringify(normalizeQuery(tree), omitQueryLabels);
  const target = signature(incoming);
  if (signature(current) === target || (union && current.children.some(child =>
    child.kind === "group" && signature(child) === target))) return box;
  const ids = new Set<string>();
  function reserve(node: QueryNode): void {
    ids.add(node.id);
    if (node.kind === "group") node.children.forEach(reserve);
  }
  reserve(current);
  function freshId(): string {
    let id = newQueryId();
    while (ids.has(id)) id = newQueryId();
    return id;
  }
  const branch = structuredClone(incoming);
  function assignIds(node: QueryNode): void {
    node.id = freshId();
    if (node.kind === "group") node.children.forEach(assignIds);
  }
  assignIds(branch);
  branch.rule = true;
  const query: QueryGroup = union
    ? { ...current, children: [...current.children, branch] }
    : { kind: "group", id: freshId(), operator: "or", children: [current, branch] };
  return { ...box, rules: [], query };
}

/** Browse-mode scope snapshot used to seed a rule. */
export interface BrowseScope {
  folder: string;
  includeSubfolders: boolean;
  tags: string[];
  /** Baked by-value at save time; absent until the browse scope captures it. */
  properties?: PropertyFilterClause[];
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

export function generateBoxId(existing: CardBoxDefinition[]): string {
  const taken = new Set(existing.map((box) => box.id));
  let id = `box-${Date.now().toString(36)}-${randomSuffix()}`;
  while (taken.has(id)) id = `box-${Date.now().toString(36)}-${randomSuffix()}`;
  return id;
}

export function ensureUniqueBoxName(
  desired: string,
  boxes: CardBoxDefinition[],
  excludeId?: string,
): string {
  const base = desired.trim().length > 0 ? desired.trim() : DEFAULT_BOX_NAME;
  const taken = new Set(
    boxes.filter((box) => box.id !== excludeId).map((box) => box.name),
  );
  if (!taken.has(base)) {
    return base;
  }

  let counter = 2;
  while (taken.has(`${base} (${counter})`)) counter += 1;
  return `${base} (${counter})`;
}

export function findCardBox(
  boxes: CardBoxDefinition[],
  id: string | null,
): CardBoxDefinition | null {
  if (id === null) return null;
  return boxes.find((box) => box.id === id) ?? null;
}

export function createCardBox(
  name: string,
  boxes: CardBoxDefinition[],
  init: Partial<Omit<CardBoxDefinition, "id" | "name">> = {},
): CardBoxDefinition {
  return {
    id: generateBoxId(boxes),
    name: ensureUniqueBoxName(name, boxes),
    rules: init.rules ? init.rules.map(cloneRule) : [],
    ...(init.query ? { query: structuredClone(init.query) } : {}),
    manualPaths: init.manualPaths ? [...init.manualPaths] : [],
    excludedPaths: init.excludedPaths ? [...init.excludedPaths] : [],
    pinnedPaths: init.pinnedPaths ? [...init.pinnedPaths] : [],
    sort: init.sort ? { ...init.sort } : { ...DEFAULT_BOX_SORT },
    draw: init.draw ? { ...init.draw } : undefined,
    group: init.group ? { ...init.group } : { ...DEFAULT_GROUP_SPEC },
    ...normalizeOptionalBoxTaskView(init),
  };
}

/** Replace the box with the same id, or append when it does not exist yet. */
export function upsertCardBox(
  boxes: CardBoxDefinition[],
  box: CardBoxDefinition,
): CardBoxDefinition[] {
  const index = boxes.findIndex((candidate) => candidate.id === box.id);
  if (index === -1) return [...boxes, box];
  const next = [...boxes];
  next[index] = box;
  return next;
}

export function renameCardBox(
  boxes: CardBoxDefinition[],
  id: string,
  name: string,
): CardBoxDefinition[] {
  return boxes.map((box) =>
    box.id === id ? { ...box, name: ensureUniqueBoxName(name, boxes, id) } : box,
  );
}

export function deleteCardBox(
  boxes: CardBoxDefinition[],
  id: string,
): CardBoxDefinition[] {
  return boxes.filter((box) => box.id !== id);
}

export function duplicateCardBox(
  boxes: CardBoxDefinition[],
  id: string,
): CardBoxDefinition[] {
  const source = findCardBox(boxes, id);
  if (source === null) return boxes;

  const copy: CardBoxDefinition = {
    id: generateBoxId(boxes),
    name: ensureUniqueBoxName(`${source.name} (copy)`, boxes),
    rules: source.rules.map(cloneRule),
    ...(source.query ? { query: structuredClone(source.query) } : {}),
    manualPaths: [...source.manualPaths],
    excludedPaths: [...source.excludedPaths],
    pinnedPaths: [...source.pinnedPaths],
    sort: { ...source.sort },
    group: { ...source.group },
    draw: source.draw ? { ...source.draw } : undefined,
    ...normalizeOptionalBoxTaskView(source),
  };

  const index = boxes.findIndex((box) => box.id === id);
  const next = [...boxes];
  next.splice(index + 1, 0, copy);
  return next;
}

function cloneRule(rule: Rule): Rule {
  return {
    folder: rule.folder,
    includeSubfolders: rule.includeSubfolders,
    tags: [...rule.tags],
    properties: normalizePropertyFilterClauses(rule.properties),
    id: rule.id,
    name: rule.name,
  };
}

const byKey = (a: PropertyFilterClause, b: PropertyFilterClause): number =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

function rulesEqual(left: Rule, right: Rule): boolean {
  if (left.folder !== right.folder || left.includeSubfolders !== right.includeSubfolders) {
    return false;
  }
  if (left.tags.length !== right.tags.length) {
    return false;
  }
  const sortedLeft = [...left.tags].sort();
  const sortedRight = [...right.tags].sort();
  const leftClauses = normalizePropertyFilterClauses(left.properties).sort(byKey);
  const rightClauses = normalizePropertyFilterClauses(right.properties).sort(byKey);
  return sortedLeft.every((tag, index) => tag === sortedRight[index])
    && propertyFilterClausesEqual(leftClauses, rightClauses);
}

export function translateBrowseScopeToRule(scope: BrowseScope): Rule {
  const content = {
    folder: scope.folder === "/" ? "" : scope.folder,
    includeSubfolders: scope.includeSubfolders,
    tags: [...scope.tags],
    properties: normalizePropertyFilterClauses(scope.properties),
  };
  return { ...content, id: deriveRuleId(content), name: "" };
}

export function addRuleToBox(box: CardBoxDefinition, rule: Rule): CardBoxDefinition {
  if (box.query) return addQueryToBox(box, fromRules([rule]));
  const normalized = cloneRule(rule);
  if (box.rules.some((existing) => rulesEqual(existing, normalized))) {
    return box;
  }
  return { ...box, rules: [...box.rules, normalized] };
}

export function removeRuleFromBox(box: CardBoxDefinition, index: number): CardBoxDefinition {
  if (index < 0 || index >= box.rules.length) {
    return box;
  }
  return { ...box, rules: box.rules.filter((_, ruleIndex) => ruleIndex !== index) };
}

/** The modal can remove paths and change presentation settings. Preserve
 * live queries, pins, draw progress and changes made in other streams. */
export function mergeBoxConfiguration(
  original: CardBoxDefinition,
  draft: CardBoxDefinition,
  live: CardBoxDefinition,
): CardBoxDefinition {
  function applyRemovals(key: "manualPaths" | "excludedPaths"): string[] {
    if (draft[key].length === original[key].length) return live[key];
    const removed = new Set(original[key]);
    for (const path of draft[key]) removed.delete(path);
    return live[key].filter(path => !removed.has(path));
  }
  function applyChange<K extends "sort" | "group" | "draw">(key: K): CardBoxDefinition[K] {
    return JSON.stringify(original[key]) === JSON.stringify(draft[key]) ? live[key] : draft[key];
  }
  return {
    ...live,
    sort: applyChange("sort"),
    group: applyChange("group"),
    draw: applyChange("draw"),
    manualPaths: applyRemovals("manualPaths"),
    excludedPaths: applyRemovals("excludedPaths"),
  };
}

/** Add manual members, maintaining the `manual ∩ excluded = ∅` invariant. */
export function addManualPaths(box: CardBoxDefinition, paths: string[]): CardBoxDefinition {
  const additions = paths.filter((path) => path.trim().length > 0);
  if (additions.length === 0) {
    return box;
  }

  const manualSet = new Set(box.manualPaths);
  for (const path of additions) manualSet.add(path);
  const manualPaths = Array.from(manualSet);
  const excludedPaths = box.excludedPaths.filter((path) => !manualSet.has(path));
  return { ...box, manualPaths, excludedPaths };
}

/**
 * Remove a card entirely from a box.
 *
 * - Drops the path from `manualPaths`.
 * - If the path still matches a rule, records it in `excludedPaths` so the card
 *   leaves the box despite the rule hit.
 */
export function removeMemberFromBox(
  app: App,
  box: CardBoxDefinition,
  path: string,
): CardBoxDefinition {
  return removeMembersFromBox(app, box, [path]);
}

export function removeMembersFromBox(
  app: App, box: CardBoxDefinition, paths: readonly string[],
): CardBoxDefinition {
  const remove = new Set(paths);
  const manualPaths = box.manualPaths.filter(path => !remove.has(path));
  const excluded = new Set(box.excludedPaths);
  const stillMatches = compileBoxPathMatcher(app, boxQuery(box));
  for (const path of remove) {
    if (!excluded.has(path) && stillMatches(path)) excluded.add(path);
  }
  if (manualPaths.length === box.manualPaths.length && excluded.size === box.excludedPaths.length) return box;
  return { ...box, manualPaths, excludedPaths: [...excluded] };
}

export interface BoxVaultMutation {
  eventType: "create" | "modify" | "delete" | "rename";
  path: string;
  oldPath: string | null;
  isFolder: boolean;
}

/**
 * Keep a box consistent with a vault mutation.
 *
 * - File rename: rewrite exact matches in manual/excluded/pinned paths.
 * - Folder rename: prefix-migrate path lists and `rule.folder`.
 * - File delete: drop the path from all path lists.
 * - Folder delete: drop paths under the folder; rules are left dangling
 *   (they resolve to zero hits) rather than silently falling back to root.
 *
 * Returns the same box reference when nothing changes.
 */
function reconcileBoxPathsForVaultMutation(
  box: CardBoxDefinition,
  event: BoxVaultMutation,
): CardBoxDefinition {
  if (event.eventType === "rename" && event.oldPath) {
    return event.isFolder
      ? migrateBoxForFolderRename(box, event.oldPath, event.path)
      : migrateBoxForFileRename(box, event.oldPath, event.path);
  }

  if (event.eventType === "delete") {
    return event.isFolder
      ? cleanupBoxForFolderDelete(box, event.path)
      : cleanupBoxForFileDelete(box, event.path);
  }

  return box;
}

function migrateBoxForFileRename(
  box: CardBoxDefinition,
  oldPath: string,
  newPath: string,
): CardBoxDefinition {
  const manualPaths = rewritePathListAfterRename(box.manualPaths, oldPath, newPath, "exact");
  const excludedPaths = rewritePathListAfterRename(box.excludedPaths, oldPath, newPath, "exact");
  const pinnedPaths = rewritePathListAfterRename(box.pinnedPaths, oldPath, newPath, "exact");
  if (
    manualPaths === box.manualPaths &&
    excludedPaths === box.excludedPaths &&
    pinnedPaths === box.pinnedPaths
  ) {
    return box;
  }
  return { ...box, manualPaths, excludedPaths, pinnedPaths };
}

export function rewriteQueryFolders(tree: QueryGroup, oldPath: string, newPath: string): QueryGroup {
  const children = tree.children.map(child => {
    if (child.kind === "group") return rewriteQueryFolders(child, oldPath, newPath);
    if (child.kind !== "folder" || !child.path) return child;
    const path = rewritePathReference(child.path, oldPath, newPath);
    return path === child.path ? child : { ...child, path };
  });
  return children.some((child, index) => child !== tree.children[index]) ? { ...tree, children } : tree;
}

function migrateBoxForFolderRename(
  box: CardBoxDefinition,
  oldPath: string,
  newPath: string,
): CardBoxDefinition {
  const manualPaths = rewritePathListAfterRename(box.manualPaths, oldPath, newPath, "at-or-below");
  const excludedPaths = rewritePathListAfterRename(box.excludedPaths, oldPath, newPath, "at-or-below");
  const pinnedPaths = rewritePathListAfterRename(box.pinnedPaths, oldPath, newPath, "at-or-below");

  const query = box.query && rewriteQueryFolders(box.query, oldPath, newPath);
  let rulesChanged = false;
  const rules = box.rules.map((rule) => {
    if (rule.folder === "") {
      return rule;
    }
    const nextFolder = rewritePathReference(rule.folder, oldPath, newPath);
    if (nextFolder === rule.folder) {
      return rule;
    }
    rulesChanged = true;
    return { ...rule, folder: nextFolder };
  });

  if (
    manualPaths === box.manualPaths &&
    excludedPaths === box.excludedPaths &&
    pinnedPaths === box.pinnedPaths &&
    query === box.query && !rulesChanged
  ) {
    return box;
  }

  return {
    ...box,
    ...(query ? { query } : {}),
    rules: rulesChanged ? rules : box.rules,
    manualPaths,
    excludedPaths,
    pinnedPaths,
  };
}

function cleanupBoxForFileDelete(box: CardBoxDefinition, path: string): CardBoxDefinition {
  const manualPaths = prunePathList(box.manualPaths, path, "exact");
  const excludedPaths = prunePathList(box.excludedPaths, path, "exact");
  const pinnedPaths = prunePathList(box.pinnedPaths, path, "exact");
  if (
    manualPaths === box.manualPaths &&
    excludedPaths === box.excludedPaths &&
    pinnedPaths === box.pinnedPaths
  ) {
    return box;
  }
  return { ...box, manualPaths, excludedPaths, pinnedPaths };
}

function cleanupBoxForFolderDelete(box: CardBoxDefinition, folderPath: string): CardBoxDefinition {
  const manualPaths = prunePathList(box.manualPaths, folderPath, "at-or-below");
  const excludedPaths = prunePathList(box.excludedPaths, folderPath, "at-or-below");
  const pinnedPaths = prunePathList(box.pinnedPaths, folderPath, "at-or-below");
  if (
    manualPaths === box.manualPaths &&
    excludedPaths === box.excludedPaths &&
    pinnedPaths === box.pinnedPaths
  ) {
    return box;
  }
  return { ...box, manualPaths, excludedPaths, pinnedPaths };
}

/** Restore previously removed rule hits by clearing exclusions. */
export function restoreExcludedPaths(
  box: CardBoxDefinition,
  paths?: string[],
): CardBoxDefinition {
  if (paths === undefined) {
    return { ...box, excludedPaths: [] };
  }
  const removeSet = new Set(paths);
  return { ...box, excludedPaths: box.excludedPaths.filter((path) => !removeSet.has(path)) };
}

export function reconcileBoxForVaultMutation(box: CardBoxDefinition, event: BoxVaultMutation): CardBoxDefinition {
  const next = reconcileBoxPathsForVaultMutation(box, event);
  const drawProgress = mapBoxDrawProgress(box.drawProgress, path => {
    const source = event.oldPath ?? event.path;
    const matches = path === source || (event.isFolder && path.startsWith(`${source}/`));
    if (!matches) return path;
    if (event.eventType === "delete") return null;
    return event.eventType === "rename" ? event.path + path.slice(source.length) : path;
  });
  return drawProgress === box.drawProgress ? next : { ...next, drawProgress };
}
