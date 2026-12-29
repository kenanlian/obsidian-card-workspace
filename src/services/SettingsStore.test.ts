import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SettingsStore,
  serializeSettings,
  splitFlatPatch,
  type SettingsCompatibilityStatus,
} from "./SettingsStore";
import {
  DEFAULT_SETTINGS,
  migrateSettings,
  SETTINGS_SCHEMA_VERSION,
  type PartialPluginSettings,
  type PluginSettings,
} from "../settings";
import { DEFAULT_GROUP_SPEC } from "../card-grouping-settings";
import {
  SETTINGS_LAYER_BY_KEY,
  UnknownSettingsKeyError,
  UnsupportedSettingsSchemaError,
} from "../settings-schema";

interface SaveHarness {
  store: SettingsStore;
  save: ReturnType<typeof vi.fn<(data: unknown) => Promise<void>>>;
  documents: unknown[];
  inFlight: { current: number; max: number };
  hangFirstSave: () => void;
  releaseFirstSave: () => void;
  failFirstSave: (error: Error) => void;
}

function createStore(options?: {
  load?: () => Promise<unknown>;
  hangFirst?: boolean;
}): SaveHarness {
  const documents: unknown[] = [];
  const inFlight = { current: 0, max: 0 };
  let firstSaveRelease: (() => void) | null = null;
  let firstSaveReject: ((reason: unknown) => void) | null = null;
  let hangFirst = options?.hangFirst ?? false;

  const save = vi.fn(async (data: unknown) => {
    inFlight.current += 1;
    inFlight.max = Math.max(inFlight.max, inFlight.current);
    documents.push(structuredClone(data));
    try {
      if (hangFirst) {
        hangFirst = false;
        await new Promise<void>((resolve, reject) => {
          firstSaveRelease = resolve;
          firstSaveReject = reject;
        });
      }
    } finally {
      inFlight.current -= 1;
    }
  });

  const store = new SettingsStore({
    load: options?.load ?? (async () => ({})),
    save,
  });

  return {
    store,
    save,
    documents,
    inFlight,
    hangFirstSave: () => {
      hangFirst = true;
    },
    releaseFirstSave: () => {
      firstSaveRelease?.();
    },
    failFirstSave: (error: Error) => {
      firstSaveReject?.(error);
    },
  };
}

function persistedRevision(store: SettingsStore): number {
  return (store as unknown as { persistedRevision: number }).persistedRevision;
}

function storeRevision(store: SettingsStore): number {
  return (store as unknown as { revision: number }).revision;
}

function storeMemory(store: SettingsStore): PluginSettings {
  return (store as unknown as { memory: PluginSettings }).memory;
}

