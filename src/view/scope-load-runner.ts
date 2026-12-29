import type { TFile } from "obsidian";
import { createFileVisibilityPolicy, type FileVisibilityPolicy } from "../file-visibility";

import { normalizeGroupSpec } from "../card-grouping-settings";
import type { PluginSettings } from "../settings";
import type { EpochToken } from "./async-epoch";
import { readLinkReferenceCount } from "./links-sources";
import { createCardRecord } from "./card-record";
import { resolveCardFileKind } from "./file-kind";
import type { FolderScopeFileCache } from "./folder-scope-file-cache";
import { orderScopeFiles } from "./scope-load-order";
import type { CardScope } from "./scope";
import { scopesEqual } from "./scope";
import { iterateSupportedFiles } from "./scope-files";
import type { CardLoadKey, NoteCardRecord } from "./types";
import { candidateFolders, getBrowseFilter, getStreamViewConfig, isSameBrowseSource, setBrowseFilter } from "./stream-browse-state";
import type { ViewContext } from "./view-context";

export interface ScopeLoadRuntime {
  preserveBrowseConfig?: boolean;
  stagedFilter?: PluginSettings["filter"];
  context: ViewContext;
  loadScope: CardLoadKey;
  loadKey: string;
  forceRefresh: boolean;
  startupCardCount: number;
  folderCandidateCache: FolderScopeFileCache;
  collectScopeFiles: (scope: CardScope) => TFile[];
  prepareRecordsFromCache: (records: NoteCardRecord[], scope?: CardScope) => void;
  projectVisibleCards: () => void;
  hydrateStartupCardPaths: (paths: string[], token: EpochToken) => Promise<void>;
  refreshSearchProjection: () => void;
  publishLoadStart: (scopeChanged: boolean) => void;
  publishPreparedCards: () => void;
  resetHydrationForLoad: () => void;
  resetSearchForLoad: () => void;
  isDisposed: () => boolean;
  setLoading: (loading: boolean) => void;
  setExtentCount: (count: number) => void;
  setMetadataStatus: (status: "pending" | "ready") => void;
  getLoadKey: () => string | null;
  setLoadKey: (key: string | null) => void;
  getLastLoadedIncludeSubfolders: () => boolean | null;
  setLastLoadedIncludeSubfolders: (value: boolean | null) => void;
  setScopeSettled: (settled: boolean) => void;
  consumeQueuedRefresh: () => void;
}

/** Folder scopes remember include-subfolders; box and links scopes do not. */
function resolveLoadedIncludeSubfolders(scope: CardScope): boolean | null {
  switch (scope.kind) {
    case "folder":
      return scope.includeSubfolders;
    case "box": case "links":
      return null;
    default: {
      const exhaustive: never = scope;
      throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
    }
  }
}

function yieldMacrotask(context: ViewContext): Promise<void> {
  return new Promise((resolve) => {
    context.getViewWindow().setTimeout(() => resolve(), 0);
  });
}

function isCurrent(runtime: ScopeLoadRuntime, token: EpochToken): boolean {
  return !runtime.isDisposed() && runtime.context.epochs.load.isCurrent(token);
}

function materializeFiles(
  runtime: ScopeLoadRuntime,
  files: readonly TFile[],
  deriveTasks: boolean,
  policy: FileVisibilityPolicy,
): NoteCardRecord[] {
  const app = runtime.context.getApp();
  const records: NoteCardRecord[] = [];
  for (const file of files) {
    const fileKind = resolveCardFileKind(file);
    if (fileKind !== null && policy.accepts(file)) {
      const record = createCardRecord(app, file, fileKind, deriveTasks);
      if (runtime.loadScope.scope.kind === "links") record.referenceCount = readLinkReferenceCount(app, runtime.loadScope.scope, record.path);
      records.push(record);
    }
  }
  return records;
}

function* folderCandidates(runtime: ScopeLoadRuntime, scope: Extract<CardScope, {kind:"folder"}>, policy: FileVisibilityPolicy) {
  const context = runtime.context;
  const tree = runtime.stagedFilter ? runtime.stagedFilter.tree
    : isSameBrowseSource(context.store.getScope(), scope) ? getBrowseFilter(context).tree : undefined;
  const folders = candidateFolders(scope, tree);
  const seen = folders.length > 1 ? new Set<string>() : null;
  for (const folder of folders) {
    for (const file of iterateSupportedFiles(context.getApp(), folder.path, folder.includeSubfolders, policy)) {
      if (seen?.has(file.path)) continue;
      seen?.add(file.path);
      yield file;
    }
  }
}

