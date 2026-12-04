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
import { deriveRuleId } from "./box-rule-identity";
import type { CardBoxDefinition, CardBoxSortSpec, Rule } from "./types";
import { matchesRule } from "./card-box-membership";
export const DEFAULT_BOX_SORT: CardBoxSortSpec = { field: "mtime", direction: "desc" };
export const DEFAULT_BOX_NAME = "New collection";
/** Projects membership fields only: renaming a rule is a label change, not a reload. */
export function getBoxMembershipSignature(box: CardBoxDefinition): string {
  return JSON.stringify({
    rules: box.rules.map((rule) => ({
      folder: rule.folder,
      includeSubfolders: rule.includeSubfolders,
      tags: rule.tags,
      properties: rule.properties,
    })),
    manual: box.manualPaths,
    excluded: box.excludedPaths,
  });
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
  const manualPaths = box.manualPaths.filter((manualPath) => manualPath !== path);
  const stillMatchesRule = box.rules.some((rule) => matchesRule(app, path, rule));

  let excludedPaths = box.excludedPaths;
  if (stillMatchesRule && !excludedPaths.includes(path)) {
    excludedPaths = [...excludedPaths, path];
  }

  return { ...box, manualPaths, excludedPaths };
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

function migrateBoxForFolderRename(
  box: CardBoxDefinition,
  oldPath: string,
  newPath: string,
): CardBoxDefinition {
  const manualPaths = rewritePathListAfterRename(box.manualPaths, oldPath, newPath, "at-or-below");
  const excludedPaths = rewritePathListAfterRename(box.excludedPaths, oldPath, newPath, "at-or-below");
  const pinnedPaths = rewritePathListAfterRename(box.pinnedPaths, oldPath, newPath, "at-or-below");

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
    !rulesChanged
  ) {
    return box;
  }

  return {
    ...box,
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
