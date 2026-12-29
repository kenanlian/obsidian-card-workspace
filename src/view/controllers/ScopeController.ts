import { shouldRecordScopeHistory } from "../scope-history";
import type { TFile } from "obsidian";

import { AsyncEpoch, type EpochToken } from "../async-epoch";
import { findCardBox, getBoxMembershipSignature } from "../card-boxes";
import { resolveCardFileKindFromPath } from "../file-kind";
import { createFileVisibilityPolicy } from "../../file-visibility";
import { FolderScopeFileCache } from "../folder-scope-file-cache";
import { collectLinksFiles, isPathRelevantToLinksScope, readLinkReferenceCount } from "../links-sources";
import { createFolderScope, scopeDisplayPath, scopesEqual,
  serializeScopeKey, validateScope, type CardScope } from "../scope";
import { resolveViewConfig } from "../view-config";
import { candidateFolders, getBrowseFilter, getBrowseIncludeSubfolders, getStreamViewConfig, isSameBrowseSource } from "../stream-browse-state";
import { collectSupportedFiles, isPathInFolderScope, rewritePathAfterRename } from "../scope-files";
import type {
  CardLoadKey,
  FolderSelectionRequest,
  NoteCardRecord,
  RefreshRequest,
  RefreshResult,
  SelectionResult,
  VaultMutationEvent,
  VaultMutationResult,
} from "../types";
import type { DisposableController, DisposeReport, ViewContext } from "../view-context";
import { runScopeLoad } from "../scope-load-runner";
import { applyIncrementalMutation, type BulkSelectionState } from "./incremental-mutation";
import {
  reconcileBoxMembershipForPath,
  reconcileLinksMembershipForPath,
  reconcileLinksScopeForVaultEvent,
  shouldDeferLinksIncrementalMutation,
  type MetadataMembershipOutcome,
  type PathMembershipReconcileDeps,
} from "./scope-membership";

export type { MetadataMembershipOutcome };

const VAULT_REFRESH_DEBOUNCE_MS = 250;

export interface ScopeControllerDeps {
  context: ViewContext;
  onScopeCommitted?: (scope: CardScope, recordHistory: boolean) => void;
  collectBoxFiles: (boxId: string) => TFile[];
  isPathInBox: (path: string, boxId: string) => boolean;
  deriveVisibleCardsFrom: (cards: readonly NoteCardRecord[]) => NoteCardRecord[];
  projectVisibleCards: () => void;
  getBulkSelection: () => BulkSelectionState;
  setBulkSelection: (state: BulkSelectionState) => void;
  clearBulkSelection: () => void;
  hasPendingHydration: (path: string) => boolean; deletePendingHydration: (path: string) => boolean;
  resetHydrationForLoad: () => void; prepareRecordsFromCache: (records: NoteCardRecord[], scope?: CardScope) => void;
  invalidateForVaultMutation: (event: VaultMutationEvent) => void;
  hydrateStartupCardPaths: (paths: string[], token: EpochToken) => Promise<void>;
  scheduleHydrationPath: (path: string) => void;
  resetSearchForLoad: () => void;
  refreshSearchProjection: () => void;
  scheduleNavCountRefresh: () => void;
  refreshFolderTreeState: () => void;
  scheduleFolderTreeRefresh: () => void;
  publishLoadStart: (scopeChanged: boolean) => void;
  publishPreparedCards: () => void;
  publishSettledScope: () => void;
  getBrowseQuery?: () => string;
  startupCardCount: number;
}