describe("SettingsStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not write during init", async () => {
    const { store, save } = createStore({
      load: async () => ({ lastFolderPath: "notes", previewLines: 6 }),
    });

    await store.init();

    expect(save).not.toHaveBeenCalled();
    expect(store.getFlat()).toMatchObject({ lastFolderPath: "notes", previewLines: 6 });
  });

  it("persists the independent snippet limit immediately and requests rehydration", async () => {
    const { store, save, documents } = createStore({ load: async () => ({ previewLines: 3 }) });
    await store.init();
    expect(store.getFlat().searchPreviewSnippetCount).toBe(2);
    const pending = store.updateFlat({ searchPreviewSnippetCount: 5 });
    expect(store.getFlat().searchPreviewSnippetCount).toBe(5);
    expect(await pending).toBe("rehydrate");
    expect(save).toHaveBeenCalledOnce();
    expect(documents[0]).toMatchObject({
      schemaVersion: 3, preferences: { previewLines: 3, searchPreviewSnippetCount: 5 },
    });
    expect(migrateSettings(documents[0]).searchPreviewSnippetCount).toBe(5);
    expect(await store.updateFlat({ searchPreviewSnippetCount: 9 })).toBeNull();
    expect(save).toHaveBeenCalledOnce();
  });

  it("defaults and persists hover preview dimensions without reloading cards", async () => {
    const { store, documents } = createStore({ load: async () => ({ previewLines: 3 }) });
    await store.init();
    expect(store.getFlat()).toMatchObject({ hoverPreviewWidth: 600, hoverPreviewHeight: 400 });
    expect(await store.updateFlat({ hoverPreviewWidth: 800, hoverPreviewHeight: 600 })).toBe("patch");
    expect(documents[0]).toMatchObject({
      schemaVersion: 3, preferences: { hoverPreviewWidth: 800, hoverPreviewHeight: 600 },
    });
    const restored = createStore({ load: async () => documents[0] }).store;
    await restored.init();
    expect(restored.getFlat()).toMatchObject({ hoverPreviewWidth: 800, hoverPreviewHeight: 600 });
  });

  it("persists section drag insertion immediately as a preference with patch intent", async () => {
    const { store, save, documents } = createStore({
      load: async () => ({ schemaVersion: 2, preferences: { dragInsertAction: "embed" } }),
    });
    await store.init();
    expect(store.getFlat().enableHeadingDragInsert).toBe(false);
    const result = await store.updatePreferences({ enableHeadingDragInsert: true });
    expect(result).toBe("patch");
    expect(save).toHaveBeenCalledTimes(1);
    expect(documents[0]).toMatchObject({
      schemaVersion: 3,
      preferences: { enableHeadingDragInsert: true, dragInsertAction: "embed" },
    });
    expect(migrateSettings(documents[0]).enableHeadingDragInsert).toBe(true);
  });

  it("loads a v3 three-layer document without writing", async () => {
    const { store, save } = createStore({
      load: async () => ({
        schemaVersion: SETTINGS_SCHEMA_VERSION,
        preferences: { previewLines: 7, showNavItemCounts: true },
        workspace: { lastFolderPath: "notes", filterTags: ["work"], activeBoxId: "box-1" },
        userData: {
          boxes: [{ id: "box-1", name: "Inbox" }],
          pinnedPaths: ["a.md"],
        },
      }),
    });

    await store.init();

    expect(save).not.toHaveBeenCalled();
    expect(store.getFlat()).toMatchObject({
      previewLines: 7,
      showNavItemCounts: true,
      lastFolderPath: "notes",
      filter: { tags: ["work"] },
      pinnedPaths: ["a.md"],
      activeBoxId: "box-1",
    });
  });

  it("applyLaunchOverride clears activeBoxId without writing", async () => {
    const { store, save } = createStore({
      load: async () => ({
        schemaVersion: SETTINGS_SCHEMA_VERSION,
        workspace: { activeBoxId: "box-1", filterTags: ["temporary"] },
        userData: { boxes: [{ id: "box-1", name: "Inbox" }] },
      }),
    });

    await store.init();
    expect(store.getFlat().activeBoxId).toBe("box-1");

    store.applyLaunchOverride();

    expect(store.getFlat().activeBoxId).toBeNull();
    expect(store.getFlat().filter).toEqual({tags: [], properties: []});
    expect(save).not.toHaveBeenCalled();
  });

  it("returns a fresh normalized copy on every getFlat read", async () => {
    const { store } = createStore();
    await store.init();

    const first = store.getFlat();
    const second = store.getFlat();
    expect(first.filter.tags).not.toBe(second.filter.tags);
    expect(first.pinnedPaths).not.toBe(second.pinnedPaths);
    expect(first.boxes).not.toBe(second.boxes);
  });

  it("updates getFlat on the same tick, before persist resolves", async () => {
    const { store } = createStore();
    await store.init();

    const pending = store.updatePreferences({ previewLines: 7 });
    expect(store.getFlat().previewLines).toBe(7);
    await pending;
  });

  it("serializes interleaved preferences and workspace writes as the latest v3 document", async () => {
    const { store, save, documents } = createStore();
    await store.init();

    const preferencesWrite = store.updatePreferences({ previewLines: 6 });
    const workspaceWrite = store.updateWorkspace({ lastFolderPath: "notes" });
    await preferencesWrite;
    await vi.advanceTimersByTimeAsync(300);
    await workspaceWrite;

    expect(save.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(documents.at(-1)).toEqual(serializeSettings(store.getFlat()));
    expect(documents.at(-1)).toMatchObject({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      preferences: { previewLines: 6 },
      workspace: { lastFolderPath: "notes" },
    });
    expect(documents.at(-1)).not.toHaveProperty("previewLines");
    expect(documents.at(-1)).not.toHaveProperty("lastFolderPath");
  });

  it("issues exactly one follow-up write when a second update lands during an in-flight save", async () => {
    vi.useRealTimers();
    const { store, save, inFlight, releaseFirstSave } = createStore({ hangFirst: true });
    await store.init();

    const first = store.updatePreferences({ previewLines: 4 });
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);

    const second = store.updatePreferences({ previewLines: 6 });
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);
    expect(inFlight.current).toBe(1);

    releaseFirstSave();
    await Promise.all([first, second]);

    expect(save).toHaveBeenCalledTimes(2);
    expect(inFlight.max).toBe(1);
    expect(save.mock.calls[1]?.[0]).toEqual(serializeSettings(store.getFlat()));
    expect(save.mock.calls[1]?.[0]).toMatchObject({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      preferences: { previewLines: 6 },
    });
  });

  it("never overlaps save() calls", async () => {
    vi.useRealTimers();
    const { store, inFlight } = createStore();
    await store.init();

    await Promise.all([
      store.updatePreferences({ previewLines: 3 }),
      store.updatePreferences({ previewLines: 4 }),
      store.updateUserData({ pinnedPaths: ["a.md"] }),
      store.updatePreferences({ showNavItemCounts: true }),
    ]);

    expect(inFlight.max).toBe(1);
    expect(inFlight.current).toBe(0);
  });

  it("flushes workspace writes before the 300ms debounce expires", async () => {
    const { store, save } = createStore();
    await store.init();

    const pending = store.updateWorkspace({ lastFolderPath: "inbox", navPaneWidth: 200 });
    expect(save).not.toHaveBeenCalled();

    await store.flushPendingWrites();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toEqual(serializeSettings(store.getFlat()));
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      workspace: { lastFolderPath: "inbox", navPaneWidth: 200 },
    });
    await pending;

    await vi.advanceTimersByTimeAsync(300);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("coalesces normalized expansion updates through the workspace debounce", async () => {
    const { store, save } = createStore();
    await store.init();

    const folders = store.updateWorkspace({ expandedFolderPaths: ["B", "A", "A"] });
    const tags = store.updateWorkspace({ expandedTagPaths: ["#Work / AI", "personal"] });
    expect(store.getFlat()).toMatchObject({
      expandedFolderPaths: ["A", "B"],
      expandedTagPaths: ["personal", "work/ai"],
    });
    expect(save).not.toHaveBeenCalled();

    await store.flushPendingWrites();
    await Promise.all([folders, tags]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      workspace: {
        expandedFolderPaths: ["A", "B"],
        expandedTagPaths: ["personal", "work/ai"],
      },
    });
  });

  it("keeps dirty memory and retries after a failed save", async () => {
    const save = vi.fn()
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValue(undefined);
    const store = new SettingsStore({
      load: async () => ({}),
      save,
    });
    await store.init();

    await expect(store.updatePreferences({ previewLines: 8 })).rejects.toThrow("disk full");
    expect(persistedRevision(store)).toBe(0);
    expect(store.getFlat().previewLines).toBe(8);

    await store.updatePreferences({ showNavItemCounts: true });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[0]).toEqual(serializeSettings(store.getFlat()));
    expect(save.mock.calls[1]?.[0]).toMatchObject({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      preferences: { previewLines: 8, showNavItemCounts: true },
    });
    expect(persistedRevision(store)).toBeGreaterThan(0);
    expect(store.getFlat()).toMatchObject({
      previewLines: 8,
      showNavItemCounts: true,
    });
  });

  it("rejects every waiting caller when an in-flight save fails", async () => {
    vi.useRealTimers();
    const { store, save, inFlight, failFirstSave } = createStore({ hangFirst: true });
    await store.init();

    const first = store.updatePreferences({ previewLines: 4 });
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);

    const second = store.updateUserData({ pinnedPaths: ["a.md"] });
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);
    expect(inFlight.current).toBe(1);

    failFirstSave(new Error("disk full"));
    await expect(first).rejects.toThrow("disk full");
    await expect(second).rejects.toThrow("disk full");

    expect(persistedRevision(store)).toBe(0);
    expect(store.getFlat()).toMatchObject({
      previewLines: 4,
      pinnedPaths: ["a.md"],
    });
    expect(inFlight.max).toBe(1);

    await store.updatePreferences({ showNavItemCounts: true });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[0]).toEqual(serializeSettings(store.getFlat()));
    expect(save.mock.calls[1]?.[0]).toMatchObject({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      preferences: { previewLines: 4, showNavItemCounts: true },
      userData: { pinnedPaths: ["a.md"] },
    });
    expect(inFlight.max).toBe(1);
    expect(persistedRevision(store)).toBeGreaterThan(0);
  });

  it("invalidates getFlat identity after every updateXxx", async () => {
    const { store } = createStore();
    await store.init();
    const before = store.getFlat();

    const pending = store.updateUserData({ pinnedPaths: ["note.md"] });
    const after = store.getFlat();
    expect(after.pinnedPaths).not.toBe(before.pinnedPaths);
    expect(after.pinnedPaths).toEqual(["note.md"]);
    await pending;
  });

  it("places sectionCollapsed on the workspace layer and merges a single-section patch", async () => {
    const { store, documents } = createStore();
    await store.init();

    const split = splitFlatPatch({ sectionCollapsed: { folders: false } });
    expect(split.workspace.sectionCollapsed).toEqual({ folders: false });
    expect(split.preferences).not.toHaveProperty("sectionCollapsed");
    expect(split.userData).not.toHaveProperty("sectionCollapsed");

    const allCollapsed = store.updateWorkspace({
      sectionCollapsed: { favorites: true, folders: true, tags: true, properties: true, boxes: true },
    });
    await store.flushPendingWrites();
    await allCollapsed;

    const pending = store.updateWorkspace({ sectionCollapsed: { folders: false } });
    await store.flushPendingWrites();
    await pending;

    const persisted = documents.at(-1) as {
      preferences: Record<string, unknown>;
      workspace: { sectionCollapsed: Record<string, boolean> };
    };
    expect(persisted.preferences).not.toHaveProperty("sectionCollapsed");
    expect(persisted.workspace.sectionCollapsed).toEqual({
      favorites: true, folders: false, tags: true, properties: true, boxes: true, templates: false, links: false,
    });
    expect(store.getFlat().sectionCollapsed).toEqual({
      favorites: true, folders: false, tags: true, properties: true, boxes: true, templates: false, links: false,
    });
  });

  it("places navSectionOrder on the preferences layer without moving sectionCollapsed", async () => {
    const { store, documents } = createStore();
    await store.init();

    const order: PluginSettings["navSectionOrder"] = ["boxes", "favorites", "folders", "tags"];
    const normalizedOrder: PluginSettings["navSectionOrder"] = [
      "properties", "boxes", "favorites", "folders", "tags", "links", "templates",
    ];
    const split = splitFlatPatch({ navSectionOrder: order });
    expect(split.preferences.navSectionOrder).toEqual(order);
    expect(split.workspace).not.toHaveProperty("navSectionOrder");
    expect(split.userData).not.toHaveProperty("navSectionOrder");

    const prefsWrite = store.updatePreferences({ navSectionOrder: order });
    const workspaceWrite = store.updateWorkspace({
      sectionCollapsed: { favorites: true, folders: false, tags: true, properties: false, boxes: false },
    });
    await store.flushPendingWrites();
    await prefsWrite;
    await workspaceWrite;

    const persisted = documents.at(-1) as {
      preferences: Record<string, unknown>;
      workspace: Record<string, unknown>;
    };
    expect(persisted.preferences.navSectionOrder).toEqual(normalizedOrder);
    expect(persisted).not.toHaveProperty("navSectionOrder");
    expect(persisted.workspace).not.toHaveProperty("navSectionOrder");
    expect(persisted.workspace.sectionCollapsed).toEqual({
      favorites: true, folders: false, tags: true, properties: false, boxes: false, templates: false, links: false,
    });
    expect(persisted.preferences).not.toHaveProperty("sectionCollapsed");
  });

  it("places group on the preferences layer and writes it without the workspace debounce", async () => {
    const { store, documents, save } = createStore();
    await store.init();

    const group: PluginSettings["group"] = {
      dimension: "tag",
      orderBy: "count",
      orderDirection: "desc",
    };
    const split = splitFlatPatch({ group });
    expect(split.preferences.group).toEqual(group);
    expect(split.workspace).not.toHaveProperty("group");
    expect(split.userData).not.toHaveProperty("group");

    const pending = store.updatePreferences({ group });
    await Promise.resolve();
    // Preferences bypass the 300ms workspace debounce, matching `sort`.
    expect(save).toHaveBeenCalledTimes(1);
    await pending;

    const persisted = documents.at(-1) as {
      preferences: Record<string, unknown>;
      workspace: Record<string, unknown>;
      userData: Record<string, unknown>;
    };
    expect(persisted.preferences.group).toEqual(group);
    expect(persisted).not.toHaveProperty("group");
    expect(persisted.workspace).not.toHaveProperty("group");
    expect(persisted.userData).not.toHaveProperty("group");
    expect(store.getFlat().group).toEqual(group);
  });
});

