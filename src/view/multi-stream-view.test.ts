import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createViewWithFile, createFolder, attachChildren, registerFolderCardView, resetFolderCardViewHarness, flushAsyncWork, mockState, createMarkdownFile, createSearchHealth } from "../__mocks__/folder-card-view-harness";
import { FolderCardView } from "./FolderCardView";
import { normalizeSettings } from "../settings";
import { createBoxScope, createFolderScope, createLinksScope } from "./scope";
import type { StreamSnapshot } from "./stream-state";
import { CardStreamRuntime } from "./CardStreamRuntime";
import { createCardBox } from "./card-boxes";
import { getStreamUiStrings } from "./stream-ui-strings";
import { getUiStrings } from "../i18n";

vi.mock("./StreamWorkspacePanel.svelte", () => ({ default: () => ({ teardown() {} }) }));
registerFolderCardView(FolderCardView);
const views: FolderCardView[] = [];
beforeEach(() => resetFolderCardViewHarness());
afterEach(async () => { for (const view of views.splice(0)) await view.onClose(); vi.restoreAllMocks(); });

async function setup() {
  const harness = createViewWithFile("notes/a.md");
  const view = harness.view as unknown as FolderCardView;
  views.push(view);
  const { app, file, plugin } = harness;
  Object.assign(file, { stat: { ctime: 1, mtime: 1, size: 1 } });
  const root = createFolder(""), folder = createFolder("notes"); attachChildren(root, [folder]); attachChildren(folder, [file]);
  app.vault.getRoot = () => root;
  app.vault.getAbstractFileByPath.mockImplementation((path: string) => path === "" ? root : path === "notes" ? folder : path === file.path ? file : null);
  app.vault.getAllLoadedFiles = () => [root, folder, file]; app.vault.getMarkdownFiles = () => [file];
  app.workspace.requestSaveLayout = vi.fn(); app.workspace.revealLeaf = vi.fn(async () => {}); app.workspace.setActiveLeaf = vi.fn();
  app.metadataCache.resolvedLinks = {}; app.metadataCache.unresolvedLinks = {};
  const settings = normalizeSettings({}); plugin.getSettings.mockImplementation(() => settings);
  await view.onOpen(); view.streams.setSize(1200, 800);
  await view.selectFolderFromNav("notes");
  return { ...harness, view, settings, root, folder };
}
function stream(view: FolderCardView, id: string): StreamSnapshot {
  return view.streams.getState().streams.find(value => value.id === id)!;
}
function targetLeaf(source: Awaited<ReturnType<typeof setup>>) {
  const leaf = { app: source.app, getRoot: () => ({}), view: null as unknown,
    setViewState: vi.fn(async (state: { state: unknown }) => target.setState(state.state, { history: false })),
    detach: vi.fn(() => target.cleanupLifecycle()), loadIfDeferred: vi.fn(async () => {}) };
  const target = new FolderCardView(leaf as never, source.plugin); leaf.view = target; views.push(target);
  source.plugin.createCardStreamLeaf = vi.fn(async () => leaf);
  return { target, leaf };
}

