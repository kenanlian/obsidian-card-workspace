import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_GROUP_SPEC } from "../../card-grouping-settings";
import type { SearchIndexHealthSnapshot, SearchQueryResult, SearchService, SearchServiceSnapshot } from "../../search";
import { DEFAULT_SETTINGS, normalizeSettings, mergeSettings } from "../../settings";
import { ProjectionController } from "./ProjectionController";
import { createFolderScope } from "../scope";
import type { NoteCardRecord } from "../types";
import type { ViewContext } from "../view-context";
import { createViewEpochs } from "../view-epochs";
import { createViewStateStore } from "../view-state-store";
import { SearchController } from "./SearchController";

function createHealth(
  patch: Partial<SearchIndexHealthSnapshot> = {},
): SearchIndexHealthSnapshot {
  return {
    outcome: "restored",
    readiness: "ready",
    healthy: true,
    rebuilding: false,
    rebuildRequired: false,
    persistence: "healthy",
    documentCount: 1,
    lastIndexedAt: 1,
    rebuildReason: null,
    lastError: null,
    lastSuccessfulRestore: null,
    lastSuccessfulBuild: null,
    detail: null,
    ...patch,
  };
}

function createSnapshot(
  patch: Partial<SearchServiceSnapshot> = {},
): SearchServiceSnapshot {
  return {
    initialized: true,
    disposed: false,
    mode: "indexed",
    status: "ready",
    lastError: null,
    contentRevision: 0,
    indexGeneration: 0,
    health: createHealth(),
    ...patch,
  };
}

function createContext(): ViewContext {
  return {
    getApp: vi.fn(() => ({ metadataCache: { getFileCache: vi.fn(() => null) } })),
    store: createViewStateStore(createFolderScope("notes", true)),
    epochs: createViewEpochs(),
    getSettings: vi.fn(() => normalizeSettings(DEFAULT_SETTINGS)),
    saveSettings: vi.fn(async () => undefined),
    getUiStrings: vi.fn(),
    publishGroups: vi.fn(),
    requestUpdate: vi.fn(),
    notify: vi.fn(),
    getViewWindow: () => globalThis,
  } as unknown as ViewContext;
}

function asService(query: SearchService["query"]): SearchService {
  return { query } as SearchService;
}