/** Owns runtime scope selection, the single-flight load queue, and vault refresh decisions. */
export class ScopeController implements DisposableController {
  private activeSelectionVersion = 0;
  getActiveSelectionVersion(): number { return this.activeSelectionVersion; }
  private loading = false;
  private loadKey: string | null = null;
  private lastLoadedIncludeSubfolders: boolean | null = null;
  private inFlight: Promise<boolean> | null = null;
  private inFlightKey: string | null = null;
  private inFlightLoadScope: CardLoadKey | null = null;
  private queuedRequest: FolderSelectionRequest | null = null;
  private refreshQueued = false;
  private vaultRefreshTimer: ReturnType<Window["setTimeout"]> | null = null;
  private readonly selectionEpoch = new AsyncEpoch();
  private scopeSettled = true;
  private disposed = false;
  private extentCount = 0;
  private metadataStatus: "pending" | "ready" = "ready";
  /** Invalidated on every vault event and discarded with this view. */
  private readonly folderCandidateCache = new FolderScopeFileCache();

  constructor(private readonly deps: ScopeControllerDeps) {}

  private get context(): ViewContext { return this.deps.context; }

  async waitForIdle(): Promise<void> {
    while (!this.disposed && (this.inFlight || this.queuedRequest)) {
      if (this.inFlight) await this.inFlight;
      await this.drainQueuedRequest();
    }
  }

  getLoadKey(): string | null { return this.loadKey; }

  isLoading(): boolean { return this.loading; }

  isScopeSettled(): boolean { return this.scopeSettled; }
  getExtentCount(): number { return this.extentCount; }
  getMetadataStatus(): "pending" | "ready" { return this.metadataStatus; }

  getLastLoadedIncludeSubfolders(): boolean | null { return this.lastLoadedIncludeSubfolders; }

  buildLoadKey(scope: CardScope): CardLoadKey {
    return { scope, sort: getStreamViewConfig(this.context, scope).sort };
  }

  serializeLoadKey(loadKey: CardLoadKey, filter?: FolderSelectionRequest["stagedFilter"]): string {
    const policyKey = createFileVisibilityPolicy(this.context.getApp(), this.context.getSettings().fileVisibility).key;
    const scope = loadKey.scope;
    const tree = filter ? filter.tree : isSameBrowseSource(this.context.store.getScope(), scope) ? getBrowseFilter(this.context).tree : undefined;
    const bounds = tree && scope.kind === "folder" ? JSON.stringify(candidateFolders(scope, tree)) : "";
    return `${policyKey}:${this.serializeSourceLoadKey(loadKey)}${bounds}`;
  }