describe("SettingsStore — property settings", () => {
  const openClause = {
    key: "status",
    values: [{ kind: "text" as const, value: "open" }],
  };

  it("splits property fields across preferences and workspace without nesting workspace.filter", () => {
    const split = splitFlatPatch({
      visiblePropertyKeys: ["status"],
      expandedPropertyKeys: ["status"],
      filter: { tags: ["work"], properties: [openClause] },
    });
    expect(split.preferences.visiblePropertyKeys).toEqual(["status"]);
    expect(split.workspace.expandedPropertyKeys).toEqual(["status"]);
    expect(split.workspace.filterTags).toEqual(["work"]);
    expect(split.workspace.filterProperties).toEqual([openClause]);
    expect(split.workspace).not.toHaveProperty("filter");
    expect(split.userData).toEqual({});
  });

  it("keeps the other filter arm when a workspace patch touches only one side", async () => {
    const { store } = createStore();
    await store.init();
    await store.updateFlat({
      visiblePropertyKeys: ["status"],
      filter: { tags: ["work"], properties: [openClause] },
    });

    const tagsOnly = store.updateWorkspace({ filterTags: ["home"] });
    await store.flushPendingWrites();
    await tagsOnly;
    expect(store.getFlat().filter.tags).toEqual(["home"]);
    expect(store.getFlat().filter.properties).toEqual([openClause]);

    const propertiesOnly = store.updateWorkspace({ filterProperties: [] });
    await store.flushPendingWrites();
    await propertiesOnly;
    expect(store.getFlat().filter.tags).toEqual(["home"]);
    expect(store.getFlat().filter.properties).toEqual([]);
  });

  it("serializes the normalized filterProperties array for a missing or malformed old document", async () => {
    const { store, documents } = createStore({
      load: async () => ({
        schemaVersion: SETTINGS_SCHEMA_VERSION,
        workspace: { filterTags: ["work"], filterProperties: "nope" },
      }),
    });
    await store.init();
    expect(store.getFlat().filter.properties).toEqual([]);

    // Clauses only survive normalization for visible keys, so enable it first.
    await store.updateFlat({ visiblePropertyKeys: ["status"] });
    const pending = store.updateWorkspace({ filterProperties: [openClause] });
    await store.flushPendingWrites();
    await pending;

    const persisted = documents.at(-1) as {
      workspace: { filterTags: string[]; filterProperties: unknown };
    };
    expect(persisted.workspace.filterTags).toEqual(["work"]);
    expect(persisted.workspace.filterProperties).toEqual([openClause]);
  });

  it("commits a chooser-shaped cross-layer patch as one revision and one whole-document save", async () => {
    const { store, documents, save } = createStore();
    await store.init();

    const pending = store.updateFlat({
      visiblePropertyKeys: ["status"],
      expandedPropertyKeys: ["status"],
      filter: { properties: [openClause] },
    });
    await pending;

    // Preference content forces the immediate path: no debounce wait needed.
    expect(save).toHaveBeenCalledTimes(1);
    expect(documents).toHaveLength(1);
    const persisted = documents[0] as {
      schemaVersion: number;
      preferences: { visiblePropertyKeys: string[] };
      workspace: { expandedPropertyKeys: string[]; filterProperties: unknown };
    };
    expect(persisted.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(persisted.preferences.visiblePropertyKeys).toEqual(["status"]);
    expect(persisted.workspace.expandedPropertyKeys).toEqual(["status"]);
    expect(persisted.workspace.filterProperties).toEqual([openClause]);
    expect(store.getFlat().visiblePropertyKeys).toEqual(["status"]);
    expect(store.getFlat().filter.properties).toEqual([openClause]);
  });

  it("keeps the workspace debounce for a workspace-only flat patch", async () => {
    // The visible key comes from the loaded document so the expansion patch
    // is a real workspace-only change (an expansion for a hidden key would be
    // a normalized no-op and must not write at all).
    const { store, save } = createStore({
      load: async () => ({
        schemaVersion: SETTINGS_SCHEMA_VERSION,
        preferences: { visiblePropertyKeys: ["status"] },
      }),
    });
    await store.init();

    const pending = store.updateFlat({ expandedPropertyKeys: ["status"] });
    await Promise.resolve();
    expect(save).not.toHaveBeenCalled();

    await store.flushPendingWrites();
    await pending;
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("recovers coherently when the chooser commit's first save rejects", async () => {
    const { store, documents, failFirstSave } = createStore({ hangFirst: true });
    await store.init();

    const rejected = store.updateFlat({
      visiblePropertyKeys: ["status"],
      filter: { properties: [openClause] },
    });
    failFirstSave(new Error("disk unavailable"));
    await expect(rejected).rejects.toThrow("disk unavailable");
    // Synchronous memory stays updated after the rejection.
    expect(store.getFlat().visiblePropertyKeys).toEqual(["status"]);
    expect(store.getFlat().filter.properties).toEqual([openClause]);

    const retry = store.updateFlat({ expandedPropertyKeys: ["status"] });
    await store.flushPendingWrites();
    await retry;

    const persisted = documents.at(-1) as {
      preferences: { visiblePropertyKeys: string[] };
      workspace: { expandedPropertyKeys: string[]; filterProperties: unknown };
    };
    expect(persisted.preferences.visiblePropertyKeys).toEqual(["status"]);
    expect(persisted.workspace.expandedPropertyKeys).toEqual(["status"]);
    expect(persisted.workspace.filterProperties).toEqual([openClause]);
  });
});

describe("SettingsStore — layer manifest classification (C4)", () => {
  const openClause = { key: "status", values: [{ kind: "text" as const, value: "open" }] };

  // One patch per manifest key; each must land a defined value in its declared
  // layer's split and nowhere else, so the typed mapping cannot drift from
  // SETTINGS_LAYER_BY_KEY.
  const classificationCases: Array<[key: keyof PluginSettings, patch: PartialPluginSettings]> = [
    ["linksSort", { linksSort: DEFAULT_SETTINGS.linksSort }],
    ["backlinkSnippetCount", { backlinkSnippetCount: "all" }],
    ["sort", { sort: { field: "name", direction: "asc" } }],
    ["group", { group: { dimension: "tag", orderBy: "count", orderDirection: "desc" } }],
    ["taskSort", { taskSort: { field: "text", direction: "desc" } }],
    ["taskGroup", { taskGroup: { dimension: "done", timeGranularity: "month" } }],
    ["fileVisibility", { fileVisibility: "all" }],
    ["includeSubfolders", { includeSubfolders: false }],
    ["defaultView", { defaultView: "tasks" }],
    ["enhancedTaskEditing", { enhancedTaskEditing: false }],
    ["autoCreatedDate", { autoCreatedDate: false }],
    ["autoDoneDate", { autoDoneDate: false }],
    ["taskDateButtons", { taskDateButtons: "full" }],
    ["taskDateButtonStyle", { taskDateButtonStyle: "dots" }],
    ["taskDateHideSource", { taskDateHideSource: true }],
    ["taskReportWeekEndDay", { taskReportWeekEndDay: 2 }],
    ["taskCopyPreserveOriginal", { taskCopyPreserveOriginal: true }],
    ["taskCompletedStyle", { taskCompletedStyle: "muted" }],
    ["taskCardShowFile", { taskCardShowFile: true }],
    ["taskDateColors", { taskDateColors: { created: "pink", done: "cyan", due: "yellow", overdue: "purple" } }],
    ["viewModeColors", { viewModeColors: { cards: "pink", tasks: "cyan", query: "yellow" } }],
    ["defaultCardOpenBehavior", { defaultCardOpenBehavior: "new-tab" }],
    ["locateLinkCardOnOpen", { locateLinkCardOnOpen: true }],
    ["dragInsertAction", { dragInsertAction: "wiki" }],
    ["enableHeadingDragInsert", { enableHeadingDragInsert: true }],
    ["cardCornerRadius", { cardCornerRadius: "compact" }],
    ["uiFontSize", { uiFontSize: "large" }],
    ["uiDensity", { uiDensity: "compact" }],
    ["cardStyle", { cardStyle: "list" }],
    ["iconDefaults", { iconDefaults: { folder: { kind: "lucide", value: "heart" } } }],
    ["iconOverrides", { iconOverrides: { '["file","a.pdf"]': { kind: "emoji", value: "❤️" } } }],
    ["recentIcons", { recentIcons: [{ kind: "emoji", value: "❤️" }] }],
    ["emojiSkinTone", { emojiSkinTone: "🏽" }],
    ["cardBackgroundColor", { cardBackgroundColor: "green" }],
    ["cardBackgroundOverrides", { cardBackgroundOverrides: { "a.pdf": "blue" } }],
    ["newNoteTemplate", { newNoteTemplate: "blank" }],
    ["boxNewNoteFolderPath", { boxNewNoteFolderPath: "Box notes" }],
    ["templateStorageFolder", { templateStorageFolder: "Templates" }],
    ["quickInputTemplateId", { quickInputTemplateId: "daily" }],
    ["quickInput", { quickInput: DEFAULT_SETTINGS.quickInput }],
    ["quickInputVisibility", { quickInputVisibility: { ...DEFAULT_SETTINGS.quickInputVisibility, title: true } }],
    ["noteTemplates", { noteTemplates: [] }],
    ["previewLines", { previewLines: 8 }],
    ["skipLeadingTags", { skipLeadingTags: true }],
    ["searchPreviewSnippetCount", { searchPreviewSnippetCount: 5 }],
    ["hoverPreviewWidth", { hoverPreviewWidth: 800 }],
    ["hoverPreviewHeight", { hoverPreviewHeight: 600 }],
    ["quickInputGlobalShortcut", { quickInputGlobalShortcut: "Control+Shift+Q" }],
    ["quickInputWidth", { quickInputWidth: 640 }],
    ["quickInputHeight", { quickInputHeight: 360 }],
    ["quickInputColor", { quickInputColor: "purple" }],
    ["quickInputCornerRadius", { quickInputCornerRadius: "medium" }],
    ["cardImageMode", { cardImageMode: "inline" }],
    ["cardImageFit", { cardImageFit: "cover" }],
    ["showNavItemCounts", { showNavItemCounts: true }],
    ["ignoredTagSourceFolders", { ignoredTagSourceFolders: ["work"] }],
    ["hiddenFolderPaths", { hiddenFolderPaths: ["work"] }],
    ["hiddenTagPaths", { hiddenTagPaths: ["work"] }],
    ["hiddenNavSections", { hiddenNavSections: ["folders"] }],
    ["navSectionOrder", { navSectionOrder: ["boxes"] }],
    ["visiblePropertyKeys", { visiblePropertyKeys: ["status"] }],
    ["lastFolderPath", { lastFolderPath: "Projects" }],
    ["expandedFolderPaths", { expandedFolderPaths: ["Projects"] }],
    ["expandedTagPaths", { expandedTagPaths: ["work"] }],
    ["expandedPropertyKeys", { expandedPropertyKeys: ["status"] }],
    ["activeBoxId", { activeBoxId: "box-1" }],
    ["filter", { filter: { tags: ["work"], properties: [openClause] } }],
    ["navPaneWidth", { navPaneWidth: 200 }],
    ["navPaneCollapsed", { navPaneCollapsed: true }],
    ["sectionCollapsed", { sectionCollapsed: { folders: true } }],
    ["boxes", { boxes: [{
      id: "box-1",
      name: "Inbox",
      rules: [],
      manualPaths: [],
      excludedPaths: [],
      pinnedPaths: [],
      sort: { field: "mtime", direction: "desc" },
      group: DEFAULT_GROUP_SPEC,
    }] }],
    ["folderSiblingOrders", { folderSiblingOrders: { "": ["B", "A"] } }],
    ["folderDescendingNameSorts", { folderDescendingNameSorts: [""] }],
    ["navigationSorting", { navigationSorting: { tags: {}, propertyKeys: { mode: "desc", order: [] }, propertyValues: {}, links: ["outgoing", "backlinks"] } }],
    ["favorites", { favorites: [{ kind: "folder", ref: "Projects" }] }],
    ["pinnedPaths", { pinnedPaths: ["Projects/a.md"] }],
    ["searchHistory", { searchHistory: ["recent"] }],
  ];

  it("routes every manifest key's patch value into its declared layer only", () => {
    expect(classificationCases.map(([key]) => key).sort())
      .toEqual(Object.keys(SETTINGS_LAYER_BY_KEY).sort());

    for (const [key, patch] of classificationCases) {
      const split = splitFlatPatch(patch);
      const layer = SETTINGS_LAYER_BY_KEY[key];
      const documents: Record<string, object> = {
        preferences: split.preferences,
        workspace: split.workspace,
        userData: split.userData,
      };
      for (const [documentLayer, document] of Object.entries(documents)) {
        if (documentLayer === layer) {
          expect(Object.keys(document).length, `${key} should populate ${layer}`).toBeGreaterThan(0);
          continue;
        }
        expect(Object.keys(document), `${key} must not leak into ${documentLayer}`).not.toContain(key);
      }
    }
  });
});

describe("SettingsStore — semantic no-op suppression (C4)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("suppresses an unchanged preferences patch without revising, writing, or touching memory identity", async () => {
    const { store, save } = createStore();
    await store.init();
    const revisionBefore = storeRevision(store);
    const memoryBefore = storeMemory(store);

    const intent = await store.updatePreferences({ previewLines: DEFAULT_SETTINGS.previewLines });

    expect(intent).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(storeRevision(store)).toBe(revisionBefore);
    expect(persistedRevision(store)).toBe(revisionBefore);
    expect(storeMemory(store)).toBe(memoryBefore);
  });

  it("suppresses a preferences patch that only normalizes to the current value", async () => {
    const { store, save } = createStore();
    await store.init();
    const seeded = store.updatePreferences({ previewLines: 0 });
    await seeded;
    save.mockClear();

    // -1 clamps up to 0, so the normalized result equals the current value.
    const intent = await store.updatePreferences({ previewLines: -1 });

    expect(intent).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(store.getFlat().previewLines).toBe(0);
  });

  it("suppresses a workspace no-op without arming the 300ms debounce timer", async () => {
    const { store, save } = createStore();
    await store.init();
    const revisionBefore = storeRevision(store);

    const intent = await store.updateWorkspace({ lastFolderPath: DEFAULT_SETTINGS.lastFolderPath });

    expect(intent).toBeNull();
    // No timer armed at all: the debounce was never scheduled.
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(save).not.toHaveBeenCalled();
    expect(storeRevision(store)).toBe(revisionBefore);
  });

  it("suppresses a userData no-op", async () => {
    const { store, save } = createStore();
    await store.init();
    const revisionBefore = storeRevision(store);

    const intent = await store.updateUserData({ pinnedPaths: [] });

    expect(intent).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(storeRevision(store)).toBe(revisionBefore);
  });

  it("suppresses a mixed nested workspace no-op through updateFlat with zero side effects", async () => {
    const { store, save } = createStore();
    await store.init();
    const seeded = store.updateFlat({
      filter: { tags: ["work"] },
      sectionCollapsed: { folders: true },
    });
    await store.flushPendingWrites();
    await seeded;
    save.mockClear();
    const revisionBefore = storeRevision(store);

    const intent = await store.updateFlat({
      filter: { tags: ["work"] },
      sectionCollapsed: { folders: true },
    });

    expect(intent).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(save).not.toHaveBeenCalled();
    expect(storeRevision(store)).toBe(revisionBefore);
    expect(store.getFlat().filter.tags).toEqual(["work"]);
    expect(store.getFlat().sectionCollapsed.folders).toBe(true);
  });

  it("does not disturb a pending real write when a no-op follows it", async () => {
    const { store, save } = createStore();
    await store.init();

    const real = store.updatePreferences({ previewLines: 8 });
    const noOp = await store.updatePreferences({ previewLines: 8 });
    expect(noOp).toBeNull();

    await real;
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsStore — unknown runtime patch keys (C4)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects a defined unknown top-level key before memory mutation or persistence", async () => {
    const { store, save } = createStore();
    await store.init();
    const revisionBefore = storeRevision(store);

    await expect(store.updateFlat({ totallyUnknown: 5 } as never))
      .rejects.toBeInstanceOf(UnknownSettingsKeyError);

    expect(store.getFlat()).toEqual(DEFAULT_SETTINGS);
    expect(save).not.toHaveBeenCalled();
    expect(storeRevision(store)).toBe(revisionBefore);
  });

  it("treats an undefined unknown key as not present", async () => {
    const { store, save } = createStore();
    await store.init();

    const intent = await store.updateFlat({ totallyUnknown: undefined } as never);

    expect(intent).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects unknown keys through the typed entry points too", async () => {
    const { store, save } = createStore();
    await store.init();

    await expect(store.updatePreferences({ nope: 1 } as never))
      .rejects.toBeInstanceOf(UnknownSettingsKeyError);
    await expect(store.updateUserData({ nope: 1 } as never))
      .rejects.toBeInstanceOf(UnknownSettingsKeyError);
    expect(store.getFlat()).toEqual(DEFAULT_SETTINGS);
    expect(save).not.toHaveBeenCalled();
  });

  it("splitFlatPatch throws UnknownSettingsKeyError naming the offending key", () => {
    expect(() => splitFlatPatch({ bogus: [] } as never)).toThrowError(UnknownSettingsKeyError);
    try {
      splitFlatPatch({ bogus: [] } as never);
    } catch (error) {
      expect((error as UnknownSettingsKeyError).key).toBe("bogus");
    }
  });
});