describe("SearchController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("drops a pending full-text query when switching to titles and sorts the committed results without querying", async () => {
    vi.useFakeTimers();
    const context = createContext();
    const titleResult: SearchQueryResult = {
      mode: "indexed", status: "ready", execution: "indexed-ready",
      orderedPaths: ["notes/title.md"], matchCountsByPath: { "notes/title.md": 1 },
    };
    let resolveFullText!: (result: SearchQueryResult) => void;
    const pendingFullText = new Promise<SearchQueryResult>(resolve => { resolveFullText = resolve; });
    const query = vi.fn<SearchService["query"]>()
      .mockReturnValueOnce(pendingFullText)
      .mockResolvedValueOnce(titleResult);
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });
    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "needle" });
    vi.advanceTimersByTime(120);

    controller.onFieldScopeChange("title");
    expect(query).toHaveBeenLastCalledWith({ query: "needle", candidatePaths: [], fieldScope: "title" });
    await Promise.resolve();
    resolveFullText({ ...titleResult, orderedPaths: ["notes/body.md"] });
    await Promise.resolve();

    controller.onSortChange("matches-asc");
    expect(query).toHaveBeenCalledTimes(2);
    expect(publishSearchProjection).toHaveBeenCalledTimes(2);
    expect(controller.buildPipelineSearchInput()).toMatchObject({
      orderedPaths: ["notes/title.md"], sort: "matches-asc", matchCountsByPath: { "notes/title.md": 1 },
    });
  });

  it("waits exactly 120ms before querying", async () => {
    vi.useFakeTimers();
    const context = createContext();
    const query = vi.fn(async () => ({
      mode: "indexed" as const,
      status: "ready" as const,
      execution: "indexed-ready" as const,
      orderedPaths: ["notes/alpha.md"],
    }));
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });

    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "alpha" });
    expect(publishSearchProjection).not.toHaveBeenCalled();
    expect(context.publishGroups).toHaveBeenCalledWith("cards", "search");
    expect(controller.getCommittedQuery()).toBe("");
    const hydrationRevision = context.store.getHydrationRevision();
    expect(controller.buildPipelineSearchInput()).toEqual({
      query: "",
      execution: "indexed-unavailable",
    });
    vi.advanceTimersByTime(119);
    await Promise.resolve();
    expect(query).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(query).toHaveBeenCalledTimes(1);
    expect(controller.buildPipelineSearchInput()).toEqual({
      query: "alpha",
      execution: "indexed-ready",
      orderedPaths: ["notes/alpha.md"],
    });
    expect(controller.getCommittedQuery()).toBe("alpha");
    expect(context.store.getHydrationRevision()).toBe(hydrationRevision + 1);
    expect(publishSearchProjection).toHaveBeenCalledTimes(1);
  });

  it("keeps the last committed cards visible while a ready-index query is debounced", async () => {
    vi.useFakeTimers();
    const context = createContext();
    const alpha = { path: "notes/alpha.md", title: "Alpha", previewHtml: "<p>Alpha</p>", previewMode: "text", hydrated: true } as NoteCardRecord;
    const beta = { path: "notes/beta.md", title: "Beta" } as NoteCardRecord;
    context.store.replaceBaseCards([alpha, beta]);
    context.store.replaceVisibleCards([alpha, beta]);

    const query = vi.fn(async (request: { query: string }) => ({
      mode: "indexed" as const,
      status: "ready" as const,
      execution: "indexed-ready" as const,
      orderedPaths: request.query === "alpha" ? [alpha.path] : [beta.path],
    }));
    let controller!: SearchController;
    const projection = new ProjectionController({
      context,
      getSearchInput: () => controller.buildPipelineSearchInput(),
      getEffectivePinnedPaths: () => [],
      getLoadKey: () => "notes",
      getGroupConfig: () => DEFAULT_GROUP_SPEC,
      getCollapsedGroupKeys: () => new Set(),
    });
    const publishSearchProjection = vi.fn(() => projection.reprojectCards());
    controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });
    controller.initializeSnapshotState();

    controller.onQueryChange({ query: "alpha" });
    await controller.refreshProjection();
    controller.clearDebounce();
    expect(context.store.getVisibleCards().map((card) => card.path)).toEqual([alpha.path]);
    expect(controller.getCommittedQuery()).toBe("alpha");

    const preview = { query: "alpha", revision: controller.getContentRevision(), mtime: 2,
      previewLines: 5, snippetLimit: 2, status: "hits" as const, snippets: [] };
    context.store.patchCardPreviews([{ path: alpha.path, patch: { searchPreview: preview, hydrated: true } }]);
    const revision = context.store.getHydrationRevision();

    publishSearchProjection.mockClear();
    controller.onQueryChange({ query: "beta" });

    expect(controller.getQuery()).toBe("beta");
    expect(controller.getCommittedQuery()).toBe("alpha");
    expect(context.store.getVisibleCards().map((card) => card.path)).toEqual([alpha.path]);
    expect(context.store.getBaseCard(alpha.path)?.searchPreview).toBe(preview);
    expect(context.store.getHydrationRevision()).toBe(revision);
    expect(controller.isCommittedQueryCurrent()).toBe(false);
    expect(publishSearchProjection).not.toHaveBeenCalled();

    vi.advanceTimersByTime(120);
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.getCommittedQuery()).toBe("beta");
    expect(context.store.getVisibleCards().map((card) => card.path)).toEqual([beta.path]);
    expect(context.store.getBaseCard(alpha.path)?.searchPreview).toBeUndefined();
    expect(publishSearchProjection).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("projects zero cards for a non-empty query while the index is non-ready", () => {
    const context = createContext();
    context.store.replaceBaseCards([{
      path: "notes/alpha.md",
      title: "Alpha",
      file: { path: "notes/alpha.md" },
    } as NoteCardRecord]);
    let controller!: SearchController;
    const projection = new ProjectionController({
      context,
      getSearchInput: () => controller.buildPipelineSearchInput(),
      getEffectivePinnedPaths: () => [],
      getLoadKey: () => "notes",
      getGroupConfig: () => DEFAULT_GROUP_SPEC,
      getCollapsedGroupKeys: () => new Set(),
    });
    controller = new SearchController({
      context,
      getSearchService: () => null,
      getSearchSnapshot: () => createSnapshot({
        status: "building",
        health: createHealth({
          outcome: "rebuild-required",
          readiness: "rebuild-required",
          healthy: false,
          rebuilding: true,
          rebuildRequired: true,
          rebuildReason: "version-drift",
        }),
      }),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection: () => projection.reprojectCards(),
    });

    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "alpha" });

    expect(controller.getStatus()).toBe("rebuild-required");
    expect(controller.buildPipelineSearchInput()).toEqual({
      query: "alpha",
      execution: "indexed-rebuild-required",
    });
    expect(context.store.getVisibleCards()).toEqual([]);
    controller.dispose();
  });

  it("drops an indexed result after the search snapshot advances", async () => {
    const context = createContext();
    let resolveQuery!: (value: Awaited<ReturnType<SearchService["query"]>>) => void;
    const query = vi.fn(() => new Promise<Awaited<ReturnType<SearchService["query"]>>>((resolve) => {
      resolveQuery = resolve;
    }));
    const controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection: vi.fn(),
    });

    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "alpha" });
    const pending = controller.refreshProjection();
    controller.onSearchSnapshot(createSnapshot({
      status: "building",
      health: createHealth({ readiness: "building", rebuilding: true }),
    }));
    resolveQuery({
      mode: "indexed",
      status: "ready",
      execution: "indexed-ready",
      orderedPaths: ["notes/alpha.md"],
      matchCountsByPath: { "notes/alpha.md": 3 },
    });
    await pending;

    expect(controller.getStatus()).toBe("building");
    expect(controller.getMatchCountsByPath()).toEqual({});
    expect(controller.buildPipelineSearchInput()).toEqual({
      query: "alpha",
      execution: "indexed-building",
    });
    controller.dispose();
  });

  it("disposes its timer and subscription and invalidates both owned epochs", () => {
    vi.useFakeTimers();
    const context = createContext();
    const unsubscribe = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => null,
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => unsubscribe,
      publishSearchProjection: vi.fn(),
    });

    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "alpha" });
    const requestToken = (controller as any).requestEpoch.token();
    const snapshotToken = (controller as any).snapshotEpoch.token();

    expect(controller.dispose()).toEqual({ cancelledDebounce: true });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect((controller as any).requestEpoch.isCurrent(requestToken)).toBe(false);
    expect((controller as any).snapshotEpoch.isCurrent(snapshotToken)).toBe(false);
  });

  it("does not publish a redundant post-load projection for an empty query", async () => {
    const context = createContext();
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => null,
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });
    controller.resetForLoad();
    await controller.refreshProjection();
    expect(publishSearchProjection).not.toHaveBeenCalled();
  });

  it("silent refresh expands candidatePaths to the full new base cards without an intermediate publish", async () => {
    const context = createContext();
    const seenRequests: Array<{ candidatePaths: string[] }> = [];
    const query = vi.fn(async (request: { candidatePaths: string[] }) => {
      seenRequests.push(request);
      return {
        mode: "indexed" as const,
        status: "ready" as const,
        execution: "indexed-ready" as const,
        orderedPaths: request.candidatePaths,
        matchCountsByPath: { "notes/entered.md": 2 },
      };
    });
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });
    controller.initializeSnapshotState();
    context.store.replaceBaseCards([
      { path: "notes/alpha.md" } as NoteCardRecord,
      { path: "notes/entered.md" } as NoteCardRecord,
    ]);
    controller.onQueryChange({ query: "needle" });
    publishSearchProjection.mockClear();

    // A Box membership change installed a new base set; the silent refresh must
    // send the full new candidate paths and update state without publishing.
    await controller.refreshProjection({ publish: false });

    expect(seenRequests.at(-1)?.candidatePaths).toEqual([
      "notes/alpha.md",
      "notes/entered.md",
    ]);
    expect(publishSearchProjection).not.toHaveBeenCalled();
    expect(controller.buildPipelineSearchInput().orderedPaths).toEqual([
      "notes/alpha.md",
      "notes/entered.md",
    ]);
    expect(controller.getMatchCountsByPath()).toEqual({ "notes/entered.md": 2 });
    controller.dispose();
  });

  it("sends the exact candidate-only query payload after C7 scope removal", async () => {
    const context = createContext();
    const query = vi.fn(async () => ({
      mode: "indexed" as const,
      status: "ready" as const,
      execution: "indexed-ready" as const,
      orderedPaths: [],
    }));
    const controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection: () => undefined,
    });
    controller.initializeSnapshotState();
    context.store.replaceBaseCards([
      { path: "notes/a.md" } as NoteCardRecord,
      { path: "notes/b.md" } as NoteCardRecord,
    ]);
    controller.onQueryChange({ query: "needle" });

    await controller.refreshProjection();

    // `candidatePaths` is the only scope boundary; the request carries no
    // derived folder/box scope data (C7).
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith({
      query: "needle",
      candidatePaths: ["notes/a.md", "notes/b.md"],
    });
    controller.dispose();
  });

  it("silent refresh returns immediately for an empty query", async () => {
    const context = createContext();
    const query = vi.fn();
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });
    controller.initializeSnapshotState();

    await controller.refreshProjection({ publish: false });

    expect(query).not.toHaveBeenCalled();
    expect(publishSearchProjection).not.toHaveBeenCalled();
    controller.dispose();
  });

  it("a stale silent request cannot overwrite the winning request's state", async () => {
    const context = createContext();
    let resolveSilent!: (value: { execution: "indexed-ready"; orderedPaths: string[] }) => void;
    let firstCall = true;
    const query = vi.fn((request: { query: string }) => {
      if (request.query === "old" && firstCall) {
        firstCall = false;
        return new Promise<{ execution: "indexed-ready"; orderedPaths: string[] }>((resolve) => {
          resolveSilent = resolve;
        });
      }
      return Promise.resolve({
        mode: "indexed" as const,
        status: "ready" as const,
        execution: "indexed-ready" as const,
        orderedPaths: ["notes/winner.md"],
      });
    });
    const staleWinnerService = {
      query: (request: { query: string }) => query(request),
    } as unknown as SearchService;
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => staleWinnerService,
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });
    controller.initializeSnapshotState();
    context.store.replaceBaseCards([{ path: "notes/winner.md" } as NoteCardRecord]);
    controller.onQueryChange({ query: "old" });
    const silent = controller.refreshProjection({ publish: false });

    // The winning request arrives while the silent one is still pending: a
    // contentRevision snapshot (or a new query) invalidates the silent request.
    controller.onSearchSnapshot(createSnapshot({ contentRevision: 1 }));
    await Promise.resolve();
    await Promise.resolve();
    resolveSilent({
      execution: "indexed-ready",
      orderedPaths: ["notes/stale.md"],
    });
    await silent;

    // The snapshot-driven winner owns the publication and the final state.
    expect(publishSearchProjection).toHaveBeenCalled();
    expect(controller.buildPipelineSearchInput().orderedPaths).toEqual(["notes/winner.md"]);
    controller.dispose();
  });

  it("silent fallback to a blocked state updates execution without publishing", async () => {
    const context = createContext();
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => null,
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
    });
    controller.initializeSnapshotState();
    context.store.replaceBaseCards([{ path: "notes/a.md" } as NoteCardRecord]);
    controller.onQueryChange({ query: "needle" });
    publishSearchProjection.mockClear();

    await controller.refreshProjection({ publish: false });

    expect(publishSearchProjection).not.toHaveBeenCalled();
    expect(controller.buildPipelineSearchInput()).toMatchObject({
      query: "needle",
      execution: "indexed-unavailable",
    });
    controller.dispose();
  });
});


