import { TFile } from "obsidian";
import { mapBoxDrawProgress } from "./box-draw";
import type { App } from "obsidian";
import { compileQuery, fromRules, queryEffective, queryFolders, queryNeedsMetadata } from "../query";
import type { QueryGroup, QueryNode } from "../query-types";
import type { CardBoxDefinition, Rule } from "./types";

/**
 * Whether a file path is inside a folder scope.
 *
 * Mirrors `FolderCardView.isPathInScope`:
 * - `folder === ""` means the vault root.
 * - `includeSubfolders` controls whether nested folders are in scope.
 */
export function inFolderScope(
  path: string,
  folder: string,
  includeSubfolders: boolean,
): boolean {
  if (folder === "") {
    return includeSubfolders || !path.includes("/");
  }

  if (path === folder) {
    return true;
  }

  const prefix = `${folder}/`;
  if (!path.startsWith(prefix)) {
    return false;
  }

  if (includeSubfolders) {
    return true;
  }

  const relative = path.slice(prefix.length);
  return !relative.includes("/");
}

export function boxQuery(box: CardBoxDefinition): QueryGroup {
  return box.query ?? fromRules(box.rules);
}


/** For draw history only, retain a possible member when its metadata cache
 * is unavailable. A folder mismatch can still disprove membership even
 * under NOT or when several folder bounds occur inside one AND. */
function possibleWithoutMetadata(node: QueryNode, path: string, expected = true): boolean {
  if (node.kind === "folder") {
    const inside = inFolderScope(path, node.path, node.includeSubfolders);
    return (inside === (node.operator === "in")) === expected;
  }
  if (node.kind !== "group") return true;
  const children = node.children.filter(child => child.kind !== "group" || queryEffective(child));
  // NOT means none of the children may match.
  const target = node.operator === "not" ? !expected : expected;
  const test = (child: QueryNode) => possibleWithoutMetadata(child, path, target);
  return (node.operator === "and") === target ? children.every(test) : children.some(test);
}

/** Unlike a browse filter, a box with no conditions has no automatic members. */
export function compileBoxQuery(app: App, tree: QueryGroup) {
  if (!queryEffective(tree)) return { folders: [], matches: () => false };
  const folders = queryFolders(tree) ?? [{ path: "", includeSubfolders: true }];
  const needsMetadata = queryNeedsMetadata(tree);
  const evaluate = compileQuery(tree);
  return {
    folders,
    matches(file: TFile, preserveUnknown = false): boolean {
      const cache = needsMetadata ? app.metadataCache.getFileCache(file) : null;
      if (preserveUnknown && needsMetadata && !cache) {
        return possibleWithoutMetadata(tree, file.path);
      }
      return evaluate(file, cache);
    },
  };
}

export function compileBoxPathMatcher(app: App, tree: QueryGroup): (path: string) => boolean {
  const query = compileBoxQuery(app, tree);
  if (!query.folders.length) return () => false;
  return path => {
    const file = app.vault.getAbstractFileByPath(path) as TFile | null;
    return !!file && query.matches(file);
  };
}

export function matchesRule(app: App, path: string, rule: Rule): boolean {
  return compileBoxPathMatcher(app, fromRules([rule]))(path);
}

export function isBoxMember(app: App, path: string, box: CardBoxDefinition): boolean {
  return box.manualPaths.includes(path)
    || (!box.excludedPaths.includes(path) && compileBoxPathMatcher(app, boxQuery(box))(path));
}

/** Prune only authoritative departures; hidden files retain their history. */
export function reconcileBoxDrawMembership(app: App, box: CardBoxDefinition, changedPath?: string): CardBoxDefinition {
  if (!box.drawProgress) return box;
  let query: ReturnType<typeof compileBoxQuery> | undefined;
  const drawProgress = mapBoxDrawProgress(box.drawProgress, path => {
    if (changedPath !== undefined && path !== changedPath) return path;
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return null;
    if (box.manualPaths.includes(path)) return path;
    if (box.excludedPaths.includes(path)) return null;
    query ??= compileBoxQuery(app, boxQuery(box));
    return query.matches(file, true) ? path : null;
  });
  return drawProgress === box.drawProgress ? box : { ...box, drawProgress };
}
