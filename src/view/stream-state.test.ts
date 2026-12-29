import { tileGeometry, tileKey } from "./stream-tiles";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../settings";
import { LeafStreamController, decodeDesktopLeafState, type DesktopLeafStateV1, type LeafNavigationState, type StreamSnapshot } from "./stream-state";

function stream(id: string, lastActive = 0): StreamSnapshot {
  return {
    id, title: null, scope: { kind: "folder", path: id, includeSubfolders: true },
    browse: {
      filter: { tags: ["#a"], properties: [{ key: "project", values: [{ kind: "text", value: "A" }] }] },
      sort: { field: "mtime", direction: "desc" }, group: { dimension: "folder", orderBy: "name", orderDirection: "asc" },
      viewMode: "cards", taskSort: { field: "due", direction: "asc" }, taskGroup: { dimension: "file" },
    },
    query: "", searchFieldScope: "all", searchSort: "relevance", searchOpen: false, linksPinned: false,
    taskFilters: { status: "incomplete", date: { field: "due", preset: "custom", start: "2026-11-01", end: "2026-11-30", weekEnd: 0 } },
    collapsedGroups: { folders: ["group-a"] }, anchor: { ref: { kind: "card", path: `${id}.md`, groupKey: "group-a" }, offset: -4 },
    anchorIndex: 2, desiredExpanded: true, lastActive, width: null,
  };
}
function navigation(): LeafNavigationState {
  return {
    width: 240, collapsed: false, expandedFolderPaths: ["Missing"], expandedTagPaths: ["tag"], expandedPropertyKeys: [],
    sectionCollapsed: { ...DEFAULT_SETTINGS.sectionCollapsed }, query: "find", focusId: "folder:Missing",
  };
}
function persisted(streams = [stream("a")]): DesktopLeafStateV1 {
  return { version: 1, streams, currentStreamId: streams[0]?.id ?? null, maximizedStreamId: null, navigation: navigation() };
}