describe("SearchController history and collapse", () => {
  function harness(context = createContext(), query = vi.fn(), settled = () => true) {
    const publish = vi.fn();
    const controller = new SearchController({ context, getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(), subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection: publish, isScopeSettled: settled });
    controller.initializeSnapshotState();
    return { controller, publish, context, query };
  }

  it("records once per automatic ending, lets Enter record again, and suppresses resurrection after management", () => {
    const context = createContext();
    let settings = normalizeSettings({});
    context.getSettings = () => settings;
    context.saveSettings = vi.fn(async (patch) => { settings = mergeSettings(settings, patch); });
    const { controller } = harness(context);
    controller.onQueryChange({ query: " Alpha " });
    controller.onHistoryCommand({ command: "record", source: "blur" });
    controller.resetQuery("collapse");
    expect(context.saveSettings).toHaveBeenCalledTimes(1);
    expect(settings.searchHistory).toEqual(["Alpha"]);
    controller.onQueryChange({ query: "Alpha" });
    controller.onHistoryCommand({ command: "delete", query: "alpha" });
    controller.onHistoryCommand({ command: "record", source: "blur" });
    expect(settings.searchHistory).toEqual([]);
    controller.onHistoryCommand({ command: "record", source: "enter" });
    expect(settings.searchHistory).toEqual(["Alpha"]);
    controller.onHistoryCommand({ command: "clear" });
    controller.resetQuery("collapse");
    expect(settings.searchHistory).toEqual([]);
    controller.onQueryChange({ query: "new" });
    controller.resetQuery();
    controller.onHistoryCommand({ command: "record", source: "blur" });
    expect(settings.searchHistory).toEqual([]);
    controller.onQueryChange({ query: " visible " });
    controller.resetQuery("clear-button");
    expect(settings.searchHistory).toEqual(["visible"]);
    const savesAfterClear = vi.mocked(context.saveSettings).mock.calls.length;
    controller.onHistoryCommand({ command: "record", source: "blur" });
    controller.resetQuery("collapse");
    controller.resetQuery("clear-button");
    expect(context.saveSettings).toHaveBeenCalledTimes(savesAfterClear);
    controller.dispose();
  });

  it("uses the latest shared settings synchronously across two views while saves are pending", async () => {
    const context = createContext();
    let settings = normalizeSettings({});
    let release!: () => void;
    const write = new Promise<void>((resolve) => { release = resolve; });
    context.getSettings = () => settings;
    context.saveSettings = vi.fn((patch) => { settings = mergeSettings(settings, patch); return write; });
    const a = harness(context), b = harness(context);
    a.controller.onQueryChange({ query: "first" });
    a.controller.onHistoryCommand({ command: "record", source: "enter" });
    b.controller.onQueryChange({ query: "partial" });
    b.controller.onHistoryCommand({ command: "select", query: "second" });
    expect(settings.searchHistory).toEqual(["second", "first"]);
    expect(a.controller.getQuery()).toBe("first");
    expect(b.controller.getQuery()).toBe("second");
    expect(a.query).not.toHaveBeenCalled();
    expect(b.query).not.toHaveBeenCalled();
    a.publish.mockClear(); b.publish.mockClear();
    b.controller.onHistoryCommand({ command: "delete", query: "FIRST" });
    expect(settings.searchHistory).toEqual(["second"]);
    expect(a.publish).not.toHaveBeenCalled(); expect(b.publish).not.toHaveBeenCalled();
    release(); await write;
    a.controller.dispose(); b.controller.dispose();
  });

  it.each(["collapse", "clear-button"] as const)("records unavailable queries and resets immediately via %s despite a failed save", async (source) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const context = createContext();
      context.saveSettings = vi.fn(async () => { throw new Error("disk full"); });
      const { controller } = harness(context);
      controller.onSearchSnapshot(createSnapshot({ status: "building" }));
      controller.onQueryChange({ query: "missing" });
      controller.resetQuery(source);
      expect(controller.getQuery()).toBe("");
      expect(controller.getCommittedQuery()).toBe("");
      expect(context.saveSettings).toHaveBeenCalledWith({ searchHistory: ["missing"] });
      await Promise.resolve();
      expect(warn).toHaveBeenCalled();
      controller.dispose();
    } finally { warn.mockRestore(); }
  });

  it.each(["collapse", "clear-button"] as const)("cancels debounce on %s and rejects an already running late result", async (source) => {
    vi.useFakeTimers();
    let resolve!: (value: Awaited<ReturnType<SearchService["query"]>>) => void;
    const query = vi.fn(() => new Promise<Awaited<ReturnType<SearchService["query"]>>>((r) => { resolve = r; }));
    const { controller, publish } = harness(createContext(), query);
    controller.onQueryChange({ query: "draft" });
    controller.resetQuery(source);
    vi.advanceTimersByTime(120);
    expect(query).not.toHaveBeenCalled();
    controller.onQueryChange({ query: "running" });
    const pending = controller.refreshProjection();
    controller.resetQuery(source);
    publish.mockClear();
    resolve({ mode: "indexed", status: "ready", execution: "indexed-ready", orderedPaths: ["notes/a.md"], matchCountsByPath: { "notes/a.md": 1 } });
    await pending;
    expect(controller.getQuery()).toBe("");
    expect(controller.getCommittedQuery()).toBe("");
    expect(controller.getMatchCountsByPath()).toEqual({});
    expect(publish).not.toHaveBeenCalled();
    controller.dispose();
    vi.useRealTimers();
  });

  it("clears the committed query during a scope load so an empty post-load refresh cannot retain highlights", async () => {
    let settled = true;
    const query = vi.fn(async () => ({ execution: "indexed-ready" as const, orderedPaths: [] }));
    const { controller } = harness(createContext(), query, () => settled);
    controller.onQueryChange({ query: "old" });
    await controller.refreshProjection();
    settled = false;
    controller.resetForLoad();
    controller.resetQuery("collapse");
    await controller.refreshProjection({ allowUnsettled: true, publish: false });
    expect(controller.getCommittedQuery()).toBe("");
    expect(controller.buildPipelineSearchInput().query).toBe("");
    controller.dispose();
  });
});