describe("SettingsStore — unsupported future schema (C4)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const futureDocument = {
    schemaVersion: 4,
    preferences: { futureOnly: { nested: [1] } },
    workspace: { unknownWorkspace: true },
    userData: { boxes: "opaque-future-shape" },
  };

  function createBlockedStore() {
    const raw = structuredClone(futureDocument);
    const harness = createStore({ load: async () => raw });
    return { ...harness, raw };
  }

  it("init reports ready for a supported document and exposes the status", async () => {
    const { store, save } = createStore({
      load: async () => ({
        schemaVersion: SETTINGS_SCHEMA_VERSION,
        preferences: { previewLines: 7 },
      }),
    });

    const status: SettingsCompatibilityStatus = await store.init();

    expect(status).toBe("ready");
    expect(store.getCompatibility()).toBe("ready");
    expect(store.getFlat().previewLines).toBe(7);
    expect(save).not.toHaveBeenCalled();
  });

  it("init reports unsupported-schema, keeps default memory, and never writes", async () => {
    const { store, save, raw } = createBlockedStore();
    const rawJson = JSON.stringify(raw);

    const status = await store.init();

    expect(status).toBe("unsupported-schema");
    expect(store.getCompatibility()).toBe("unsupported-schema");
    expect(store.getFlat()).toEqual(DEFAULT_SETTINGS);
    expect(save).not.toHaveBeenCalled();
    expect(storeRevision(store)).toBe(0);
    expect(persistedRevision(store)).toBe(0);
    expect(JSON.stringify(raw)).toBe(rawJson);
  });

  it("rejects every update method with the typed error before mutation or write", async () => {
    const { store, save } = createBlockedStore();
    await store.init();

    const attempts = [
      store.updatePreferences({ previewLines: 7 }),
      store.updateWorkspace({ lastFolderPath: "notes" }),
      store.updateUserData({ pinnedPaths: ["a.md"] }),
      store.updateFlat({ previewLines: 7 }),
    ];
    for (const attempt of attempts) {
      const error = await attempt.then(
        () => new Error("expected a rejection"),
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(UnsupportedSettingsSchemaError);
      expect((error as UnsupportedSettingsSchemaError).foundVersion).toBe(4);
      expect((error as UnsupportedSettingsSchemaError).supportedVersion).toBe(SETTINGS_SCHEMA_VERSION);
    }

    expect(store.getFlat()).toEqual(DEFAULT_SETTINGS);
    expect(save).not.toHaveBeenCalled();
    expect(storeRevision(store)).toBe(0);
  });

  it("flushPendingWrites resolves without creating a document while blocked", async () => {
    const { store, save } = createBlockedStore();
    await store.init();

    await expect(store.updatePreferences({ previewLines: 7 }))
      .rejects.toBeInstanceOf(UnsupportedSettingsSchemaError);
    await store.flushPendingWrites();

    expect(save).not.toHaveBeenCalled();
  });

  it("still applies the launch override on the default read view without writing", async () => {
    const { store, save } = createBlockedStore();
    await store.init();

    store.applyLaunchOverride();

    expect(store.getFlat().activeBoxId).toBeNull();
    expect(store.getFlat().filter).toEqual({tags: [], properties: []});
    expect(save).not.toHaveBeenCalled();
  });
});