describe("LeafStreamController", () => {
  it("propagates only linked fields, including nested queries, with one revision per origin edit", () => {
    const controller = new LeafStreamController([stream("a")]);
    controller.addLinked("a", "b");
    controller.addLinked("a", "c");
    expect(controller.getState().streams.map(s => s.id)).toEqual(["a", "c", "b"]);
    const b = controller.getStream("b")!;
    b.browse.viewMode = "tasks";
    b.browse.sort.field = "name";
    b.taskQuery = "today";
    b.taskFilters.status = "completed";
    b.anchorIndex = 37;
    b.searchFieldScope = "title";
    const publish = vi.fn();
    controller.updateBrowsing("b", b, publish);
    controller.setExpanded("b", false);
    expect(publish).not.toHaveBeenCalled();
    const a = controller.getStream("a")!;
    a.scope = { kind: "folder", path: "changed", includeSubfolders: false };
    a.query = "indexed";
    a.browse.filter.tree = { kind: "group", id: "q", operator: "not",
      children: [{ kind: "tag", id: "tag", operator: "has", tag: "archived" }] };
    controller.updateBrowsing("a", a, publish);
    expect(publish).toHaveBeenCalledExactlyOnceWith({ origin: "a", revision: 1, targets: ["c", "b"] });
    expect(controller.getStream("b")).toMatchObject({ scope: a.scope, query: a.query, taskQuery: "today", searchFieldScope: "title",
      browse: { filter: a.browse.filter, viewMode: "tasks", sort: { field: "name" } },
      taskFilters: { status: "completed" }, anchorIndex: 37, desiredExpanded: false });
    a.browse.filter.tree.children.length = 0;
    const c = controller.getStream("c")!;
    expect(c.browse.filter.tree?.children).toHaveLength(1);
    c.browse.filter.tree!.children.length = 0;
    expect(controller.getStream("b")!.browse.filter.tree?.children).toHaveLength(1);
    c.query = "updated";
    controller.updateBrowsing("c", c, publish);
    expect(publish).toHaveBeenLastCalledWith({ origin: "c", revision: 2, targets: ["a", "b"] });
    expect(controller.getStream("a")?.query).toBe("updated");
  });

  it("reopens into a surviving group at its latest query and dissolves singleton groups", () => {
    const controller = new LeafStreamController([stream("a")]);
    controller.addLinked("a", "b");
    controller.addLinked("b", "c");
    controller.remove("a");
    controller.updateBrowsing("b", { ...controller.getStream("b")!, query: "latest" });
    expect(controller.reopen()).toMatchObject({ query: "latest", linkGroupId: controller.getStream("b")!.linkGroupId });
    controller.unlink("b");
    expect(controller.getStream("b")?.linkGroupId).toBeUndefined();
    controller.remove("c");
    expect(controller.getStream("a")?.linkGroupId).toBeUndefined();
    expect(controller.reopen()?.linkGroupId).toBeUndefined();
    expect(controller.getState().streams.map(item => item.query)).toEqual(["latest", "latest", "latest"]);
  });

  it("persists linked groups and local modes in v3 and repairs inconsistent or orphaned groups", () => {
    const controller = new LeafStreamController([stream("a"), stream("unlinked")]);
    controller.addLinked("a", "b");
    controller.setSize(800, 600);
    const b = controller.getStream("b")!;
    b.browse.viewMode = "query";
    b.browse.filter.tree = { id: "query", kind: "group", operator: "or", children: [
      { id: "child", kind: "tag", operator: "has", tag: "work" }] };
    controller.updateBrowsing("b", b);
    const saved = controller.toJSON(navigation());
    expect(saved.version).toBe(3);
    expect(decodeDesktopLeafState(saved, DEFAULT_SETTINGS)).toEqual({ kind: "ready", state: saved });
    saved.streams[0].query = "stale";
    saved.streams[1].query = "current";
    saved.streams[2].linkGroupId = "orphan";
    const decoded = decodeDesktopLeafState(saved, DEFAULT_SETTINGS);
    expect(decoded.kind).toBe("ready");
    if (decoded.kind !== "ready") return;
    expect(decoded.state.streams.map(s => s.query)).toEqual(["current", "current", ""]);
    expect(decoded.state.streams[2].linkGroupId).toBeUndefined();
    expect(decoded.state.streams.map(s => s.browse.viewMode)).toEqual(["cards", "query", "cards"]);
  });

  it.each([1, 2])("migrates v%i task text separately and preserves layout when saved before measurement", version => {
    const task = stream("tasks");
    task.browse.viewMode = "tasks";
    task.query = "local";
    task.width = 300;
    const old = persisted([task, stream("cards")]);
    const layout = new LeafStreamController(old.streams).getState().layout;
    const decoded = decodeDesktopLeafState({ ...old, version, layout }, DEFAULT_SETTINGS);
    expect(decoded.kind).toBe("ready");
    if (decoded.kind !== "ready") return;
    const controller = new LeafStreamController();
    controller.restore(decoded.state);
    const saved = controller.toJSON(navigation());
    expect(saved.version).toBe(3);
    expect(saved.streams[0]).toMatchObject({ query: "", taskQuery: "local" });
    const restored = new LeafStreamController();
    restored.restore(saved);
    controller.setSize(1006, 600);
    restored.setSize(1006, 600);
    const widths = (state: LeafStreamController) => tileGeometry(state.getState().layout, new Set(), 1006, 600)
      .regions.map(region => region.width);
    expect(widths(restored)).toEqual(widths(controller));
  });

  it("keeps every expanded stream visible at any size and maximizes one stream at a time", () => {
    const controller = new LeafStreamController([stream("a", 1), stream("b", 2), stream("c", 3)]);
    controller.setSize(300, 800);
    expect(controller.getState().visibleIds).toEqual(["a", "b", "c"]);
    controller.toggleMaximized("b");
    expect(controller.getState()).toMatchObject({ maximizedStreamId: "b", currentStreamId: "b", visibleIds: ["b"] });
    controller.select("c");
    expect(controller.getState()).toMatchObject({ maximizedStreamId: "c", currentStreamId: "c", visibleIds: ["c"] });
    controller.toggleMaximized("c");
    expect(controller.getState()).toMatchObject({ maximizedStreamId: null, visibleIds: ["a", "b", "c"] });
    controller.toggleMaximized("a");
    controller.add(stream("d"));
    expect(controller.getState()).toMatchObject({ maximizedStreamId: null, currentStreamId: "d" });
    expect(controller.getState().streams.map(value => value.id)).toEqual(["a", "d", "b", "c"]);
    controller.toggleMaximized("d");
    controller.setExpanded("d", false);
    expect(controller.getState()).toMatchObject({ maximizedStreamId: null, currentStreamId: "b", visibleIds: ["a", "b", "c"] });
    controller.toggleMaximized("b");
    controller.remove("b");
    expect(controller.getState()).toMatchObject({ maximizedStreamId: null, currentStreamId: "c", visibleIds: ["a", "c"] });
  });

  it("splits a group across its full width and preserves nested proportions and identities", () => {
    const controller = new LeafStreamController([stream("a")]);
    controller.add(stream("b"));
    const row = controller.getState().layout!;
    controller.add(stream("c"), {target:tileKey(row), side:"bottom"});
    controller.setSize(1000,800);
    const geometry = () => {
      const state = controller.getState();
      return tileGeometry(state.layout, new Set(state.streams.filter(s => !s.desiredExpanded).map(s => s.id)),state.width,state.height);
    };
    const region = (id: string) => geometry().regions.find(r => r.stream === id);
    expect(region("a")).toMatchObject({width:300,height:400});
    expect(region("c")).toMatchObject({x:0,y:400,width:1000,height:400});
    controller.resizeColumn("a", 350);
    expect(region("a")?.width).toBe(350);
    controller.setExpanded("c",false);
    expect(region("c")?.height).toBe(28);
    controller.select("c");
    const saved = controller.toJSON(navigation());
    controller.remove("c"); controller.reopen();
    expect(controller.getState().layout).toEqual(saved.layout);
    controller.place("c",{target:"stream:b",side:"top"});
    expect(region("a")?.height).toBe(800);
    expect(region("b")?.y).toBe(400);
    controller.restore(saved);
    expect(region("c")?.width).toBe(1000);
    expect(decodeDesktopLeafState(saved,DEFAULT_SETTINGS).kind).toBe("ready");
    expect(decodeDesktopLeafState({...saved, layout:row},DEFAULT_SETTINGS).kind).toBe("unsupported");
  });

  it("adds 300 px alongside resized columns and keeps a stacked sibling at its displayed width", () => {
    const controller = new LeafStreamController([stream("a")]);
    controller.setSize(700, 600);
    controller.add(stream("b"));
    const widths = () => {
      const {layout, width, height} = controller.getState();
      return Object.fromEntries(tileGeometry(layout, new Set(), width, height).regions
        .flatMap(region => region.stream ? [[region.stream, region.width]] : []));
    };
    expect(widths()).toEqual({ a: 700, b: 300 });
    const row = controller.getState().layout!;
    controller.add(stream("c"));
    controller.place("c", { target: tileKey(row), side: "bottom" });
    controller.resizeColumn("a", 600);
    expect(widths()).toEqual({ a: 600, b: 300, c: 1000 });
    controller.select("a");
    controller.add(stream("d"));
    expect(widths()).toEqual({ a: 600, b: 300, c: 1000, d: 300 });
    controller.setSize(1100, 600);
    const expected = { a: 600, b: 240, c: 940, d: 300 };
    expect(widths()).toEqual(expected);
    controller.remove("d");
    controller.reopen();
    expect(widths()).toEqual(expected);
    const saved = decodeDesktopLeafState(controller.toJSON(navigation()), DEFAULT_SETTINGS);
    expect(saved.kind).toBe("ready");
    if (saved.kind === "ready") controller.restore(saved.state);
    expect(widths()).toEqual(expected);
  });

  it.each(["a", "b"])("fits the remaining stream after closing %s", id => {
    const controller = new LeafStreamController([stream("a")]);
    controller.setSize(500, 600);
    controller.add(stream("b"));
    controller.setSize(800, 600);
    controller.remove(id);
    for (const width of [270, 200, 650]) {
      controller.setSize(width, 600);
      expect(tileGeometry(controller.getState().layout, new Set(), width, 600).regions[0].width)
        .toBe(Math.max(240, width));
    }
  });

  it("resizes only the rightmost expanded column and scrolls at its minimum", () => {
    const controller = new LeafStreamController([stream("a")]);
    controller.setSize(450, 600);
    controller.add(stream("b"));
    controller.add(stream("c"));
    function widths() {
      const state = controller.getState();
      const collapsed = new Set(state.streams.filter(s => !s.desiredExpanded).map(s => s.id));
      return tileGeometry(state.layout, collapsed, state.width, 600).regions.filter(r => r.stream).map(r => r.width);
    }
    controller.setSize(1200, 600);
    expect(widths()).toEqual([450, 300, 450]);
    const saved = controller.toJSON(navigation());
    controller.setSize(1050, 600);
    expect(widths()).toEqual([450, 300, 300]);
    controller.setSize(1010, 600);
    expect(widths()).toEqual([450, 300, 260]);
    controller.setSize(700, 600);
    expect(widths()).toEqual([450, 300, 240]);
    controller.setSize(1030, 600);
    expect(widths()).toEqual([450, 300, 280]);
    controller.setSize(800, 600);
    controller.restore(saved);
    expect(widths()).toEqual([450, 300, 300]);
    controller.resizeColumn("a", 510);
    expect(widths()).toEqual([510, 300, 300]);
    controller.setSize(1200, 600);
    expect(widths()).toEqual([510, 300, 390]);
    controller.setExpanded("c", false);
    expect(widths()).toEqual([510, 662, 28]);
    controller.setSize(700, 600);
    expect(widths()).toEqual([510, 240, 28]);
    controller.setSize(828, 600);
    expect(widths()).toEqual([510, 290, 28]);
  });

  it("recovers previously dragged V2 proportions before assigning viewport surplus", () => {
    const controller = new LeafStreamController();
    controller.restore({ ...persisted([stream("a"), stream("b")]), version: 2,
      layout: { kind: "split", id: "old", axis: "x", ratio: 0.4,
        first: { kind: "stream", id: "a", preferredWidth: 500 },
        second: { kind: "stream", id: "b", preferredWidth: 300 } } });
    controller.setSize(1000, 600);
    expect(controller.getState().layout).toMatchObject({
      first: { preferredWidth: 320 }, second: { preferredWidth: 480 },
    });
    const saved = controller.toJSON(navigation());
    const restored = new LeafStreamController();
    const decoded = decodeDesktopLeafState(saved, DEFAULT_SETTINGS);
    expect(decoded.kind).toBe("ready");
    if (decoded.kind === "ready") restored.restore(decoded.state);
    restored.setSize(700, 600);
    expect(restored.getState().layout).toEqual(controller.getState().layout);
  });

  it("migrates v1 proportions at the first measurement and retains the resulting column widths", () => {
    const controller = new LeafStreamController();
    controller.restore(persisted([{...stream("a"),width:300},stream("b")]));
    controller.setSize(1006,600);
    expect(controller.getState().layout).toMatchObject({axis:"x",first:{preferredWidth:302}});
    controller.setSize(1506,600);
    expect(controller.getState().layout).toMatchObject({first:{preferredWidth:302}});
  });

  it("uses the next effective tile then the previous tile when collapsing or closing current", () => {
    const controller = new LeafStreamController([stream("a"), stream("b"), stream("c"), stream("d")]);
    controller.select("b");
    controller.setExpanded("b", false);
    expect(controller.getState().currentStreamId).toBe("c");
    controller.remove("c");
    expect(controller.getState().currentStreamId).toBe("d");
    controller.setExpanded("d", false);
    expect(controller.getState().currentStreamId).toBe("a");
    controller.setExpanded("a", false);
    expect(controller.getState().currentStreamId).toBeNull();
    expect(controller.getState().visibleIds).toEqual([]);
    controller.setSize(5000, 5000);
    expect(controller.getState().visibleIds).toEqual([]);
  });

  it("adds after current with no stream cap and moves streams by index", () => {
    const controller = new LeafStreamController([stream("a"), stream("b"), stream("c")]);
    controller.select("b");
    controller.add(stream("d"));
    expect(controller.getState().streams.map(value => value.id)).toEqual(["a", "b", "d", "c"]);
    expect(controller.getState().currentStreamId).toBe("d");
    for (let index = 0; index < 20; index++) controller.add(stream(`extra-${index}`));
    expect(controller.getState().streams).toHaveLength(24);
    controller.reorder("extra-19", -1);
    expect(controller.getState().streams[controller.getState().streams.findIndex(value => value.id === "extra-18") - 1].id).toBe("extra-19");
    controller.move("a", 99);
    expect(controller.getState().streams.at(-1)!.id).toBe("a");
    controller.move("a", 0);
    expect(controller.getState().streams[0].id).toBe("a");
  });

  it("isolates input, public state, update payloads, closed snapshots and serialization", () => {
    const input = stream("a");
    const controller = new LeafStreamController([input]);
    input.browse.filter.tags.push("#external");
    const state = controller.getState();
    state.streams[0].browse.filter.properties[0].values[0] = { kind: "text", value: "changed" };
    state.streams[0].taskFilters.date!.start = "bad";
    state.streams[0].collapsedGroups.folders.push("changed");
    state.streams[0].anchor!.ref = { kind: "group", key: "changed" };
    const browse = stream("b").browse;
    controller.update("a", { browse });
    browse.filter.tags.push("#other");
    expect(controller.getState().streams[0]).toEqual(stream("a"));
    const nav = navigation();
    const serialized = controller.toJSON(nav);
    nav.expandedFolderPaths.push("external");
    serialized.streams[0].browse.group.dimension = "none";
    serialized.navigation.sectionCollapsed.folders = true;
    expect(controller.toJSON(navigation()).streams[0].browse.group.dimension).toBe("folder");
    const removed = controller.remove("a")!;
    removed.browse.filter.tags.push("#external");
    expect(controller.reopen()!.browse.filter.tags).toEqual(["#a"]);
  });

  it("notifies immediately, suppresses equal updates, and unsubscribes", () => {
    const controller = new LeafStreamController([stream("a")]);
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    controller.update("a", { browse: stream("a").browse });
    controller.update("a", { query: "" });
    controller.select("a");
    controller.setExpanded("a", true);
    controller.setSize(0, 0);
    controller.resizeSplit("missing", Number.NaN);
    controller.move("a", 0);
    controller.reorder("a", -1);
    expect(listener).toHaveBeenCalledTimes(1);
    controller.update("a", { query: "search" });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(controller.getState().revision).toBe(1);
    unsubscribe();
    controller.update("a", { query: "next" });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("retains ten recent closes, reopens in reverse close order and preserves positions", () => {
    const controller = new LeafStreamController([stream("a"), stream("b"), stream("c")]);
    controller.remove("b");
    controller.remove("a");
    controller.reopen();
    controller.reopen();
    expect(controller.getState().streams.map(value => value.id)).toEqual(["a", "b", "c"]);
    expect(controller.getState().currentStreamId).toBe("b");
    const many = new LeafStreamController(Array.from({ length: 12 }, (_, index) => stream(`${index}`)));
    for (let index = 0; index < 12; index++) many.remove(`${index}`);
    expect(many.getState().recentlyClosedCount).toBe(10);
    for (let index = 11; index >= 2; index--) expect(many.reopen()!.id).toBe(`${index}`);
    expect(many.reopen()).toBeUndefined();
    expect(many.getState().streams).toHaveLength(10);
  });

  it("does not remember transfer removal and gives reopened colliding IDs distinct identities", () => {
    const controller = new LeafStreamController([stream("a"), stream("b")]);
    expect(controller.remove("a", false)?.id).toBe("a");
    expect(controller.getState().recentlyClosedCount).toBe(0);
    expect(controller.reopen()).toBeUndefined();
    controller.remove("b");
    controller.add(stream("b"));
    expect(controller.reopen()?.id).toBe("b-1");
    expect(controller.getState().streams.map(value => value.id)).toEqual(["b", "b-1"]);
  });

  it("atomically rewrites live and recently closed sources and anchors without changing identities", () => {
    const controller = new LeafStreamController([stream("a"), stream("b"), stream("c")]);
    controller.remove("b");
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.mapSnapshots(snapshot => ({
      ...snapshot,
      id: "replacement-id",
      scope: snapshot.scope.kind === "folder" ? { ...snapshot.scope, path: `renamed/${snapshot.scope.path}` } : snapshot.scope,
      anchor: snapshot.anchor?.ref.kind === "card"
        ? { ...snapshot.anchor, ref: { ...snapshot.anchor.ref, path: `renamed/${snapshot.anchor.ref.path}` } }
        : snapshot.anchor,
    }));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(controller.getState().streams.map(value => value.id)).toEqual(["a", "c"]);
    expect(controller.getState().currentStreamId).toBe("a");
    expect(controller.getState().streams[0].scope).toEqual({ kind: "folder", path: "renamed/a", includeSubfolders: true });
    controller.mapSnapshots(snapshot => snapshot);
    expect(listener).toHaveBeenCalledTimes(2);
    const reopened = controller.reopen()!;
    expect(reopened.id).toBe("b");
    expect(reopened.scope).toEqual({ kind: "folder", path: "renamed/b", includeSubfolders: true });
    expect(reopened.anchor).toEqual({ ref: { kind: "card", path: "renamed/b.md", groupKey: "group-a" }, offset: -4 });
    expect(controller.getState().streams.map(value => value.id)).toEqual(["a", "b", "c"]);
  });

  it("leaves all snapshots untouched when an atomic rewrite fails", () => {
    const controller = new LeafStreamController([stream("a"), stream("b")]);
    controller.remove("b");
    const before = controller.getState();
    expect(() => controller.mapSnapshots(snapshot => {
      snapshot.query = "changed";
      if (snapshot.id === "b") throw new Error("rewrite failed");
      return snapshot;
    })).toThrow("rewrite failed");
    expect(controller.getState()).toEqual(before);
    expect(controller.reopen()!.query).toBe("");
  });

  it("restores deep state, clears recent closes, and keeps MRU monotonic across restores", () => {
    const controller = new LeafStreamController([stream("a", 100)]);
    controller.remove("a");
    const saved = persisted([stream("x", 5), stream("y", 10)]);
    saved.maximizedStreamId = "y";
    controller.restore(saved);
    saved.streams[0].browse.filter.tags.push("external");
    controller.select("y");
    expect(controller.getState().streams.find(value => value.id === "y")!.lastActive).toBeGreaterThan(100);
    expect(controller.getState().streams[0].browse.filter.tags).toEqual(["#a"]);
    expect(controller.getState().recentlyClosedCount).toBe(0);
    expect(controller.getState().maximizedStreamId).toBe("y");
  });
});

describe("decodeDesktopLeafState", () => {
  it("recognizes legacy state, retains valid empty leaves and preserves unknown version raw state", () => {
    expect(decodeDesktopLeafState(undefined, DEFAULT_SETTINGS)).toEqual({ kind: "legacy" });
    expect(decodeDesktopLeafState({}, DEFAULT_SETTINGS)).toEqual({ kind: "legacy" });
    expect(decodeDesktopLeafState(persisted([]), DEFAULT_SETTINGS)).toEqual({ kind: "ready", state: persisted([]) });
    const future = { version: 23, futureStreams: [{ source: "unknown" }] };
    const decoded = decodeDesktopLeafState(future, DEFAULT_SETTINGS);
    expect(decoded).toEqual({ kind: "unsupported", raw: future });
    if (decoded.kind === "unsupported") expect(decoded.raw).toBe(future);
  });

  it("round-trips all scope kinds without requiring folders, boxes or notes to exist", () => {
    const snapshots = [stream("folder"), stream("box"), stream("links")];
    snapshots[0].scope = { kind: "folder", path: "Missing/Folder", includeSubfolders: false };
    snapshots[1].scope = { kind: "box", boxId: "deleted-box" };
    snapshots[2].scope = { kind: "links", notePath: "Deleted.md", direction: "outgoing" };
    const input = persisted(snapshots);
    const decoded = decodeDesktopLeafState(input, DEFAULT_SETTINGS);
    expect(decoded).toEqual({ kind: "ready", state: input });
    if (decoded.kind === "ready") {
      decoded.state.streams[0].browse.filter.properties[0].values.push({ kind: "missing" });
      expect(input.streams[0].browse.filter.properties[0].values).toHaveLength(1);
    }
  });

  it.each([
    { version: 1 },
    { ...persisted(), streams: [{ ...stream("a"), scope: { kind: "folder" } }] },
    { ...persisted(), streams: [{ ...stream("a"), scope: { kind: "unknown" } }] },
    { ...persisted(), streams: [{ ...stream("a"), browse: null }] },
    { ...persisted(), streams: [stream("same"), stream("same")], currentStreamId: "same" },
    { ...persisted(), currentStreamId: "missing" },
    { ...persisted(), streams: [null] },
    { ...persisted(), streams: "invalid" },
  ])("rejects malformed v1 without replacing it with a vault root: %j", input => {
    expect(decodeDesktopLeafState(input, DEFAULT_SETTINGS)).toEqual({ kind: "unsupported", raw: input });
  });

  it("sanitizes bounded serializable fields and strips unrelated settings or cache data", () => {
    const input = persisted() as unknown as Record<string, unknown>;
    const snapshot = (input.streams as Record<string, unknown>[])[0];
    snapshot.width = Number.NaN;
    snapshot.anchor = { ref: { kind: "card-index", index: -1 }, offset: 3 };
    snapshot.anchorIndex = -50;
    snapshot.collapsedGroups = { good: ["a", 3, "b"] };
    snapshot.settings = DEFAULT_SETTINGS;
    snapshot.cache = { large: true };
    snapshot.taskFilters = { status: "unknown", date: { field: "due", preset: "custom", start: "invalid", end: "invalid", weekEnd: 99 } };
    const browse = snapshot.browse as Record<string, unknown>;
    browse.filter = { tags: ["#a", 3, ""], properties: [{ key: " Project ", values: [{ kind: "number", value: Infinity }, { kind: "text", value: "A" }] }] };
    browse.group = { dimension: "ctime", timeGranularity: "invalid" };
    input.navigation = { ...navigation(), width: Infinity, expandedFolderPaths: ["Missing", "Missing", 4] };
    const decoded = decodeDesktopLeafState(input, DEFAULT_SETTINGS);
    expect(decoded.kind).toBe("ready");
    if (decoded.kind !== "ready") return;
    const result = decoded.state.streams[0];
    expect(result.width).toBeNull();
    expect(result.anchor).toBeNull();
    expect(result.anchorIndex).toBe(0);
    expect(result.collapsedGroups).toEqual({ good: ["a", "b"] });
    expect(result.browse.filter).toEqual({ tags: ["#a"], properties: [{ key: "project", values: [{ kind: "text", value: "A" }] }] });
    expect(result.browse.group).toEqual({ dimension: "ctime", timeGranularity: "day", orderBy: "default", orderDirection: "asc" });
    expect(result.taskFilters).toEqual({ status: "all", date: null });
    expect(result).not.toHaveProperty("settings");
    expect(result).not.toHaveProperty("cache");
    expect(decoded.state.navigation.width).toBe(DEFAULT_SETTINGS.navPaneWidth);
    expect(decoded.state.navigation.expandedFolderPaths).toEqual(["Missing"]);
  });

  it("ignores earlier arrangement fields, clamps saved widths and keeps a maximized stream expanded", () => {
    const input = { ...persisted([stream("a"), stream("b")]), direction: "vertical", maximizedStreamId: "b" } as Record<string, unknown>;
    const streams = input.streams as Record<string, unknown>[];
    Object.assign(streams[0], { widthWeight: 3, width: 12 });
    Object.assign(streams[1], { width: "wide", desiredExpanded: false });
    const decoded = decodeDesktopLeafState(input, DEFAULT_SETTINGS);
    expect(decoded.kind).toBe("ready");
    if (decoded.kind !== "ready") return;
    expect(decoded.state).not.toHaveProperty("direction");
    expect(decoded.state.maximizedStreamId).toBe("b");
    expect(decoded.state.streams.map(value => [value.width, value.desiredExpanded])).toEqual([[240, true], [null, true]]);
    expect(decoded.state.streams[0]).not.toHaveProperty("widthWeight");
    const unknown = decodeDesktopLeafState({ ...persisted(), maximizedStreamId: "missing" }, DEFAULT_SETTINGS);
    expect(unknown.kind === "ready" && unknown.state.maximizedStreamId).toBeNull();
  });
});