describe("SearchController preview commit and snapshot identity", () => {
  const result = () => ({ mode: "indexed" as const, status: "ready" as const, execution: "indexed-ready" as const,
    orderedPaths: ["note.md"], matchCountsByPath: { "note.md": 1 }, matchFieldsByPath: { "note.md": ["content" as const] } });

  it("keeps query changes separate from the broad content revision", async () => {
    const context = createContext();
    const controller = new SearchController({ context,
      getSearchService: () => asService(async () => result()), getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => {}, publishSearchProjection: vi.fn() });
    controller.initializeSnapshotState();
    const revision = controller.getContentRevision();
    controller.onQueryChange({ query: "first" });
    await controller.refreshProjection();
    controller.onQueryChange({ query: "second" });
    await controller.refreshProjection();
    controller.resetQuery();
    expect(controller.getContentRevision()).toBe(revision);
    controller.dispose();
  });

  it("commits staged previews before publishing and drops a preparation superseded by a newer query", async () => {
    const context = createContext();
    let release!: (install: () => void) => void;
    const preparation = new Promise<() => void>(resolve => { release = resolve; });
    const installed = vi.fn();
    const publish = vi.fn(() => { expect(installed).toHaveBeenCalledOnce(); });
    const controller = new SearchController({ context,
      getSearchService: () => asService(async () => result()), getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => {}, publishSearchProjection: publish,
      prepareSearchProjection: vi.fn(() => preparation) });
    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "first" });
    const refresh = controller.refreshProjection();
    await Promise.resolve();
    expect(controller.getCommittedQuery()).toBe("");
    expect(publish).not.toHaveBeenCalled();
    release(installed);
    await refresh;
    expect(controller.getCommittedQuery()).toBe("first");
    expect(publish).toHaveBeenCalledOnce();
    controller.dispose();
  });

  it("does not install or publish stale preparation after an input change", async () => {
    const context = createContext();
    let release!: (install: () => void) => void;
    const preparation = new Promise<() => void>(resolve => { release = resolve; });
    const installed = vi.fn(), publish = vi.fn();
    const controller = new SearchController({ context,
      getSearchService: () => asService(async () => result()), getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => {}, publishSearchProjection: publish,
      prepareSearchProjection: () => preparation });
    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "first" });
    const refresh = controller.refreshProjection();
    await Promise.resolve();
    controller.onQueryChange({ query: "second" });
    release(installed);
    await refresh;
    expect(installed).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(controller.getCommittedQuery()).toBe("");
    controller.dispose();
  });

  it("keeps ready health notifications from canceling an in-flight query", async () => {
    const context = createContext();
    let release!: (value: ReturnType<typeof result>) => void;
    const pending = new Promise<ReturnType<typeof result>>(resolve => { release = resolve; });
    const publish = vi.fn();
    const controller = new SearchController({ context,
      getSearchService: () => asService(() => pending), getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => {}, publishSearchProjection: publish });
    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "needle" });
    const refresh = controller.refreshProjection();
    controller.onSearchSnapshot(createSnapshot({ health: createHealth({ lastIndexedAt: 22 }) }));
    release(result());
    await refresh;
    expect(controller.getCommittedQuery()).toBe("needle");
    expect(publish).toHaveBeenCalledOnce();
    expect(context.publishGroups).toHaveBeenLastCalledWith("search");
    controller.dispose();
  });

  it("retains committed output during incremental requery and broadly invalidates replaced indexes", async () => {
    const context = createContext();
    const service = vi.fn(async () => result());
    const publish = vi.fn();
    const controller = new SearchController({ context,
      getSearchService: () => asService(service), getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => {}, publishSearchProjection: publish });
    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "needle" });
    await controller.refreshProjection();
    const revision = controller.getContentRevision();
    publish.mockClear();
    controller.onSearchSnapshot(createSnapshot({ contentRevision: 1 }));
    expect(controller.buildPipelineSearchInput()).toMatchObject({ execution: "indexed-ready", query: "needle" });
    expect(controller.getContentRevision()).toBe(revision);
    expect(publish).not.toHaveBeenCalled();
    await Promise.resolve();
    controller.onSearchSnapshot(createSnapshot({ contentRevision: 1, indexGeneration: 1 }));
    expect(controller.getContentRevision()).toBe(revision + 1);
    expect(controller.buildPipelineSearchInput()).toMatchObject({ execution: "indexed-unavailable" });
    controller.dispose();
  });
});