describe("SettingsStore — non-default writes per layer (C4)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("persists a non-default value through each layer's update path and round-trips it", async () => {
    const { store, documents } = createStore();
    await store.init();

    await store.updatePreferences({ previewLines: 8, includeSubfolders: false });
    expect(documents.at(-1)).toMatchObject({
      preferences: { previewLines: 8, includeSubfolders: false },
    });

    const workspace = store.updateWorkspace({ lastFolderPath: "Projects", navPaneCollapsed: true });
    await store.flushPendingWrites();
    await workspace;
    expect(documents.at(-1)).toMatchObject({
      workspace: { lastFolderPath: "Projects", navPaneCollapsed: true },
    });

    await store.updateUserData({
      pinnedPaths: ["Projects/a.md"],
      favorites: [{ kind: "folder", ref: "Projects" }],
    });
    expect(documents.at(-1)).toMatchObject({
      userData: {
        pinnedPaths: ["Projects/a.md"],
        favorites: [{ kind: "folder", ref: "Projects" }],
      },
    });

    const restored = migrateSettings(documents.at(-1));
    expect(restored).toMatchObject({
      previewLines: 8,
      includeSubfolders: false,
      lastFolderPath: "Projects",
      navPaneCollapsed: true,
      pinnedPaths: ["Projects/a.md"],
      favorites: [{ kind: "folder", ref: "Projects" }],
    });
  });
});