  private serializeSourceLoadKey(loadKey: CardLoadKey): string {
    switch (loadKey.scope.kind) {
      case "box": {
        const box = findCardBox(this.context.getSettings().boxes ?? [], loadKey.scope.boxId);
        return serializeScopeKey(
          loadKey.scope,
          loadKey.sort,
          box ? getBoxMembershipSignature(box) : "",
        );
      }
      case "folder": case "links":
        return serializeScopeKey(loadKey.scope, loadKey.sort);
      default: {
        const exhaustive: never = loadKey.scope;
        throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  refreshLoadKeyForCurrentScope(): void {
    this.loadKey = this.serializeLoadKey(this.buildLoadKey(this.context.store.getScope()));
  }

  createProgrammaticSelectionRequest(
    scope: CardScope,
    forceRefresh: boolean,
    source: FolderSelectionRequest["source"] = "programmatic",
  ): FolderSelectionRequest {
    return {
      requestId: this.selectionEpoch.bump().value,
      scope,
      source,
      requestedAtMs: Date.now(),
      forceRefresh,
    };
  }

  async moveScopeToFolder(path: string): Promise<SelectionResult> {
    return this.handleScopeSelection(this.createProgrammaticSelectionRequest(
      createFolderScope(path, getBrowseIncludeSubfolders(this.context)),
      false,
    ));
  }

  async handleScopeSelection(request: FolderSelectionRequest): Promise<SelectionResult> {
    if (!validateScope(this.context.getApp(), request.scope, this.context.getSettings().boxes ?? [])) {
      if (this.context.browse) this.markMissingScope(request.scope);
      return {
        action: "rejected_invalid",
        scope: request.scope,
        generationChanged: false,
        preserveUiState: true,
      };
    }

    // Re-selecting the current navigation folder also leaves an advanced query
    // (for example a multi-folder union whose effective source is the root).
    if (request.source === "panel-picker" && request.scope.kind === "folder"
      && isSameBrowseSource(this.context.store.getScope(), request.scope) && getBrowseFilter(this.context).tree) {
      request = { ...request, stagedFilter: { tags: [], properties: [] } };
    }
    if (!this.context.browse && this.loadKey === null && request.source === "restore" && request.scope.kind === "folder") {
      const settings = this.context.getSettings();
      if (settings.lastFolderPath === request.scope.path && settings.filter.tree) {
        const bounds = candidateFolders(request.scope, settings.filter.tree);
        const includeSubfolders = bounds.length === 1 ? bounds[0].includeSubfolders : true;
        request = { ...request, scope: { ...request.scope, includeSubfolders }, stagedFilter: settings.filter };
      }
    }
    if (request.source !== "links-follow") this.activeSelectionVersion += 1;
    const forceRefresh = request.forceRefresh ?? false;
    const sourceChanged = request.source !== "links-follow" && !isSameBrowseSource(this.context.store.getScope(), request.scope);
    const nextLoadScope = this.context.browse && sourceChanged && !request.stagedFilter
      ? { scope: request.scope, sort: resolveViewConfig(request.scope, this.context.getSettings()).sort }
      : this.buildLoadKey(request.scope);
    const nextKey = this.serializeLoadKey(nextLoadScope, request.stagedFilter);
    const clearedBulkSelection = this.reconcileBulkSelectionBeforeLoad(nextLoadScope);

    if (this.inFlight) {
      if (clearedBulkSelection) {
        this.context.publishGroups("cards", "bulk");
      }
      if (!request.stagedFilter && !forceRefresh && this.inFlightKey === nextKey) {
        return {
          action: "reused_inflight",
          scope: request.scope,
          generationChanged: false,
          preserveUiState: true,
        };
      }
      this.queuedRequest = request;
      return {
        action: "queued_latest",
        scope: request.scope,
        generationChanged: false,
        preserveUiState: true,
      };
    }

    if (!request.stagedFilter && !forceRefresh && this.loadKey === nextKey) {
      return {
        action: "noop",
        scope: request.scope,
        generationChanged: false,
        preserveUiState: true,
      };
    }

    const hadCommittedScope = this.loadKey !== null;
    const scopeBeforeRequest = this.context.store.getScope();
    const committed = await this.runLoad(nextLoadScope, nextKey, forceRefresh, request.source === "links-follow" || !!request.stagedFilter, request.stagedFilter);
    if (committed && this.queuedRequest === null) {
      const recordHistory = shouldRecordScopeHistory(request.source, hadCommittedScope && !scopesEqual(scopeBeforeRequest, this.context.store.getScope()), committed, false);
      this.deps.onScopeCommitted?.(this.context.store.getScope(), recordHistory);
    }
    await this.drainQueuedRequest();
    if (committed && !scopesEqual(scopeBeforeRequest, this.context.store.getScope())) {
      await this.persistScopeProjection();
    }

    return {
      action: "started",
      scope: request.scope,
      generationChanged: true,
      preserveUiState: false,
    };
  }

  async refresh(request: RefreshRequest = { reason: "manual" }): Promise<RefreshResult> {
    if (request.reason === "vault-change") {
      this.refreshQueued = false;
    }
    const current = this.context.store.getScope();
    let scope: CardScope = current;
    switch (current.kind) {
      case "folder":
        scope = createFolderScope(current.path, getBrowseIncludeSubfolders(this.context));
        break;
      case "box": case "links":
        break;
      default: {
        const exhaustive: never = current;
        throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
      }
    }
    const result = await this.handleScopeSelection(
      this.createProgrammaticSelectionRequest(scope, request.forceRefresh ?? true, "restore"));
    if (result.action === "rejected_invalid") {
      return { action: "skipped_invalid_folder", inFlightKey: this.inFlightKey };
    }
    return {
      action: result.action === "started" ? "started" : "queued_latest",
      inFlightKey: this.inFlightKey,
    };
  }

  private reconcileBulkSelectionBeforeLoad(nextLoadScope: CardLoadKey): boolean {
    if (!this.shouldClearBulkSelectionForScopeChange(nextLoadScope)) {
      return false;
    }
    this.deps.clearBulkSelection();
    return true;
  }

  private shouldClearBulkSelectionForScopeChange(nextLoadScope: CardLoadKey): boolean {
    const current = this.inFlightLoadScope?.scope ?? this.context.store.getScope();
    return !scopesEqual(current, nextLoadScope.scope);
  }

  private async runLoad(loadScope: CardLoadKey, loadKey: string, forceRefresh: boolean, preserveBrowseConfig = false, stagedFilter?: FolderSelectionRequest["stagedFilter"]): Promise<boolean> {
    const task = this.loadScope(loadScope, loadKey, forceRefresh, preserveBrowseConfig, stagedFilter);
    this.inFlight = task;
    this.inFlightKey = loadKey;
    this.inFlightLoadScope = loadScope;
    try {
      return await task;
    } finally {
      if (this.inFlight === task) {
        this.inFlight = null;
        this.inFlightKey = null;
        this.inFlightLoadScope = null;
      }
    }
  }

  private loadScope(loadScope: CardLoadKey, loadKey: string, forceRefresh: boolean, preserveBrowseConfig = false, stagedFilter?: FolderSelectionRequest["stagedFilter"]): Promise<boolean> {
    return runScopeLoad({
      preserveBrowseConfig, stagedFilter,
      context: this.context, loadScope, loadKey, forceRefresh,
      startupCardCount: this.deps.startupCardCount,
      folderCandidateCache: this.folderCandidateCache,
      collectScopeFiles: (scope) => this.collectScopeFiles(scope),
      prepareRecordsFromCache: this.deps.prepareRecordsFromCache,
      projectVisibleCards: this.deps.projectVisibleCards,
      hydrateStartupCardPaths: this.deps.hydrateStartupCardPaths,
      refreshSearchProjection: this.deps.refreshSearchProjection,
      publishLoadStart: this.deps.publishLoadStart,
      publishPreparedCards: this.deps.publishPreparedCards,
      resetHydrationForLoad: this.deps.resetHydrationForLoad,
      resetSearchForLoad: this.deps.resetSearchForLoad,
      isDisposed: () => this.disposed,
      setLoading: (loading) => { this.loading = loading; },
      setExtentCount: (count) => { this.extentCount = count; },
      setMetadataStatus: (status) => { this.metadataStatus = status; },
      getLoadKey: () => this.loadKey,
      setLoadKey: (key) => { this.loadKey = key; },
      getLastLoadedIncludeSubfolders: () => this.lastLoadedIncludeSubfolders,
      setLastLoadedIncludeSubfolders: (value) => { this.lastLoadedIncludeSubfolders = value; },
      setScopeSettled: (settled) => { this.scopeSettled = settled; },
      consumeQueuedRefresh: () => this.consumeQueuedRefresh(),
    });
  }

  private consumeQueuedRefresh(): void {
    if (!this.refreshQueued) return;
    this.refreshQueued = false;
    if (this.vaultRefreshTimer !== null) {
      this.context.getViewWindow().clearTimeout(this.vaultRefreshTimer);
      this.vaultRefreshTimer = null;
    }
    if (this.queuedRequest === null) void this.context.requestUpdate("reload", "vault-change");
  }

  private async drainQueuedRequest(): Promise<void> {
    if (this.inFlight || this.queuedRequest === null) {
      return;
    }
    const request = this.queuedRequest;
    this.queuedRequest = null;
    await this.handleScopeSelection(request);
  }

  private async persistScopeProjection(): Promise<void> {
    if (this.context.browse) return;
    const scope = this.context.store.getScope();
    const settings = this.context.getSettings();
    switch (scope.kind) {
      case "folder":
        if (settings.lastFolderPath === scope.path && settings.activeBoxId === null) {
          return;
        }
        await this.context.saveSettings({ lastFolderPath: scope.path, activeBoxId: null });
        return;
      case "box":
        if (settings.activeBoxId !== scope.boxId) {
          await this.context.saveSettings({ activeBoxId: scope.boxId });
        }
        return;
      case "links":
        return;
      default: {
        const exhaustive: never = scope;
        throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  /** Keep a deleted desktop source addressable instead of switching another stream's folder. */
  private markMissingScope(scope: CardScope): void {
    this.context.epochs.load.bump();
    this.queuedRequest = null;
    this.refreshQueued = false;
    this.loadKey = null;
    this.scopeSettled = true;
    this.loading = false;
    this.extentCount = 0;
    this.metadataStatus = "ready";
    this.deps.resetHydrationForLoad();
    this.deps.resetSearchForLoad();
    this.context.store.setScope(scope);
    this.context.store.replaceBaseCards([]);
    this.context.store.replaceVisibleCards([]);
    this.context.store.replaceVisibleTaskCards([]);
    this.deps.clearBulkSelection();
    this.deps.projectVisibleCards();
    this.context.onMissingScope?.(scope);
    this.context.publishGroups("scope", "cards", "projection", "bulk", "search", "nav");
  }

  collectScopeFiles(scope: CardScope): TFile[] {
    const policy = createFileVisibilityPolicy(this.context.getApp(), this.context.getSettings().fileVisibility);
    switch (scope.kind) {
      case "folder":
        return collectSupportedFiles(this.context.getApp(), scope.path, scope.includeSubfolders, this.context.getSettings().fileVisibility);
      case "box":
        return this.deps.collectBoxFiles(scope.boxId);
      case "links":
        return collectLinksFiles(this.context.getApp(), scope).filter((file) => policy.accepts(file));
      default: {
        const exhaustive: never = scope;
        throw new Error(`Unhandled card scope: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  isPathInScope(path: string, includeSubfolders: boolean): boolean { return isPathInFolderScope(path, scopeDisplayPath(this.context.store.getScope()), includeSubfolders); }

  isPathInActiveScope(path: string): boolean {
    return createFileVisibilityPolicy(this.context.getApp(), this.context.getSettings().fileVisibility).accepts({ path })
      && this.isPathRelevantToScope(this.context.store.getScope(), path);
  }

  private isPathRelevantToScope(scope: CardScope, path: string): boolean {
    switch (scope.kind) {
      case "box":
        return this.deps.isPathInBox(path, scope.boxId);
      case "folder":
        return candidateFolders(scope, isSameBrowseSource(this.context.store.getScope(), scope) ? getBrowseFilter(this.context).tree : undefined)
          .some(folder => isPathInFolderScope(path, folder.path, folder.includeSubfolders));
      case "links":
        return isPathRelevantToLinksScope(scope, path);
      default: {
        const exhaustive: never = scope;
        throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  /**
   * Symmetric Box membership reconciliation for one metadata path.
   *
   * A loaded card that no longer matches is removed; an absent supported file
   * that now matches is inserted through `createCardRecord`, prepared from the
   * runtime preview cache / non-Markdown placeholder path, and reinserted under
   * the active Box sort. Manual membership and exclusions keep their
   * `isBoxMember` precedence through the injected `isPathInBox`. A missing or
   * unsupported live file is a safe no-op ("unchanged"). Repeat-safe: an
   * already-applied counterpart event reports "unchanged".
   */
  reconcileMetadataMembershipForPath(path: string): MetadataMembershipOutcome {
    const scope = this.context.store.getScope();
    const deps: PathMembershipReconcileDeps = {
      getBaseCards: () => this.context.store.getBaseCards(),
      replaceBaseCards: (cards) => this.context.store.replaceBaseCards(cards),
      prepareRecordsFromCache: this.deps.prepareRecordsFromCache,
      deletePendingHydration: this.deps.deletePendingHydration,
      getApp: () => this.context.getApp(),
      resolveSort: () => this.buildLoadKey(scope).sort,
      isFileVisible: (file) => createFileVisibilityPolicy(this.context.getApp(), this.context.getSettings().fileVisibility).accepts(file),
    };
    switch (scope.kind) {
      case "box":
        return reconcileBoxMembershipForPath(scope, path, {
          ...deps, isPathInBox: this.deps.isPathInBox,
        });
      case "folder":
        return "unchanged";
      case "links":
        return reconcileLinksMembershipForPath(
          scope, path, deps, this.scheduleVaultRefresh.bind(this),
        );
      default: {
        const exhaustive: never = scope;
        throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  private shouldRefreshForVaultEvent(event: VaultMutationEvent): boolean {
    if (!event.isFolder) {
      const oldKind = event.oldPath ? resolveCardFileKindFromPath(event.oldPath) : null;
      if (event.fileKind === null && oldKind === null) {
        return false;
      }
      // Box paths and metadata may already be gone when the view receives the delete.
      if (event.eventType === "delete" && this.context.store.getBaseCard(event.path)) {
        return true;
      }
    }
    const relevantTo = (scope: CardScope): boolean => this.isPathRelevantToScope(scope, event.path)
      || (event.oldPath !== null && this.isPathRelevantToScope(scope, event.oldPath));
    return relevantTo(this.context.store.getScope())
      || (this.inFlightLoadScope !== null && relevantTo(this.inFlightLoadScope.scope));
  }

  applyScopeRename(event: VaultMutationEvent): string | null {
    if (event.eventType !== "rename" || !event.isFolder || !event.oldPath) {
      return null;
    }
    const scope = this.context.store.getScope();
    switch (scope.kind) {
      case "folder": {
        const renamedPath = rewritePathAfterRename(scope.path, event.oldPath, event.path);
        if (renamedPath === scope.path) {
          return null;
        }
        this.context.store.setScope(createFolderScope(renamedPath, scope.includeSubfolders));
        this.refreshLoadKeyForCurrentScope();
        return renamedPath;
      }
      case "box": case "links":
        return null;
      default: {
        const exhaustive: never = scope;
        throw new Error(`Unhandled card source: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  handleVaultMutation(event: VaultMutationEvent): VaultMutationResult {
    this.folderCandidateCache.clear();
    this.deps.invalidateForVaultMutation(event);
    this.context.epochs.vaultContent.bump();
    this.deps.scheduleNavCountRefresh();
    if (event.isFolder) {
      this.deps.refreshFolderTreeState();
    } else if (event.eventType !== "modify") {
      this.deps.scheduleFolderTreeRefresh();
    }
    const linksHandled = reconcileLinksScopeForVaultEvent(
      this.context.store.getScope(), event, {
        setScope: (scope) => this.context.store.setScope(scope),
        refreshLoadKey: () => this.refreshLoadKeyForCurrentScope(),
        requestScopeReload: () => this.scheduleVaultRefresh(),
        fallbackToFolder: (path) => {
          // Desktop validation below retains the deleted links source identity.
          if (!this.context.browse) void this.moveScopeToFolder(path);
        },
        lastFolderPath: this.context.getSettings().lastFolderPath,
      });
    const selectedFolderPathAfterRename = this.applyScopeRename(event);
    if (this.context.browse && !validateScope(this.context.getApp(), this.context.store.getScope(), this.context.getSettings().boxes ?? [])) {
      this.markMissingScope(this.context.store.getScope());
      return { shouldRefresh: false, queueAction: "ignored", selectedFolderPathAfterRename, incrementalResult: null };
    }
    if (linksHandled || !this.shouldRefreshForVaultEvent(event)) {
      return {
        shouldRefresh: false,
        queueAction: "ignored",
        selectedFolderPathAfterRename,
        incrementalResult: null,
      };
    }

    // Links scopes: C11 relevance is not membership — create/rename-into defer to the debounced reload.
    const deferToLinksReload = shouldDeferLinksIncrementalMutation(this.context.store.getScope(),
      event, event.oldPath !== null && this.context.store.getBaseCard(event.oldPath) !== undefined);
    if (!deferToLinksReload && !this.inFlight && !this.loading && this.scopeSettled) {
      const outcome = applyIncrementalMutation(event, this.context.store.getBaseCards(), {
        app: this.context.getApp(),
        fileVisibility: this.context.getSettings().fileVisibility,
        sort: this.buildLoadKey(this.context.store.getScope()).sort,
        prepareOrderMetadata: (card) => {
          const scope = this.context.store.getScope();
          if (scope.kind === "links") card.referenceCount = readLinkReferenceCount(this.context.getApp(), scope, card.path);
        },
        pendingHydration: {
          has: this.deps.hasPendingHydration,
          delete: this.deps.deletePendingHydration,
        },
        getBulkSelection: this.deps.getBulkSelection,
        setBulkSelection: this.deps.setBulkSelection,
        prepareRecordsFromCache: this.deps.prepareRecordsFromCache,
        isPathInActiveScope: (path) => this.isPathInActiveScope(path),
      });
      if (outcome.result.handled) {
        if (outcome.nextCards !== null) {
          this.context.store.replaceBaseCards(outcome.nextCards);
        }
        this.deps.projectVisibleCards();
        this.extentCount = this.context.store.getVisibleCards().length;
        this.scheduleVisibleHydrationCandidates(outcome.hydrationPaths);
        this.context.publishGroups("cards", "projection", "bulk", "scope");
        return {
          shouldRefresh: false,
          queueAction: "ignored",
          selectedFolderPathAfterRename,
          incrementalResult: outcome.result,
        };
      }
    }

    this.refreshQueued = true;
    return {
      shouldRefresh: true,
      queueAction: this.inFlight ? "deferred_while_inflight" : "enqueued",
      selectedFolderPathAfterRename,
      incrementalResult: null,
    };
  }

  /**
   * Schedules only hydration candidates still visible and unhydrated after
   * reprojection; hidden cards wait for ordinary viewport demand. Public so
   * the metadata coordinator can apply the same projection-first rule to a
   * Box entry that became visible only after the refreshed projection.
   */
  scheduleVisibleHydrationCandidates(paths: readonly string[]): void {
    const visiblePaths = new Set(this.context.store.getVisibleCards().map((card) => card.path));
    for (const path of paths) {
      const card = visiblePaths.has(path) ? this.context.store.getBaseCard(path) : undefined;
      if (card && !card.hydrated) {
        this.deps.scheduleHydrationPath(path);
      }
    }
  }

  scheduleVaultRefresh(): void {
    const viewWindow = this.context.getViewWindow();
    if (this.vaultRefreshTimer !== null) {
      viewWindow.clearTimeout(this.vaultRefreshTimer);
    }
    this.vaultRefreshTimer = viewWindow.setTimeout(() => {
      this.vaultRefreshTimer = null;
      if (!this.scopeSettled) {
        this.refreshQueued = true;
        return;
      }
      void this.context.requestUpdate("reload", "vault-change");
    }, VAULT_REFRESH_DEBOUNCE_MS);
  }

  invalidateCandidateCache(): void {
    this.folderCandidateCache.clear();
  }

  dispose(): DisposeReport {
    const clearedQueuedRequest = this.queuedRequest !== null || this.refreshQueued;
    const cancelledDebounce = this.vaultRefreshTimer !== null;
    if (this.vaultRefreshTimer !== null) {
      this.context.getViewWindow().clearTimeout(this.vaultRefreshTimer);
    }
    this.vaultRefreshTimer = null;
    this.queuedRequest = null;
    this.refreshQueued = false;
    this.folderCandidateCache.clear();
    this.inFlight = null;
    this.inFlightKey = null;
    this.inFlightLoadScope = null;
    this.loading = false;
    this.disposed = true;
    this.selectionEpoch.bump();
    this.context.epochs.load.bump();
    this.scopeSettled = true;
    return { clearedQueuedRequest, cancelledDebounce };
  }
}