describe("search preparation invalidation boundaries", () => {
  it("blocks immediately when readiness is lost during bounded preparation", async () => {
    const context = createContext();
    let release!: (install: () => void) => void;
    const preparation = new Promise<() => void>(resolve => { release = resolve; });
    const installed = vi.fn(), publish = vi.fn();
    const controller = new SearchController({ context,
      getSearchService: () => asService(async () => ({ mode: "indexed", status: "ready", execution: "indexed-ready", orderedPaths: ["note.md"] })),
      getSearchSnapshot: () => createSnapshot(), subscribeSearchSnapshots: () => () => {},
      publishSearchProjection: publish, prepareSearchProjection: () => preparation });
    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "needle" });
    const refresh = controller.refreshProjection();
    await Promise.resolve();
    controller.onSearchSnapshot(createSnapshot({ status: "building" }));
    expect(controller.buildPipelineSearchInput()).toEqual({ query: "needle", execution: "indexed-building" });
    expect(publish).toHaveBeenCalledOnce();
    release(installed);
    await refresh;
    expect(installed).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledOnce();
    controller.dispose();
  });

  it("preserves committed preview records for whitespace-only query edits", async () => {
    const context = createContext();
    const record = { path: "note.md", fileKind: "markdown", mtime: 1, previewHtml: "body", hydrated: true } as NoteCardRecord;
    context.store.replaceBaseCards([record]);
    const controller = new SearchController({ context,
      getSearchService: () => asService(async () => ({ mode: "indexed", status: "ready", execution: "indexed-ready", orderedPaths: [record.path] })),
      getSearchSnapshot: () => createSnapshot(), subscribeSearchSnapshots: () => () => {},
      publishSearchProjection: vi.fn() });
    controller.initializeSnapshotState();
    controller.onQueryChange({ query: "needle" });
    await controller.refreshProjection();
    const preview = { query: "needle", revision: 0, mtime: 1, previewLines: 5, snippetLimit: 2,
      status: "hits" as const, snippets: [] };
    context.store.patchCardPreviews([{ path: record.path, patch: { searchPreview: preview } }]);
    const revision = context.store.getHydrationRevision();
    controller.onQueryChange({ query: " needle " });
    await controller.refreshProjection();
    expect(controller.getCommittedQuery()).toBe("needle");
    expect(context.store.getBaseCard(record.path)?.searchPreview).toBe(preview);
    expect(context.store.getHydrationRevision()).toBe(revision);
    controller.dispose();
  });
});