describe("SettingsStore — note input persistence", () => {
  const template = { id: "daily", filePath: "Templates/Daily.md", targetFolderPath: "Daily", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm:ss" };
  it("commits template registration and quick input atomically into their v3 layers", async () => {
    const { store, documents } = createStore();
    await store.init();
    const pending = store.updateFlat({ noteTemplates: [template], quickInput: { folderPath: "Inbox", insertPosition: "start", duplicateTitle: "append" } });
    expect(store.getFlat().noteTemplates).toEqual([template]);
    expect(store.getFlat().quickInput.duplicateTitle).toBe("append");
    await expect(pending).resolves.toBe("patch");
    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({ schemaVersion: 3, preferences: { quickInput: { folderPath: "Inbox", insertPosition: "start", duplicateTitle: "append" } }, userData: { noteTemplates: [template] } });
    expect(migrateSettings(documents[0])).toEqual(store.getFlat());
    await expect(store.updateUserData({ noteTemplates: [{ ...template, targetFolderPath: "Inbox" }] })).resolves.toBe("patch");
    await expect(store.updatePreferences({ quickInput: { folderPath: "Missing", insertPosition: "end", duplicateTitle: "ask" } })).resolves.toBe("patch");
  });
});

describe("external settings adoption", () => {
  it("adopts synced box progress without echoing a write", async () => {
    let disk: unknown = {};
    const h = createStore({ load: async () => disk });
    await h.store.init();
    disk = { schemaVersion: 2, userData: { boxes: [{ id: "synced", name: "Synced", draw: { mode: "daily", count: 7 },
      drawProgress: { round: 3, drawnPaths: ["a.md"], currentGroup: { paths: ["a.md"], date: "2026-11-14" } } }] } };
    await h.store.reloadExternal();
    expect(h.store.getFlat().boxes[0]?.drawProgress?.round).toBe(3);
    expect(h.save).not.toHaveBeenCalled();
  });
  it("enters read-only mode when the external schema is newer", async () => {
    let disk: unknown = {};
    const h = createStore({ load: async () => disk });
    await h.store.init(); disk = { schemaVersion: 999 };
    await h.store.reloadExternal();
    expect(h.store.getCompatibility()).toBe("unsupported-schema");
    await h.store.flushPendingWrites();
    expect(h.save).not.toHaveBeenCalled();
  });
});

it("external reload cancels an older queued workspace write rather than overwriting synced progress", async () => {
  vi.useFakeTimers();
  try {
    let disk: unknown = {};
    const h = createStore({ load: async () => disk });
    await h.store.init();
    const pending = h.store.updateWorkspace({ lastFolderPath: "old-device" }).catch(error => error);
    disk = { schemaVersion: 2, workspace: { lastFolderPath: "synced" } };
    await h.store.reloadExternal();
    expect(await pending).toBeInstanceOf(Error);
    await vi.runAllTimersAsync();
    expect(h.store.getFlat().lastFolderPath).toBe("synced");
    expect(h.save).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

describe("query persistence", () => {
  it("converts v2 rules to named groups only on write and keeps v3 saves stable", async () => {
    const raw = {
      schemaVersion: 2,
      workspace: { activeBoxId: "box" },
      userData: { boxes: [{ id: "box", manualPaths: ["manual.md"], rules: [
        { id: "work", name: "For work", folder: "Notes", tags: ["work"], includeSubfolders: false },
        { id: "root", name: "Root", folder: "/", includeSubfolders: false },
      ] }] },
    };
    const { store, documents } = createStore({ load: async () => raw });
    await store.init();
    expect(store.getFlat().boxes[0].rules).toHaveLength(2);
    expect(documents).toEqual([]);
    await store.updateFlat({ defaultView: "query" });
    const restored = migrateSettings(documents[0]);
    expect(restored.defaultView).toBe("query");
    expect(restored.boxes[0]).toMatchObject({
      manualPaths: ["manual.md"], rules: [],
      query: { operator: "or", children: [
        { id: "work", name: "For work", operator: "and", children: [
          { kind: "folder", path: "Notes", includeSubfolders: false }, { kind: "tag", tag: "work" },
        ] },
        { id: "root", name: "Root", children: [{ kind: "folder", path: "", includeSubfolders: false }] },
      ] },
    });
    expect(documents[0]).not.toHaveProperty("userData.boxes.0.rules");
    expect(JSON.stringify(serializeSettings(restored))).toBe(JSON.stringify(documents[0]));
    const next = createStore({ load: async () => documents[0] });
    await next.store.init();
    expect(await next.store.updateFlat({ boxes: restored.boxes })).toBeNull();
    const group = restored.boxes[0].query!.children[0];
    if (group.kind !== "group") throw new Error("Expected migrated rule");
    group.name = "Work";
    expect(await next.store.updateFlat({ boxes: restored.boxes })).toBe("reproject");
    expect(migrateSettings(next.documents[0]).boxes[0].query!.children[0]).toMatchObject({ name: "Work" });
    group.operator = "or";
    expect(await next.store.updateFlat({ boxes: restored.boxes })).toBe("reload");
    expect(migrateSettings(next.documents[1]).boxes[0].query!.children[0]).toMatchObject({ operator: "or" });
  });
});