describe("desktop leaf stream integration", () => {
  it.each([1, 2, 4])("measures leaf work for one content update per stream with %i streams", async count => {
    const { view } = await setup();
    for (let index = 1; index < count; index++) await view.createStream({ scope: createFolderScope("notes", true) });
    const materialized = (view as unknown as { runtimes: Map<string, { runtime: CardStreamRuntime }> }).runtimes;
    const runtimes = view.streamPanelModel.getState().entries.map(entry => materialized.get(entry.id)!.runtime);
    const models = runtimes.map(runtime => runtime.panelModel);
    expect(models).toHaveLength(count);
    expect(models.every(model => model.getState().cards.records.length === 1)).toBe(true);

    const reads = vi.spyOn(view.streams, "getState");
    const singleRead = "getStream" in view.streams ? vi.spyOn(view.streams, "getStream") : null;
    const publish = vi.spyOn(view.streamPanelModel, "setState");
    const save = vi.spyOn(view as unknown as { requestSave(): void }, "requestSave");
    for (const [index, runtime] of runtimes.entries()) {
      const path = runtime.store.getVisibleCards()[0]!.path;
      runtime.store.patchCardPreviews([{ path, patch: { excerpt: `ready ${index}`, hydrated: true } }]);
      runtime.context.publishGroups("cards");
    }
    // Each getState result owns a deep copy of every returned stream. Count those
    // actual returned snapshots, matching the baseline's full-state read metric.
    const snapshotCopies = reads.mock.results.reduce((sum, result) => sum + (result.type === "return" ? result.value.streams.length : 0), 0);
    const counts = { snapshotCopies, singleReads: singleRead?.mock.calls.length ?? 0,
      layoutPublishes: publish.mock.calls.length, saveRequests: save.mock.calls.length };
    const baseline = process.env.CARD_STREAM_COUNT_FIXTURE === "030bc84";
    if (process.env.CARD_STREAM_COUNT_FIXTURE) console.info("Stream count fixture", count, counts);
    expect(counts).toEqual({ snapshotCopies: baseline ? 3 * count * count : 0, singleReads: 0,
      layoutPublishes: baseline ? count : 0, saveRequests: baseline ? count : 0 });
    expect(models.map(model => model.getState().cards.records[0]?.excerpt)).toEqual(models.map((_, index) => `ready ${index}`));
  });

  it("saves a settled reading position without refreshing tiles and captures the latest offset on immediate close", async () => {
    const { view, app, file } = await setup();
    const first = view.streams.getState().currentStreamId!;
    const id = (await view.createStream({ scope: createFolderScope("notes", true) }))!;
    const { props } = view.streamPanelModel.getState().entries.find(entry => entry.id === id)!;
    const notifyPosition = props.onReadingPositionChange as () => void;
    let offset = 17;
    const ref = { kind: "card" as const, path: file.path };
    view.registerReadingPosition({ capture: () => ({ ref, offset }), restore: vi.fn() });
    // Wait for the open/layout save to reach the workspace before recording scroll work.
    await vi.waitFor(() => expect(app.workspace.requestSaveLayout).toHaveBeenCalled());
    app.workspace.requestSaveLayout.mockClear();
    const tiles = vi.spyOn(view.streamPanelModel, "setState");
    notifyPosition();
    await vi.waitFor(() => expect(app.workspace.requestSaveLayout).toHaveBeenCalledTimes(1));
    expect(stream(view, id).anchor).toEqual({ ref, offset });
    expect(stream(view, first).anchor).toBeNull();
    expect(tiles).not.toHaveBeenCalled();

    offset = 31;
    view.handleStreamCommand(id, "close");
    view.reopenStream();
    await view.waitForForeground();
    const restore = vi.fn();
    view.registerReadingPosition({ capture: () => null, restore });
    expect(restore).toHaveBeenCalledWith({ ref, offset: 31 }, "folder:notes:true");
  });

  it("loads a deferred legacy leaf from settings when the host restores it after startup", async () => {
    const source = await setup(); const { target } = targetLeaf(source);
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    source.plugin.waitForSettingsReady = vi.fn(() => ready);
    await target.onOpen();
    const waiting = target.setState({}, { history: false });
    source.settings.lastFolderPath = "notes";
    source.settings.includeSubfolders = false;
    source.settings.filter.tags = ["research"];
    source.settings.filter.tree = { kind: "group", operator: "or", id: "legacy", children: [
      { kind: "tag", operator: "has", id: "work", tag: "work" },
    ] };
    source.settings.navPaneWidth = 350;
    release(); await waiting;
    expect(target.getCardScope()).toEqual(createFolderScope("notes", false));
    expect(target.streams.getState().streams[0]?.browse.filter.tags).toEqual(["research"]);
    expect(target.streams.getState().streams[0]?.browse.filter.tree).toEqual(source.settings.filter.tree);
    expect(target.getState().navigation).toMatchObject({ width: 350 });
  });

  it("waits for shared settings before validating a restored card box", async () => {
    const source = await setup(); const { target } = targetLeaf(source);
    const box = createCardBox("Saved notes", [], { manualPaths: [source.file.path] });
    const saved = source.view.getState();
    const snapshots = saved.streams as StreamSnapshot[];
    snapshots[0]!.scope = createBoxScope(box.id);
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    source.plugin.waitForSettingsReady = vi.fn(() => ready);
    await target.onOpen();
    const restored = target.setState(saved, { history: false });
    await vi.waitFor(() => expect(source.plugin.waitForSettingsReady).toHaveBeenCalled());
    expect(target.hasLoadedScope()).toBe(true); // Serialized state is known, content is still pending.
    expect(target.streamPanelModel.getState().entries[0]?.pending).toBe(true);
    source.settings.boxes = [box]; release(); await restored;
    expect(target.getCardScope()).toEqual(createBoxScope(box.id));
    expect(target.panelModel.getState().scope.activeBoxName).toBe("Saved notes");
    expect(target.panelModel.getState().cards.records.map(value => value.path)).toEqual([source.file.path]);
  });

  it("links from the title menu, shares browse changes both ways and detaches at the current snapshot", async () => {
    const { view } = await setup();
    const first = view.streams.getCurrentStreamId()!;
    const labels = getStreamUiStrings("en");
    await view.modules.arrangementActions.setViewMode("query");
    view.handleStreamCommand(first, "menu");
    expect(mockState.menuInstances.at(-1)!.items.some(item => item.title === labels.unlink)).toBe(false);
    mockState.menuInstances.at(-1)!.items.find(item => item.title === labels.link)!.clickHandler!();
    await view.waitForForeground();
    const second = view.streams.getCurrentStreamId()!;
    expect(stream(view, second).browse.viewMode).toBe("query");
    expect(view.streamPanelModel.getState().entries.map(item => item.linkedLabel)).toEqual([
      labels.linked + "\nnotes (2)", labels.linked + "\nnotes (1)",
    ]);
    await view.modules.arrangementActions.setViewMode("cards");
    await view.modules.arrangementActions.onSortChange({ field: "name", direction: "asc" });
    view.modules.search.onQueryChange({ query: "needle" });
    expect(stream(view, first)).toMatchObject({ query: "needle", browse: { viewMode: "query", sort: { field: "mtime" } } });
    await flushAsyncWork();
    view.streams.select(first);
    await view.selectFolderFromNav("");
    expect(stream(view, second)).toMatchObject({ scope: createFolderScope("", true), browse: { viewMode: "cards", sort: { field: "name" } } });
    await flushAsyncWork();
    view.streams.select(second);
    await vi.waitFor(() => expect(view.getCardScope()).toEqual(createFolderScope("", true)));
    expect(view.panelModel.getState().projection).toMatchObject({ viewMode: "cards", sortField: "name" });
    view.handleStreamCommand(second, "menu");
    mockState.menuInstances.at(-1)!.items.find(item => item.title === labels.unlink)!.clickHandler!();
    expect(view.streamPanelModel.getState().entries.every(item => !item.linkedLabel)).toBe(true);
    const detached = stream(view, first);
    view.modules.search.onQueryChange({ query: "independent" });
    expect(stream(view, first)).toEqual(detached);
    expect(stream(view, second).query).toBe("independent");
  });

  it("restores linked task and card streams while keeping task text local and hidden streams unmounted", async () => {
    const source = await setup();
    const { view } = source;
    const cards = view.streams.getCurrentStreamId()!;
    view.handleStreamCommand(cards, "link");
    await view.waitForForeground();
    const tasks = view.streams.getCurrentStreamId()!;
    await view.modules.arrangementActions.setViewMode("tasks");
    view.modules.search.onQueryChange({ query: "task text" });
    expect(stream(view, cards).query).toBe("");
    view.handleStreamCommand(tasks, "collapse");
    view.modules.search.onQueryChange({ query: "indexed" });
    await view.modules.tagActions.applyTagFilter(["work"], false);
    expect(view.getRuntimeDiagnostics().streams?.active).toBe(1);
    expect(stream(view, tasks)).toMatchObject({ query: "indexed", taskQuery: "task text", browse: { filter: { tags: ["work"] } } });
    const { target } = targetLeaf(source);
    await target.onOpen();
    await target.setState(view.getState(), { history: false });
    expect(target.getRuntimeDiagnostics().streams?.active).toBe(1);
    target.streams.select(tasks);
    await target.waitForForeground();
    expect(target.modules.search.getQuery()).toBe("task text");
    await target.modules.arrangementActions.setViewMode("cards");
    expect(target.modules.search.getQuery()).toBe("indexed");
    expect(stream(target, tasks).linkGroupId).toEqual(stream(target, cards).linkGroupId);
    target.handleStreamCommand(tasks, "duplicate");
    await target.waitForForeground();
    const copy = target.streams.getCurrentStreamId()!;
    expect(stream(target, copy).linkGroupId).toBeUndefined();
    target.modules.search.onQueryChange({ query: "copy" });
    expect(stream(target, cards).query).toBe("indexed");
  });

  it("accepts an immediate edit by the recipient while an older search projection is finishing", async () => {
    const { view } = await setup();
    const sourceId = view.streams.getCurrentStreamId()!;
    const sourceSearch = view.modules.search;
    view.handleStreamCommand(sourceId, "link");
    await view.waitForForeground();
    sourceSearch.onQueryChange({ query: "first" });
    view.modules.search.onQueryChange({ query: "reply" });
    expect(stream(view, sourceId).query).toBe("reply");
    expect(sourceSearch.getCardQuery()).toBe("reply");
    await flushAsyncWork();
    expect((view.getState().streams as StreamSnapshot[]).map(s => s.query)).toEqual(["reply", "reply"]);
  });

  it("recovers a failed delivery from its authoritative snapshot without overwriting the origin", async () => {
    const { view } = await setup();
    const sourceId = view.streams.getCurrentStreamId()!;
    const sourceSearch = view.modules.search;
    view.handleStreamCommand(sourceId, "link");
    await view.waitForForeground();
    const before = view.panelModel;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(CardStreamRuntime.prototype, "applyLinkedBrowsing").mockRejectedValueOnce(new Error("failed load"));
    sourceSearch.onQueryChange({ query: "saved" });
    await vi.waitFor(() => expect(view.panelModel).not.toBe(before));
    await view.waitForForeground();
    expect(view.modules.search.getCardQuery()).toBe("saved");
    expect((view.getState().streams as StreamSnapshot[]).map(s => s.query)).toEqual(["saved", "saved"]);
  });

  it("applies editor trees to a cards peer without sharing the query view or echoing filter clears", async () => {
    const { view } = await setup();
    const first = view.streams.getCurrentStreamId()!;
    const peer = view.panelModel;
    view.handleStreamCommand(first, "link");
    await view.waitForForeground();
    await view.modules.arrangementActions.setViewMode("query");
    await view.modules.queryEditor.handle({ action: "edit", section: "browse", tree: {
      id: "q", kind: "group", operator: "and", children: [
        { id: "location", kind: "folder", operator: "in", path: "notes", includeSubfolders: true },
        { id: "filter", kind: "tag", operator: "has", tag: "absent" },
      ],
    } });
    expect(stream(view, first).browse.filter.tree?.children).toHaveLength(2);
    await vi.waitFor(() => expect(peer.getState().cards.records).toHaveLength(0));
    await view.modules.queryEditor.handle({ action: "undo" });
    await vi.waitFor(() => expect(peer.getState().cards.records).toHaveLength(1));
    expect(peer.getState().projection.viewMode).toBe("cards");
    const deliveries = vi.spyOn(CardStreamRuntime.prototype, "applyLinkedBrowsing");
    view.getState(); view.getState();
    expect(deliveries).not.toHaveBeenCalled();
  });

  it("delivers edits received during restore, coalesces queued revisions and never echoes the older result", async () => {
    const { view, plugin } = await setup();
    const sourceId = view.streams.getCurrentStreamId()!;
    const sourceSearch = view.modules.search;
    let resume!: () => void;
    const waiting = new Promise<void>(resolve => { resume = resolve; });
    plugin.waitForSettingsReady = vi.fn(() => waiting);
    view.handleStreamCommand(sourceId, "link");
    const targetId = view.streams.getCurrentStreamId()!;
    sourceSearch.onQueryChange({ query: "before restore" });
    expect(stream(view, targetId).query).toBe("before restore");
    resume();
    await view.waitForForeground();
    expect(view.modules.search.getQuery()).toBe("before restore");
    const original = CardStreamRuntime.prototype.applyLinkedBrowsing;
    let release!: () => void;
    const deferred = new Promise<void>(resolve => { release = resolve; });
    const calls = vi.spyOn(CardStreamRuntime.prototype, "applyLinkedBrowsing")
      .mockImplementationOnce(async function(this: CardStreamRuntime, snapshot) {
        await deferred;
        return original.call(this, snapshot);
      });
    for (const query of ["first", "second", "latest"]) sourceSearch.onQueryChange({ query });
    expect((view.getState().streams as StreamSnapshot[]).map(s => s.query)).toEqual(["latest", "latest"]);
    release();
    await vi.waitFor(() => expect(view.modules.search.getQuery()).toBe("latest"));
    expect(calls.mock.calls.map(([snapshot]) => snapshot.query)).toEqual(["first", "latest"]);
    expect(sourceSearch.getQuery()).toBe("latest");
  });

  it.each([true, false])("detaches the destination when transferring a linked stream (copy = %s)", async copy => {
    const source = await setup();
    const first = source.view.streams.getCurrentStreamId()!;
    source.view.handleStreamCommand(first, "link");
    await source.view.waitForForeground();
    const second = source.view.streams.getCurrentStreamId()!;
    const { target } = targetLeaf(source);
    expect(await source.view.transferStream(second, copy)).toBe(true);
    expect(target.streams.getState().streams[0].linkGroupId).toBeUndefined();
    expect(Boolean(stream(source.view, first).linkGroupId)).toBe(copy);
  });

  it("keeps same-source browse state independent and navigates only the selected stream", async () => {
    const { view, plugin, settings } = await setup();
    const first = view.streams.getState().currentStreamId!;
    const second = (await view.createStream({ scope: createFolderScope("notes", true) }))!;
    await view.modules.arrangementActions.onSortChange({ field: "name", direction: "asc" });
    await view.modules.tagActions.applyTagFilter(["research"], false);
    view.modules.search.onQueryChange({ query: "needle" });
    expect(stream(view, first).browse.filter.tags).toEqual([]);
    expect(stream(view, first).browse.sort.field).toBe("mtime");
    expect(stream(view, second).browse.filter.tags).toEqual(["research"]);
    expect(stream(view, second).browse.sort.field).toBe("name");
    expect(settings.sort.field).toBe("mtime"); expect(settings.filter.tags).toEqual([]);
    await view.selectFolderFromNav("");
    expect(stream(view, first).scope).toEqual(createFolderScope("notes", true));
    expect(view.getCardScope()).toEqual(createFolderScope("", true));
    expect(plugin.selectFolderByPath).not.toHaveBeenCalled();
  });

  it("retains live search, search options, filters, sort and collapsed groups through workspace restoration", async () => {
    const source = await setup();
    const { view } = source;
    const id = view.streams.getState().currentStreamId!;
    const tiles = vi.spyOn(view.streamPanelModel, "setState");
    const { props } = view.streamPanelModel.getState().entries[0]!;
    (props.onSearchOpenChange as (open: boolean) => void)(true);
    await view.modules.arrangementActions.onGroupChange({ dimension: "folder" });
    const group = view.panelModel.getState().cards.groupSegments[0]!;
    view.modules.arrangementActions.onGroupCollapseCommand({ command: "toggle", key: group.key });
    await view.modules.arrangementActions.onSortChange({ field: "name", direction: "asc" });
    await view.modules.tagActions.applyTagFilter(["research"], false);
    view.modules.search.onQueryChange({ query: "needle" });
    (props.onSearchFieldScopeChange as (fieldScope: "title") => void)("title");
    (props.onSearchSortChange as (sort: "mtime-asc") => void)("mtime-asc");
    expect(view.panelModel.getState().search).toMatchObject({ fieldScope: "title", sort: "mtime-asc" });
    const latest = stream(view, id);
    expect(latest).toMatchObject({ query: "needle", searchFieldScope: "title", searchSort: "mtime-asc", searchOpen: true, browse: {
      sort: { field: "name", direction: "asc" }, filter: { tags: ["research"] }, group: { dimension: "folder" },
    } });
    expect(Object.values(latest.collapsedGroups)).toContainEqual([group.key]);
    expect(tiles).not.toHaveBeenCalled();
    const saved = view.getState();
    const { target } = targetLeaf(source);
    await target.onOpen();
    await target.setState(saved, { history: false });
    expect(stream(target, id)).toEqual(latest);
    expect(target.panelModel.getState().search).toMatchObject({ query: "needle", fieldScope: "title", sort: "mtime-asc" });
  });

  it("releases collapsed runtimes and restores query, selection and anchors on expansion", async () => {
    const { view, file } = await setup(); const first = view.streams.getState().currentStreamId!;
    const anchor = { ref: { kind: "card" as const, path: file.path }, offset: 19 };
    view.registerReadingPosition({ capture: () => anchor, restore: vi.fn() });
    view.modules.search.onQueryChange({ query: "remember" });
    view.handleStreamCommand(first, "collapse");
    expect(view.hasCurrentStream()).toBe(false);
    expect(view.getRuntimeDiagnostics().streams?.active).toBe(0);
    expect(stream(view, first).query).toBe("remember"); expect(stream(view, first).anchor).toEqual(anchor);
    view.streams.select(first); await view.waitForForeground();
    expect(view.modules.search.getQuery()).toBe("remember");
    expect(view.getRuntimeDiagnostics().streams?.active).toBe(1);
  });

  it("links a following reference without pinning it and shares pin toggles", async () => {
    const { view, file } = await setup();
    const reference = (await view.createStream({ scope: createLinksScope(file.path, "backlinks") }))!;
    view.modules.linksActions.togglePinned();
    const peer = view.panelModel;
    view.handleStreamCommand(reference, "link");
    await view.waitForForeground();
    const linked = view.streams.getCurrentStreamId()!;
    expect(stream(view, linked).linksPinned).toBe(false);
    view.modules.linksActions.togglePinned();
    expect(stream(view, reference).linksPinned).toBe(true);
    expect(peer.getState().scope.linksPinned).toBe(true);
    view.streams.select(reference);
    view.modules.linksActions.togglePinned();
    expect(stream(view, linked).linksPinned).toBe(false);
  });

  it("duplicates browsing without selections and fixes a copied links reference", async () => {
    const { view, file } = await setup();
    const links = (await view.createStream({ scope: createLinksScope(file.path, "backlinks") }))!;
    view.modules.linksActions.togglePinned();
    expect(view.panelModel.getState().scope.linksPinned).toBe(false);
    view.handleStreamCommand(links, "menu");
    const copyItem = mockState.menuInstances.at(-1)!.items.find(item => item.title === "Duplicate stream")!;
    copyItem.clickHandler!();
    await view.waitForForeground();
    const copy = view.streams.getState().currentStreamId!;
    expect(copy).not.toBe(links); expect(stream(view, copy).linksPinned).toBe(true);
    expect(view.modules.bulk.getSelectedPaths().size).toBe(0);
  });

  it("restores every saved stream, explicit empty leaves and unknown future state safely", async () => {
    const source = await setup(); const first = source.view.streams.getState().currentStreamId!;
    await source.view.createStream({ scope: createFolderScope("", true) });
    source.view.streams.setExpanded(first, false);
    const saved = source.view.getState();
    const { target } = targetLeaf(source);
    await target.setState(saved, { history: false });
    expect(target.getState()).toEqual(saved);
    expect(target.hasLoadedScope()).toBe(true);
    for (const entry of target.streams.getState().streams) target.handleStreamCommand(entry.id, "close");
    const empty = target.getState(); await target.setState(empty, { history: false });
    expect(target.streams.getState().streams).toEqual([]); expect(target.hasLoadedScope()).toBe(true);
    const future = { version: 900, custom: { mustSurvive: true } };
    await target.setState(future, { history: false });
    expect(target.getState()).toEqual(future);
    source.settings.lastFolderPath = "notes";
    const { target: recovery } = targetLeaf(source);
    await target.createRootStream();
    expect(target.getState()).toEqual(future);
    expect(recovery.getCardScopes()).toEqual([createFolderScope("", true)]);
  });

  it("moves only after a usable target exists and does not resurrect the source on restore", async () => {
    const source = await setup(); const id = source.view.streams.getState().currentStreamId!;
    source.view.modules.bulk.toggleBulkMode(); source.view.modules.bulk.bulkSelectAll();
    const anchor = { ref: { kind: "card" as const, path: source.file.path }, offset: 13 };
    source.view.registerReadingPosition({ capture: () => anchor, restore: vi.fn() });
    const { target } = targetLeaf(source);
    expect(await source.view.transferStream(id)).toBe(true);
    expect(source.view.streams.getState().streams).toHaveLength(0);
    expect(target.streams.getState().streams.map(value => value.id)).toEqual([id]);
    expect(target.modules.bulk.getSelectedPaths().has(source.file.path)).toBe(true);
    const restore = vi.fn();
    target.registerReadingPosition({ capture: () => null, restore });
    expect(restore).toHaveBeenCalledWith(anchor, "folder:notes:true");
    await source.view.setState(source.view.getState(), { history: false });
    expect(source.view.streams.getState().streams).toHaveLength(0);
  });

  it("copies to a new pane without carrying selections or a pending source drag", async () => {
    const source = await setup(); const id = source.view.streams.getState().currentStreamId!;
    source.view.modules.bulk.toggleBulkMode(); source.view.modules.bulk.bulkSelectAll();
    source.view.modules.cardDropActions.begin([source.file.path]);
    const anchor = { ref: { kind: "card" as const, path: source.file.path }, offset: 26 };
    source.view.registerReadingPosition({ capture: () => anchor, restore: vi.fn() });
    const { target } = targetLeaf(source);
    expect(await source.view.transferStream(id, true)).toBe(true);
    expect(source.view.streams.getState().streams.some(value => value.id === id)).toBe(true);
    expect(target.streams.getState().currentStreamId).not.toBe(id);
    expect(target.modules.bulk.getSelectedPaths().size).toBe(0);
    const restore = vi.fn();
    target.registerReadingPosition({ capture: () => null, restore });
    expect(restore).toHaveBeenCalledWith(anchor, "folder:notes:true");
    expect(source.view.modules.bulk.getSelectedPaths().has(source.file.path)).toBe(true);
    expect(await source.view.modules.cardDropActions.drop({ kind: "folder", path: "" }, [source.file.path])).toBeNull();
    expect(source.app.fileManager.renameFile).not.toHaveBeenCalled();
  });

  it("retains source context when target creation or reveal fails", async () => {
    const source = await setup(); const id = source.view.streams.getState().currentStreamId!;
    const before = source.view.getState();
    source.plugin.createCardStreamLeaf = vi.fn(async () => { throw new Error("no split"); });
    expect(await source.view.transferStream(id)).toBe(false);
    expect(source.view.getState()).toEqual(before);
    const { leaf } = targetLeaf(source);
    source.app.workspace.revealLeaf.mockRejectedValueOnce(new Error("closed target"));
    expect(await source.view.transferStream(id)).toBe(false);
    expect(source.view.streams.getState().streams.some(value => value.id === id)).toBe(true);
    expect(leaf.detach).toHaveBeenCalled();
    expect(mockState.noticeMessages.length).toBeGreaterThan(0);
  });

  it("keeps missing restored sources and shared nav state isolated between leaves", async () => {
    const source = await setup();
    await source.view.createStream({ scope: createFolderScope("gone", true) });
    expect(source.view.getCardScope()).toEqual(createFolderScope("gone", true));
    expect(source.view.panelModel.getState().scope.emptyStateMessage).toContain("unavailable");
    const { target } = targetLeaf(source);
    await source.view.modules.navLayout.onNavPaneResize(350);
    expect((source.view.getState().navigation as { width: number }).width).toBe(350);
    expect((target.getState().navigation as { width: number }).width).not.toBe(350);
    expect(source.settings.navPaneWidth).not.toBe(350);
    await flushAsyncWork();
  });

  it("keeps a noncurrent publication from replacing shared navigation intent state", async () => {
    const { view } = await setup(); const first = view.streams.getState().currentStreamId!;
    const second = (await view.createStream({ scope: createFolderScope("", true) }))!;
    const shared = view.modules.navLayout;
    const project = vi.spyOn(shared, "project"); project.mockClear();
    const entry = view.streamPanelModel.getState().entries.find(value => value.id === first)!;
    const runtime = (view as unknown as { runtimes: Map<string, { runtime: CardStreamRuntime }> }).runtimes.get(entry.id)!.runtime;
    runtime.refreshNavigationMetadata();
    expect(view.streams.getState().currentStreamId).toBe(second);
    expect(project).not.toHaveBeenCalled();
    const rows = shared.getProjection().rows;
    expect(rows.find(row => row.kind === "folder" && row.folderPath === "")?.semanticState).toBe("current-range");
    expect(project.mock.calls.every(([input]) => input.scope.kind !== "folder" || input.scope.path === "")).toBe(true);
  });

  it("recreates a loading runtime when collapsed and reopened before the old load settles", async () => {
    const { view } = await setup();
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const restore = CardStreamRuntime.prototype.restoreSnapshot;
    const restoring = vi.spyOn(CardStreamRuntime.prototype, "restoreSnapshot").mockImplementationOnce(async function (this: CardStreamRuntime, snapshot) {
      await held; return restore.call(this, snapshot);
    });
    const creating = view.createStream({ scope: createFolderScope("", true) });
    const id = view.streams.getState().currentStreamId!;
    await vi.waitFor(() => expect(restoring).toHaveBeenCalled());
    view.handleStreamCommand(id, "collapse"); view.streams.select(id);
    await view.waitForForeground();
    expect(view.streamPanelModel.getState().entries.find(value => value.id === id)?.panelModel).not.toBeNull();
    expect(view.hasLoadedScope()).toBe(true);
    release(); await creating;
    expect(view.getCardScope()).toEqual(createFolderScope("", true));
  });

  it("saves shared property visibility even when a patch also narrows local filters", async () => {
    const { view, plugin, settings } = await setup();
    const entry = view.streamPanelModel.getState().entries.find(value => value.current)!;
    plugin.saveSettings.mockClear();
    const runtime = (view as unknown as { runtimes: Map<string, { runtime: CardStreamRuntime }> }).runtimes.get(entry.id)!.runtime;
    await runtime.context.saveSettings({ visiblePropertyKeys: ["status"], filter: { tags: ["local"] } });
    expect(plugin.saveSettings).toHaveBeenCalledWith({ visiblePropertyKeys: ["status"] });
    expect(stream(view, entry.id).browse.filter.tags).toEqual(["local"]);
    expect(settings.filter.tags).toEqual([]);
  });

  it("does not reset a visible following links stream's custom arrangement", async () => {
    const { view, app, file } = await setup();
    await view.createStream({ scope: createLinksScope(file.path, "backlinks") });
    view.modules.linksActions.togglePinned();
    await view.modules.arrangementActions.onSortChange({ field: "name", direction: "asc" });
    await view.modules.arrangementActions.setViewMode("tasks");
    const other = createMarkdownFile("notes/other.md"); Object.assign(other, { stat: { ctime: 1, mtime: 1, size: 1 } });
    const resolve = app.vault.getAbstractFileByPath.getMockImplementation();
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => path === other.path ? other : resolve(path));
    view.setSelectedFile(other.path);
    await view.modules.scopeController.waitForIdle();
    expect(view.getCardScope()).toEqual(createLinksScope(other.path, "backlinks"));
    expect(view.panelModel.getState().projection).toMatchObject({ viewMode: "tasks", sortField: "name", sortDirection: "asc" });
  });

  it("excludes staged targets from saved state and cancels duplicate move submissions", async () => {
    const source = await setup(); const id = source.view.streams.getState().currentStreamId!;
    const { target } = targetLeaf(source);
    let release!: () => void;
    source.app.workspace.revealLeaf.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const moving = source.view.transferStream(id);
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    expect((target.getState().streams as unknown[])).toEqual([]);
    expect(source.view.streams.getState().streams.some(value => value.id === id)).toBe(true);
    expect(await source.view.transferStream(id)).toBe(false);
    release(); expect(await moving).toBe(true);
    expect((target.getState().streams as StreamSnapshot[]).map(value => value.id)).toEqual([id]);
  });

  it("aborts a move if the target restores different state while being revealed", async () => {
    const source = await setup(); const id = source.view.streams.getState().currentStreamId!;
    const { target, leaf } = targetLeaf(source);
    let release!: () => void;
    source.app.workspace.revealLeaf.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const moving = source.view.transferStream(id);
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await target.setState({ ...target.getState(), layout: null, streams: [], currentStreamId: null }, { history: false });
    release(); expect(await moving).toBe(false);
    expect(source.view.streams.getState().streams.some(value => value.id === id)).toBe(true);
    expect(leaf.detach).not.toHaveBeenCalled();
    expect((target.getState().streams as unknown[])).toEqual([]);
  });

  it("refreshes folder identities and attachment counts even with no materialized streams", async () => {
    const { view, app, plugin, root, folder, file, settings } = await setup();
    settings.boxes = [createCardBox("Notes", [], { rules: [{ id: "notes-rule", name: "", folder: "notes", includeSubfolders: true, tags: [], properties: [] }] })];
    for (const value of view.streams.getState().streams) view.handleStreamCommand(value.id, "close");
    view.refreshNavState();
    expect(view.modules.boxActions.countBoxCards(settings.boxes[0]!)).toBe(1);
    const other = createFolder("other"), child = createFolder("other/child"); attachChildren(other, [child]); root.children.push(other);
    const subscriber = plugin.subscribeVaultEvents.mock.calls[0][0] as (event: unknown) => void;
    subscriber({ eventType: "create", path: other.path, oldPath: null, isFolder: true, fileKind: null });
    const row = view.modules.navLayout.getProjection().rows.find(value => value.kind === "folder" && value.folderPath === "other")!;
    expect(row).toBeDefined(); await view.modules.navLayout.setExpanded(row, true);
    other.path = "renamed"; child.path = "renamed/child";
    subscriber({ eventType: "rename", path: "renamed", oldPath: "other", isFolder: true, fileKind: null });
    expect((view.getState().navigation as { expandedFolderPaths: string[] }).expandedFolderPaths).toContain("renamed");
    const image = createMarkdownFile("notes/image.png"); Object.assign(image, { stat: { ctime: 1, mtime: 1, size: 1 } }); folder.children.push(image);
    const resolve = app.vault.getAbstractFileByPath.getMockImplementation();
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => path === image.path ? image : resolve(path));
    subscriber({ eventType: "create", path: image.path, oldPath: null, isFolder: false, fileKind: "image" });
    await vi.waitFor(() => expect(view.modules.boxActions.countBoxCards(settings.boxes[0]!)).toBe(2), { timeout: 800 });
    expect(view.getRuntimeDiagnostics().streams?.active).toBe(0);
  });

  it("retains selection and reading position while restored search waits for index readiness", async () => {
    const { view, plugin, file } = await setup(); const id = view.streams.getState().currentStreamId!;
    const ready = { initialized: true, disposed: false, mode: "indexed", status: "ready", lastError: null, health: createSearchHealth() };
    plugin.getSearchSnapshot.mockReturnValue(ready);
    let indexReady = true;
    plugin.getSearchService.mockReturnValue({ query: vi.fn(async () => indexReady
      ? { execution: "indexed-ready", orderedPaths: [file.path], matchCountsByPath: {}, matchFieldsByPath: { [file.path]: ["title"] } }
      : { execution: "indexed-building", orderedPaths: [], matchCountsByPath: {} }) });
    view.modules.search.initializeSnapshotState(); view.modules.search.onQueryChange({ query: "a" });
    view.modules.search.clearDebounce(); await view.modules.search.refreshProjection();
    view.modules.bulk.toggleBulkMode(); view.modules.bulk.bulkSelectAll();
    const anchor = { ref: { kind: "card" as const, path: file.path }, offset: 14 };
    view.registerReadingPosition({ capture: () => anchor, restore: vi.fn() });
    view.handleStreamCommand(id, "collapse");
    indexReady = false;
    plugin.getSearchSnapshot.mockReturnValue({ ...ready, status: "building", health: createSearchHealth({ readiness: "building" }) });
    view.streams.select(id); await view.waitForForeground();
    const restored = vi.fn(); view.registerReadingPosition({ capture: () => null, restore: restored });
    expect(view.panelModel.getState().cards.records).toEqual([]);
    expect(restored).not.toHaveBeenCalled();
    indexReady = true; view.modules.search.onSearchSnapshot(ready as never);
    await vi.waitFor(() => expect(view.panelModel.getState().cards.records).toHaveLength(1));
    expect(view.modules.bulk.getSelectedPaths().has(file.path)).toBe(true);
    expect(restored).toHaveBeenCalledWith(anchor, "folder:notes:true");
  });

  it("opens a navigation source in a new stream from the new-stream gesture", async () => {
    const { view } = await setup(); const first = view.streams.getState().currentStreamId!;
    expect(view.streamPanelModel.getState().navProps.newStreamGesture).toBe(true);
    const root = view.modules.navLayout.getProjection().rows.find(value => value.kind === "folder" && value.folderPath === "")!;
    view.handleNavigationIntent({ type: "activate", rowId: root.id, mode: "new-stream" });
    await view.waitForForeground();
    expect(view.streams.getState().streams.map(value => value.id)[0]).toBe(first);
    expect(view.streams.getState().streams).toHaveLength(2);
    expect(stream(view, first).scope).toEqual(createFolderScope("notes", true));
    expect(view.getCardScope()).toEqual(createFolderScope("", true));
  });

  it.each(["navigation header", "title menu"])("creates a clean root stream from the %s and makes it current", async entry => {
    const { view, settings } = await setup();
    const first = view.streams.getCurrentStreamId()!;
    await view.modules.tagActions.applyTagFilter(["research"], false);
    view.modules.search.onQueryChange({ query: "needle" });
    settings.includeSubfolders = false;

    if (entry === "navigation header") {
      const action = view.streamPanelModel.getState().navProps.createStreamAction as { onClick: () => void };
      action.onClick();
    } else {
      view.handleStreamCommand(first, "menu");
      const item = mockState.menuInstances.at(-1)!.items.find(value => value.title === "New card stream")!;
      expect(item.icon).toBe("columns-2-plus-right");
      item.clickHandler!();
    }
    await view.waitForForeground();

    expect(mockState.suggestModalInstances).toHaveLength(0);
    const current = view.streams.getCurrentStreamId()!;
    expect(view.streams.getState().streams.map(value => value.id)).toEqual([first, current]);
    expect(stream(view, first)).toMatchObject({ scope: createFolderScope("notes", true), query: "needle" });
    expect(stream(view, current)).toMatchObject({ query: "", browse: { filter: { tags: [], properties: [] } } });
    expect(view.getCardScope()).toEqual(createFolderScope("", false));
    expect(view.modules.navLayout.getProjection().rows.find(row => row.kind === "folder" && row.folderPath === "")?.semanticState).toBe("current-range");
  });

  it.each(["en", "zh"] as const)("switches streams and labels the root in %s from one menu", async language => {
    const { view, plugin } = await setup(); const first = view.streams.getState().currentStreamId!;
    plugin.getUiLanguage.mockReturnValue(language);
    plugin.getUiStrings.mockReturnValue(getUiStrings(language));
    const closed = (await view.createStream({ scope: createFolderScope("notes", true) }))!;
    view.handleStreamCommand(closed, "close");
    const second = (await view.createStream({ scope: createFolderScope("", true) }))!;
    view.streams.setExpanded(first, false);
    const labels = getStreamUiStrings(language);
    mockState.menuInstances.length = 0;
    view.handleStreamCommand(second, "menu", { getBoundingClientRect: () => ({ left: 4, bottom: 8 }), ownerDocument: {} } as unknown as HTMLElement);
    const menu = mockState.menuInstances.at(-1)!;
    const items = menu.items.filter(item => item.kind === "item");
    const find = (title: string) => items.find(item => item.title === title)!;
    const rootLabel = getUiStrings(language).toolbar.folderMenu.rootFolder;
    expect(view.streamPanelModel.getState().entries.find(entry => entry.id === second)?.title).toBe(rootLabel);
    expect(items.slice(0, 2).map(item => [item.title, item.checked])).toEqual([[`notes · ${labels.collapsed}`, false], [rootLabel, true]]);
    expect(items.slice(2).map(item => item.title)).toEqual([labels.create, labels.link, language === "zh" ? "复制卡片流" : "Duplicate stream", labels.maximize, labels.collapse,
      labels.moveAt, labels.rename, labels.moveToPane, labels.copyToPane, labels.close]);
    expect(menu.showAtPosition).toHaveBeenCalledWith({ x: 4, y: 8 }, {});
    expect(menu.useNativeMenu).toBe(false);
    expect(menu.dom.classList.add).toHaveBeenCalledWith("fce-stream-menu");
    find(labels.maximize).clickHandler!();
    expect(view.streams.getState()).toMatchObject({ maximizedStreamId: second, visibleIds: [second] });
    items[0].clickHandler!(); await view.waitForForeground();
    expect(view.streams.getState()).toMatchObject({ currentStreamId: first, maximizedStreamId: first });
    expect(view.getRuntimeDiagnostics().streams?.active).toBe(1);
    view.handleStreamCommand(first, "maximize");
    expect(view.streams.getState().visibleIds).toEqual([first, second]);
  });

  it("places a stream below an entire row from the title menu", async () => {
    const { view, plugin } = await setup();
    const first = view.streams.getState().currentStreamId!;
    const second = (await view.createStream({ scope: createFolderScope("", true) }))!;
    const third = (await view.createStream({ scope: createFolderScope("notes", true) }))!;
    for (const [id, title] of [[first, "A"], [second, "B"], [third, "C"]]) view.streams.update(id, { title });
    const anchor = { getBoundingClientRect: () => ({left: 0, bottom: 20}), ownerDocument: {} } as unknown as HTMLElement;
    const labels = getStreamUiStrings(plugin.getUiLanguage());
    const choose = (label: string) => mockState.menuInstances.at(-1)!.items.find(item => item.title === label)!.clickHandler!();
    view.handleStreamCommand(third, "menu", anchor);
    choose(labels.moveAt);
    choose("A + B");
    choose(labels.sides.bottom);
    expect(view.getState().layout).toMatchObject({
      axis: "y", ratio: 0.5, first: {axis: "x", first: {id: first}, second: {id: second}}, second: {id: third},
    });
  });

  it("only widens a hosting sidebar dock when the grid exceeds available space", async () => {
    const { view, app } = await setup();
    const dock = { size: 600, collapsed: false, setSize: vi.fn(function (this: { size: number }, size: number) { this.size = size; }) };
    app.workspace.leftSplit = dock; (view.leaf as unknown as { getRoot: () => unknown }).getRoot = () => dock;
    vi.stubGlobal("innerWidth", 1800);
    const second = (await view.createStream({ scope: createFolderScope("", true) }))!;
    expect(dock.setSize).toHaveBeenLastCalledWith(900);
    view.streams.setSize(1500, 800);
    view.handleStreamCommand(second, "duplicate");
    expect(dock.setSize).toHaveBeenLastCalledWith(1200);
    view.streams.setSize(1800, 800);
    view.handleStreamCommand(second, "duplicate");
    expect(dock.setSize).toHaveBeenLastCalledWith(1400);
    dock.setSize.mockClear(); dock.collapsed = true;
    view.handleStreamCommand(second, "duplicate");
    (view.leaf as unknown as { getRoot: () => unknown }).getRoot = () => ({}); dock.collapsed = false;
    view.handleStreamCommand(second, "duplicate");
    expect(dock.setSize).not.toHaveBeenCalled();
  });
});