function enumerateScopeFiles(
  runtime: ScopeLoadRuntime,
  token: EpochToken,
  policy: FileVisibilityPolicy,
): TFile[] | null {
  const scope = runtime.loadScope.scope;
  const source = scope.kind === "folder"
    ? folderCandidates(runtime, scope, policy)
    : runtime.collectScopeFiles(scope);
  const accepted: TFile[] = [];
  const iterator = source[Symbol.iterator]();
  while (isCurrent(runtime, token)) {
    const next = iterator.next();
    if (next.done) return accepted;
    accepted.push(next.value);
  }
  iterator.return?.(undefined);
  return null;
}

function startupPaths(runtime: ScopeLoadRuntime): string[] {
  return runtime.context.store.getVisibleCards()
    .slice(0, runtime.startupCardCount)
    .map((card) => card.path);
}

function rememberLoad(runtime: ScopeLoadRuntime): void {
  runtime.setLoadKey(runtime.loadKey);
  runtime.setLastLoadedIncludeSubfolders(resolveLoadedIncludeSubfolders(runtime.loadScope.scope));
}

function shouldClearBrowseFilters(previous: CardScope, next: CardScope): boolean {
  switch (next.kind) {
    case "folder":
      return previous.kind !== "folder" || previous.path !== next.path;
    case "box":
      return previous.kind !== "box" || previous.boxId !== next.boxId;
    case "links":
      return false;
  }
}

function saveBrowseFilters(context: ViewContext, filter: PluginSettings["filter"]): void {
  // Memory changes synchronously, and the load publishes the complete snapshot.
  // Legacy contexts also persist the shared browse preference.
  void setBrowseFilter(context, filter, { skipViewUpdate: true }).catch((error: unknown) => {
    console.warn("Failed to persist browse filters after a scope change.", error);
  });
}

function releasePrepared(runtime: ScopeLoadRuntime, token: EpochToken, onPublished: () => void): boolean {
  runtime.setExtentCount(runtime.context.store.getVisibleCards().length);
  runtime.setMetadataStatus("ready");
  runtime.setScopeSettled(true);
  runtime.setLoading(false);
  runtime.publishPreparedCards();
  onPublished();
  if (!isCurrent(runtime, token)) return false;
  void runtime.hydrateStartupCardPaths(startupPaths(runtime), token);
  if (!isCurrent(runtime, token)) return false;
  runtime.refreshSearchProjection();
  runtime.consumeQueuedRefresh();
  return true;
}

/**
 * Builds a complete lightweight snapshot, projects it, and publishes it once.
 * Preview hydration starts only after the complete card list is committed.
 */