describe("SearchController task mode", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function createTaskHarness(initialTaskMode = true, prepareSearchProjection?: () => Promise<() => void>) {
    const context = { ...createContext(), onBrowseChange: vi.fn() };
    const state = { taskMode: initialTaskMode, queryMode: false };
    const query = vi.fn(async (request: { query: string }) => ({
      mode: "indexed" as const,
      status: "ready" as const,
      execution: "indexed-ready" as const,
      orderedPaths: [`notes/${request.query}.md`],
    }));
    const publishSearchProjection = vi.fn();
    const controller = new SearchController({
      context,
      getSearchService: () => asService(query),
      getSearchSnapshot: () => createSnapshot(),
      subscribeSearchSnapshots: () => () => undefined,
      publishSearchProjection,
      isTaskMode: () => state.taskMode,
      isQueryMode: () => state.queryMode,
      prepareSearchProjection,
    });
    controller.initializeSnapshotState();
    controller.syncViewMode();
    return { context, controller, publishSearchProjection, query, state };
  }

  const settle = async () => {
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
  };

  it("commits a local query after the same 120ms debounce without querying the index", async () => {
    vi.useFakeTimers();
    const h = createTaskHarness();
    h.controller.onQueryChange({ query: " Plan " });
    expect(h.context.publishGroups).toHaveBeenCalledWith("cards", "search");
    expect(h.publishSearchProjection).not.toHaveBeenCalled();
    expect(h.controller.getCommittedQuery()).toBe("");

    vi.advanceTimersByTime(119);
    await settle();
    expect(h.controller.getCommittedQuery()).toBe("");
    vi.advanceTimersByTime(1);
    await settle();
    expect(h.controller.getCommittedQuery()).toBe("Plan");
    expect(h.controller.getStatus()).toBe("ready");
    expect(h.publishSearchProjection).toHaveBeenCalledTimes(1);
    expect(h.query).not.toHaveBeenCalled();
  });

  it("clears the local query immediately", async () => {
    vi.useFakeTimers();
    const h = createTaskHarness();
    h.controller.onQueryChange({ query: "plan" });
    vi.advanceTimersByTime(120);
    await settle();
    h.controller.onQueryChange({ query: "" });
    expect(h.controller.getCommittedQuery()).toBe("");
    expect(h.controller.getStatus()).toBe("idle");
    expect(h.publishSearchProjection).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(200);
    await settle();
    expect(h.publishSearchProjection).toHaveBeenCalledTimes(2);
    expect(h.query).not.toHaveBeenCalled();
  });

  it("ignores index snapshots for the projection while in task mode", () => {
    const h = createTaskHarness();
    h.controller.onQueryChange({ query: "plan" });
    h.controller.onSearchSnapshot(createSnapshot({ contentRevision: 3 }));
    expect(h.query).not.toHaveBeenCalled();
    expect(h.controller.buildPipelineSearchInput().orderedPaths).toBeUndefined();
  });

  it("restores an independent draft on entering task mode and drops an in-flight indexed request", async () => {
    vi.useFakeTimers();
    const h = createTaskHarness(false);
    h.controller.onQueryChange({ query: "alpha" });
    vi.advanceTimersByTime(120);
    expect(h.query).toHaveBeenCalledTimes(1);

    h.state.taskMode = true;
    h.controller.syncViewMode();
    await settle();
    expect(h.controller.getCommittedQuery()).toBe("");
    expect(h.controller.getCardQuery()).toBe("alpha");
    expect(h.controller.buildPipelineSearchInput().orderedPaths).toBeUndefined();
    expect(h.publishSearchProjection).not.toHaveBeenCalled();
  });

  it("re-runs the indexed query on returning to cards with a ready index", async () => {
    vi.useFakeTimers();
    const h = createTaskHarness();
    h.controller.restoreQueries("alpha", "");
    h.controller.onQueryChange({ query: "plan" });
    vi.advanceTimersByTime(120);
    await settle();
    expect(h.controller.getTaskQuery()).toBe("plan");
    expect(h.query).not.toHaveBeenCalled();

    h.state.taskMode = false;
    h.controller.syncViewMode();
    expect(h.controller.getCommittedQuery()).toBe("");
    await settle();
    expect(h.query).toHaveBeenCalledWith(expect.objectContaining({ query: "alpha" }));
    expect(h.controller.getCommittedQuery()).toBe("alpha");
    expect(h.controller.buildPipelineSearchInput().orderedPaths).toEqual(["notes/alpha.md"]);
  });

  it("suspends searches in the query editor and ignores stale card results", async () => {
    vi.useFakeTimers();
    const h = createTaskHarness(false);
    h.controller.onQueryChange({ query: "alpha" });
    expect(h.context.onBrowseChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(120);
    expect(h.query).toHaveBeenCalledTimes(1);
    h.state.queryMode = true;
    h.controller.syncViewMode();
    h.controller.onSearchSnapshot(createSnapshot({ contentRevision: 2 }));
    h.controller.onQueryChange({ query: "ignored" });
    h.controller.resetQuery();
    await h.controller.refreshProjection();
    await settle();
    expect(h.query).toHaveBeenCalledTimes(1);
    expect(h.controller.getQuery()).toBe("");
    expect(h.controller.getCommittedQuery()).toBe("");
    expect(h.controller.getCardQuery()).toBe("alpha");
    expect(h.controller.getStatus()).toBe("idle");
    expect(h.publishSearchProjection).not.toHaveBeenCalled();
    expect(h.context.onBrowseChange).toHaveBeenCalledTimes(1);

    h.state.queryMode = false;
    h.controller.syncViewMode();
    await settle();
    expect(h.query).toHaveBeenCalledTimes(2);
    expect(h.controller.buildPipelineSearchInput().orderedPaths).toEqual(["notes/alpha.md"]);
  });

  it("discards a prepared preview if the editor opens before installation", async () => {
    const install = vi.fn();
    let complete!: () => void;
    const prepare = vi.fn(() => new Promise<() => void>((resolve) => {
      complete = () => resolve(install);
    }));
    const h = createTaskHarness(false, prepare);
    h.controller.restoreQueries("alpha", "task");
    const refresh = h.controller.refreshProjection();
    await settle();
    expect(prepare).toHaveBeenCalledTimes(1);

    h.state.queryMode = true;
    h.controller.syncViewMode();
    complete();
    await refresh;
    expect(install).not.toHaveBeenCalled();
    expect(h.publishSearchProjection).not.toHaveBeenCalled();
    expect(h.controller.getCommittedQuery()).toBe("");
  });

  it("restores drafts silently and clears only the active task text", () => {
    const h = createTaskHarness();
    h.state.queryMode = true;
    h.controller.restoreQueries("alpha", " plan ");
    expect(h.controller.getQuery()).toBe("");
    expect(h.context.publishGroups).not.toHaveBeenCalled();
    expect(h.context.onBrowseChange).not.toHaveBeenCalled();
    expect(h.publishSearchProjection).not.toHaveBeenCalled();
    h.state.queryMode = false;
    h.controller.syncViewMode();
    expect(h.controller.getQuery()).toBe(" plan ");
    expect(h.controller.getCommittedQuery()).toBe("plan");
    h.controller.resetQuery();
    expect(h.controller.getTaskQuery()).toBe("");
    expect(h.controller.getCardQuery()).toBe("alpha");
    expect(h.context.onBrowseChange).toHaveBeenCalledTimes(1);
    expect(h.query).not.toHaveBeenCalled();
  });
});