export async function runScopeLoad(runtime: ScopeLoadRuntime): Promise<boolean> {
  const { context, loadScope } = runtime;
  const policy = createFileVisibilityPolicy(context.getApp(), context.getSettings().fileVisibility);
  const previousScope = context.store.getScope();
  const previousBrowse = context.browse?.get();
  const scopeChanged = !scopesEqual(previousScope, loadScope.scope);
  const previousBaseCards = context.store.getBaseCards();
  const previousVisibleCards = context.store.getVisibleCards();
  const previousVisibleTaskCards = context.store.getVisibleTaskCards();
  const previousLoadKey = runtime.getLoadKey();
  const previousIncludeSubfolders = runtime.getLastLoadedIncludeSubfolders();
  if (runtime.forceRefresh && loadScope.scope.kind === "folder") {
    runtime.folderCandidateCache.delete(runtime.loadKey);
  }
  runtime.setLoading(true);
  const loadToken = context.epochs.load.bump();
  let published = false;
  let clearedFilter: PluginSettings["filter"] | null = null;
  try {
    runtime.setScopeSettled(false);
    runtime.setMetadataStatus("pending");
    runtime.resetHydrationForLoad();
    runtime.resetSearchForLoad();
    // Keep the last committed scope and cards available to the panel until
    // the replacement is complete. The load key carries the requested scope.
    runtime.publishLoadStart(scopeChanged);

    const warmVaultGeneration = context.epochs.vaultContent.value;
    let cachedFiles = !runtime.forceRefresh && loadScope.scope.kind === "folder"
      ? runtime.folderCandidateCache.get(runtime.loadKey)
      : null;
    if (cachedFiles !== null) {
      // Let ScopeController register the in-flight promise before preparation
      // callbacks can reenter selection, without paying for a timer turn.
      await Promise.resolve();
      if (!isCurrent(runtime, loadToken)) return false;
      if (context.epochs.vaultContent.value !== warmVaultGeneration) cachedFiles = null;
    }
    if (cachedFiles === null) {
      await yieldMacrotask(context);
      if (!isCurrent(runtime, loadToken)) return false;
    }

    const candidateVaultGeneration = context.epochs.vaultContent.value;
    const files = cachedFiles ?? enumerateScopeFiles(runtime, loadToken, policy);
    if (files === null || !isCurrent(runtime, loadToken)) return false;
    const linksScope = loadScope.scope.kind === "links" ? loadScope.scope : null;
    const referenceCounts = linksScope
      ? new Map(files.map((file) => [file.path, readLinkReferenceCount(context.getApp(), linksScope, file.path)])) : undefined;
    const orderedFiles = cachedFiles ?? orderScopeFiles(files, loadScope.sort, [], referenceCounts);
    if (!isCurrent(runtime, loadToken)) return false;

    // Retain the previous committed browse config throughout collection; reset
    // source defaults only when the complete replacement can be prepared.
    if (!runtime.preserveBrowseConfig && !isSameBrowseSource(previousScope, loadScope.scope)) context.browse?.reset(loadScope.scope);
    const viewConfig = getStreamViewConfig(context, loadScope.scope);
    const dimension = normalizeGroupSpec(viewConfig.group).dimension;
    const records = materializeFiles(runtime, orderedFiles, dimension === "task", policy);
    if (!isCurrent(runtime, loadToken)) return false;
    runtime.prepareRecordsFromCache(records, loadScope.scope);
    if (!isCurrent(runtime, loadToken)) return false;
    context.store.setScope(loadScope.scope);
    context.store.replaceBaseCards(records);
    if (!isCurrent(runtime, loadToken)) return false;

    // Projection cache keys include the committed load key. Make this complete
    // base snapshot visible under its own identity, then roll back the identity
    // if projection is interrupted before the prepared publish.
    rememberLoad(runtime);
    try {
      const filter = getBrowseFilter(context);
      if (runtime.stagedFilter) {
        clearedFilter = filter;
        saveBrowseFilters(context, { tree: undefined, ...runtime.stagedFilter });
      } else if (shouldClearBrowseFilters(previousScope, loadScope.scope)
        && (filter.tree || filter.tags.length > 0 || filter.properties.length > 0)) {
        clearedFilter = filter;
        saveBrowseFilters(context, { tags: [], properties: [], ...(filter.tree && { tree: undefined }) });
      }
      runtime.projectVisibleCards();
    } catch (error) {
      runtime.setLoadKey(previousLoadKey);
      runtime.setLastLoadedIncludeSubfolders(previousIncludeSubfolders);
      throw error;
    }
    if (!isCurrent(runtime, loadToken)) {
      runtime.setLoadKey(previousLoadKey);
      runtime.setLastLoadedIncludeSubfolders(previousIncludeSubfolders);
      return false;
    }
    const committed = releasePrepared(runtime, loadToken, () => { published = true; });
    if (committed && isCurrent(runtime, loadToken) && loadScope.scope.kind === "folder"
      && context.epochs.vaultContent.value === candidateVaultGeneration) {
      runtime.folderCandidateCache.set(runtime.loadKey, orderedFiles);
    }
    return committed;
  } finally {
    if (!published && isCurrent(runtime, loadToken)) {
      if (previousBrowse && context.browse) context.browse.update(previousBrowse);
      if (clearedFilter !== null) saveBrowseFilters(context, { tree: undefined, ...clearedFilter });
      runtime.setLoadKey(previousLoadKey);
      runtime.setLastLoadedIncludeSubfolders(previousIncludeSubfolders);
      context.store.setScope(previousScope);
      context.store.replaceBaseCards([...previousBaseCards]);
      context.store.replaceVisibleCards([...previousVisibleCards]);
      context.store.replaceVisibleTaskCards([...previousVisibleTaskCards]);
      runtime.setExtentCount(context.store.getVisibleCards().length);
      runtime.setMetadataStatus("ready");
      runtime.setScopeSettled(true);
      runtime.setLoading(false);
      runtime.publishLoadStart(false);
      runtime.refreshSearchProjection();
      runtime.consumeQueuedRefresh();
    }
  }
}
