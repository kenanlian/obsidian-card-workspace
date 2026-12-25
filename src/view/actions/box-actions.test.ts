import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickLatestModalButton,
  createDeferred,
  mockState,
  resetFolderCardViewHarness,
  createViewWithFile,
  findMenuItemByTitle,
  flushAsyncWork,
  registerFolderCardView,
  setLatestModalTextInput,
} from "../../__mocks__/folder-card-view-harness";
import type { QueryGroup } from "../../query-types";
import { DEFAULT_SETTINGS } from "../../settings";
import { DEFAULT_GROUP_SPEC, type GroupSpec } from "../../card-grouping-settings";
import { getUiStrings } from "../../i18n";
import type { PropertyFilterClause } from "../../property-filter-settings";
import { createBoxScope, createFolderScope } from "../scope";
import { BoxActions } from "./box-actions";
import { TestCardStreamRuntime as FolderCardView } from "../../__mocks__/card-stream-runtime-harness";

registerFolderCardView(FolderCardView);

describe("BoxActions", () => {
  beforeEach(() => {
    resetFolderCardViewHarness();
  });

  const box = {
    id: "box-1",
    name: "One",
    rules: [],
    manualPaths: [],
    excludedPaths: [],
    pinnedPaths: [],
    sort: { field: "mtime" as const, direction: "desc" as const },
    group: { ...DEFAULT_GROUP_SPEC },
  };

  function createSettings(overrides: Record<string, unknown> = {}) {
    return {
      activeBoxId: null,
      boxes: [box],
      favorites: [],
      visiblePropertyKeys: [],
      group: { ...DEFAULT_GROUP_SPEC },
      expandedPropertyKeys: [],
      filter: { tags: ["project"], properties: [] },
      includeSubfolders: true,
      lastFolderPath: "notes",
      ...overrides,
    };
  }

  interface ScopeFileEntry {
    path: string;
    tags?: string[];
    frontmatter?: Record<string, unknown> | null;
  }

  function createFileBackedApp(entries: ScopeFileEntry[]): unknown {
    const byPath = new Map(entries.map((entry) => [entry.path, entry]));
    return {
      metadataCache: {
        getFileCache: vi.fn((file: { path: string }) => {
          const entry = byPath.get(file.path);
          if (!entry) return null;
          return {
            tags: (entry.tags ?? []).map((tag) => ({ tag: `#${tag}` })),
            frontmatter: entry.frontmatter ?? undefined,
          };
        }),
      },
      vault: {
        getAbstractFileByPath: vi.fn((path: string) =>
          byPath.has(path) ? new mockState.MockTFile(path) : null),
      },
    };
  }

  function createModalActions(options: {
    scope?: ReturnType<typeof createFolderScope> | ReturnType<typeof createBoxScope>;
    settings?: ReturnType<typeof createSettings>;
    saveSettings?: ReturnType<typeof vi.fn>;
    moveScopeToFolder?: ReturnType<typeof vi.fn>;
    files?: ScopeFileEntry[];
    baseCards?: unknown[];
  } = {}): BoxActions {
    const scope = options.scope ?? createFolderScope("notes", false);
    const app = options.files ? createFileBackedApp(options.files) : {};
    return new BoxActions({
      context: {
        getApp: () => app,
        store: {
          getScope: () => scope,
          getBaseCards: () => options.baseCards ?? [],
        },
        getSettings: () => options.settings ?? createSettings(),
        getUiStrings: () => getUiStrings("en"),
        saveSettings: options.saveSettings ?? vi.fn(async () => undefined),
      },
      createProgrammaticSelectionRequest: vi.fn((nextScope) => ({ scope: nextScope })),
      handleScopeSelection: vi.fn(async () => ({ action: "started" })),
      moveScopeToFolder:
        options.moveScopeToFolder ?? vi.fn(async () => ({ action: "started" })),
      returnToCardsViewIfSinglePane: vi.fn(),
      collectSupportedFiles: vi.fn(() =>
        (options.files ?? []).map((entry) => new mockState.MockTFile(entry.path)),
      ),
    } as never);
  }

  it("derives active-box list semantics from runtime scope, not persisted activeBoxId", () => {
    let scope = createFolderScope("notes", true);
    const activeBoxEntry = { id: "box-1", name: "One" };
    const actions = new BoxActions({
      context: {
        store: { getScope: () => scope },
        getSettings: () => ({ activeBoxId: "stale", boxes: [activeBoxEntry] }),
      },
    } as never);

    expect(actions.isBoxMode()).toBe(false);
    expect(actions.getActiveBox()).toBeNull();

    scope = createBoxScope("box-1");
    expect(actions.isBoxMode()).toBe(true);
    expect(actions.getActiveBox()).toBe(activeBoxEntry);
  });

  it("does not return to cards or persist when entering a rejected box scope", async () => {
    const returnToCards = vi.fn();
    const saveSettings = vi.fn();
    const actions = new BoxActions({
      context: { saveSettings },
      createProgrammaticSelectionRequest: vi.fn(() => ({ scope: createBoxScope("missing") })),
      handleScopeSelection: vi.fn(async () => ({ action: "rejected_invalid" })),
      returnToCardsViewIfSinglePane: returnToCards,
    } as never);

    await actions.enterBoxScope("missing");

    expect(returnToCards).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("returns to cards once after entering an accepted box scope without direct persistence", async () => {
    const returnToCards = vi.fn();
    const saveSettings = vi.fn();
    const actions = new BoxActions({
      context: { saveSettings },
      createProgrammaticSelectionRequest: vi.fn(() => ({ scope: createBoxScope("box-1") })),
      handleScopeSelection: vi.fn(async () => ({ action: "started" })),
      returnToCardsViewIfSinglePane: returnToCards,
    } as never);

    await actions.enterBoxScope("box-1");

    expect(returnToCards).toHaveBeenCalledTimes(1);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("does not return to cards or persist when exiting to a rejected folder scope", async () => {
    const returnToCards = vi.fn();
    const saveSettings = vi.fn();
    const actions = new BoxActions({
      context: {
        getSettings: () => ({ lastFolderPath: "missing" }),
        saveSettings,
      },
      moveScopeToFolder: vi.fn(async () => ({ action: "rejected_invalid" })),
      returnToCardsViewIfSinglePane: returnToCards,
    } as never);

    await actions.exitBoxScope();

    expect(returnToCards).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("returns to cards once after exiting to an accepted folder scope without direct persistence", async () => {
    const returnToCards = vi.fn();
    const saveSettings = vi.fn();
    const actions = new BoxActions({
      context: {
        getSettings: () => ({ lastFolderPath: "notes" }),
        saveSettings,
      },
      moveScopeToFolder: vi.fn(async () => ({ action: "started" })),
      returnToCardsViewIfSinglePane: returnToCards,
    } as never);

    await actions.exitBoxScope();

    expect(returnToCards).toHaveBeenCalledTimes(1);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("persists a newly created box before entering it without writing activeBoxId directly", async () => {
    const persistence = createDeferred<void>();
    const order: string[] = [];
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => {
      order.push("persist");
      await persistence.promise;
    });
    const actions = createModalActions({
      settings: createSettings({ boxes: [] }),
      saveSettings,
    });
    const enterBoxScope = vi
      .spyOn(actions, "enterBoxScope")
      .mockImplementation(async (boxId) => {
        order.push(`enter:${boxId}`);
      });

    actions.openCreateBoxModal();
    setLatestModalTextInput(0, "Created");
    clickLatestModalButton("Create");
    await flushAsyncWork();

    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(enterBoxScope).not.toHaveBeenCalled();

    persistence.resolve();
    await flushAsyncWork();

    const patch = saveSettings.mock.calls[0]?.[0];
    const createdId = patch.boxes[0].id;
    expect(order).toEqual(["persist", `enter:${createdId}`]);
    expect(patch).not.toHaveProperty("activeBoxId");
    expect(mockState.modalInstances.at(-1)?.contentEl.isConnected).toBe(false);
  });

  it("does not enter or close the create modal when box persistence rejects", async () => {
    const persistenceError = new Error("box persistence failed");
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => {
      throw persistenceError;
    });
    const actions = createModalActions({
      settings: createSettings({ boxes: [] }),
      saveSettings,
    });
    const enterBoxScope = vi.spyOn(actions, "enterBoxScope");

    actions.openCreateBoxModal();
    setLatestModalTextInput(0, "Unpersisted");
    const modal = mockState.modalInstances.at(-1) as unknown as {
      contentEl: { isConnected: boolean };
      submit: () => Promise<void>;
    };

    await expect(modal.submit()).rejects.toBe(persistenceError);

    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(enterBoxScope).not.toHaveBeenCalled();
    expect(modal.contentEl.isConnected).toBe(true);
  });

  it("captures an entire recursive browse query and shortcut before waiting for the box name", async () => {
    const tree: QueryGroup = { kind: "group", id: "or", operator: "or", children: [
      { kind: "tag", id: "tag-0", operator: "has", tag: "one" },
      { kind: "folder", id: "folder", operator: "in", path: "other", includeSubfolders: false },
    ] };
    const files = [
      { path: "outside/a.md", tags: ["one", "two"] },
      { path: "other/b.md", tags: ["two"] },
      { path: "other/c.md" },
      { path: "notes/d.md", tags: ["two"] },
    ];
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => undefined);
    const actions = createModalActions({
      files, saveSettings, settings: createSettings({ boxes: [], filter: { tree, tags: ["two"], properties: [] } }),
    });
    actions.openSaveScopeAsBoxModal();
    expect(mockState.modalInstances.at(-1)?.messages).toEqual([getUiStrings("en").box.hitCountPreview(2)]);
    tree.children.length = 0;
    clickLatestModalButton("Create");
    await flushAsyncWork();
    const created = saveSettings.mock.calls[0]?.[0].boxes[0];
    expect(actions.collectBoxFiles(created).map(file => file.path)).toEqual(["outside/a.md", "other/b.md"]);
    expect(actions.collectBoxFiles({ ...created, manualPaths: ["other/c.md"], excludedPaths: ["other/b.md"] })
      .map(file => file.path)).toEqual(["outside/a.md", "other/c.md"]);
  });

  it("distinguishes a cleared full-vault browse filter from an empty manual-only box", async () => {
    const tree: QueryGroup = { kind: "group", id: "empty", operator: "or", children: [] };
    const files = [{ path: "notes/a.md" }, { path: "other/b.md" }];
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => undefined);
    const actions = createModalActions({
      files, saveSettings, settings: createSettings({ boxes: [], filter: { tree, tags: [], properties: [] } }),
    });
    expect(actions.collectBoxFiles({ ...box, query: tree, manualPaths: ["other/b.md"] })
      .map(file => file.path)).toEqual(["other/b.md"]);
    actions.openSaveScopeAsBoxModal();
    clickLatestModalButton("Create");
    await flushAsyncWork();
    const created = saveSettings.mock.calls[0]?.[0].boxes[0];
    expect(created.query.children).toMatchObject([{ kind: "folder", path: "", includeSubfolders: true }]);
    expect(actions.collectBoxFiles(created)).toHaveLength(2);
  });

  it("opens the editor only after the requested box has become active", async () => {
    const openBoxQuery = vi.fn();
    let scope = createFolderScope("notes", true);
    const actions = new BoxActions({
      context: { store: { getScope: () => scope }, getSettings: () => createSettings() },
      openBoxQuery,
      createProgrammaticSelectionRequest: vi.fn(),
      handleScopeSelection: vi.fn(async () => ({ action: "rejected_invalid" })),
      returnToCardsViewIfSinglePane: vi.fn(),
    } as never);
    actions.handleBoxCommand({ command: "edit-query", boxId: box.id });
    await flushAsyncWork();
    expect(openBoxQuery).not.toHaveBeenCalled();
    scope = createBoxScope(box.id);
    actions.handleBoxCommand({ command: "edit-query", boxId: box.id });
    expect(openBoxQuery).toHaveBeenCalledOnce();
  });

  it("saves a rule from one committed folder-scope snapshot, then enters the persisted box", async () => {
    const order: string[] = [];
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => {
      order.push("persist");
    });
    const actions = createModalActions({
      scope: createFolderScope("screened", false),
      settings: createSettings({ boxes: [], includeSubfolders: true }),
      saveSettings,
    });
    vi.spyOn(actions, "enterBoxScope").mockImplementation(async (boxId) => {
      order.push(`enter:${boxId}`);
    });

    actions.openSaveScopeAsBoxModal();
    clickLatestModalButton("Create");
    await flushAsyncWork();

    const patch = saveSettings.mock.calls[0]?.[0];
    const created = patch.boxes[0];
    expect(created.query).toMatchObject({
      operator: "and", children: [
        { kind: "folder", operator: "in", path: "screened", includeSubfolders: false },
        { kind: "tag", operator: "has", tag: "project" },
      ],
    });
    expect(order).toEqual(["persist", `enter:${created.id}`]);
    expect(patch).not.toHaveProperty("activeBoxId");
  });

  it.each<GroupSpec>([
    { dimension: "none", orderBy: "default", orderDirection: "asc" },
    { dimension: "folder", orderBy: "name", orderDirection: "desc" },
    { dimension: "tag", orderBy: "count", orderDirection: "desc" },
    { dimension: "task", orderBy: "default", orderDirection: "asc" },
    { dimension: "property", propertyKey: "status", orderBy: "count", orderDirection: "asc" },
  ])("saves the $dimension grouping from the same snapshot as the rule", async (group) => {
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => undefined);
    const settings = createSettings({ boxes: [], group, visiblePropertyKeys: ["status"] });
    const actions = createModalActions({ settings, saveSettings });
    vi.spyOn(actions, "enterBoxScope").mockImplementation(async () => undefined);

    actions.openSaveScopeAsBoxModal();
    const expected = { ...group };
    group.orderDirection = group.orderDirection === "asc" ? "desc" : "asc";
    settings.group = { ...DEFAULT_GROUP_SPEC };
    clickLatestModalButton("Create");
    await flushAsyncWork();

    const patch = saveSettings.mock.calls[0]?.[0];
    expect(patch.boxes[0].group).toEqual(expected);
    expect(patch.boxes[0].group).not.toBe(group);
    expect(patch).not.toHaveProperty("group");
    expect(patch).not.toHaveProperty("filter");
    expect(actions.enterBoxScope).toHaveBeenCalledWith(patch.boxes[0].id);
  });

  it("bakes active property clauses into the saved rule without touching the workspace filter", async () => {
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => undefined);
    const actions = createModalActions({
      scope: createFolderScope("screened", false),
      settings: createSettings({
        boxes: [],
        filter: {
          tags: [],
          properties: [
            { key: "Status", values: [{ kind: "text", value: "open" }, { kind: "text", value: "open" }] },
            { key: "", values: [{ kind: "missing" }] },
          ],
        },
      }),
      files: [
        { path: "screened/open.md", frontmatter: { status: "open" } },
        { path: "screened/done.md", frontmatter: { status: "done" } },
      ],
      saveSettings,
    });
    vi.spyOn(actions, "enterBoxScope").mockImplementation(async () => undefined);

    actions.openSaveScopeAsBoxModal();
    clickLatestModalButton("Create");
    await flushAsyncWork();

    const patch = saveSettings.mock.calls[0]?.[0];
    const created = patch.boxes[0];
    expect(created.query).toMatchObject({
      operator: "and", children: [
        { kind: "folder", operator: "in", path: "screened", includeSubfolders: false },
        { kind: "property", operator: "any", key: "status", values: [{ kind: "text", value: "open" }] },
      ],
    });
    expect(patch).not.toHaveProperty("filter");
  });

  it("counts folder files for a clause-free scope without consulting visible cards", () => {
    const actions = createModalActions({
      scope: createFolderScope("notes", true),
      settings: createSettings({ boxes: [], filter: { tags: [], properties: [] } }),
      files: [{ path: "notes/a.md" }, { path: "notes/b.md" }, { path: "notes/c.md" }],
      baseCards: [{ path: "notes/a.md" }],
    });

    actions.openSaveScopeAsBoxModal();

    expect(mockState.modalInstances.at(-1)?.messages).toEqual([
      "The card box will use the current query. 3 notes currently match.",
    ]);
  });

  it("previews the rule-qualified count, not the visible-card count, matching the saved box's member count", async () => {
    const openClause: PropertyFilterClause = { key: "status", values: [{ kind: "text", value: "open" }] };
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => undefined);
    const files = [
      { path: "notes/open-a.md", frontmatter: { status: "open" } },
      { path: "notes/open-b.md", frontmatter: { status: "open" } },
      { path: "notes/done.md", frontmatter: { status: "done" } },
    ];
    const actions = createModalActions({
      scope: createFolderScope("notes", true),
      settings: createSettings({ boxes: [], filter: { tags: [], properties: [openClause] } }),
      files,
      baseCards: [{ path: "notes/open-a.md" }],
      saveSettings,
    });
    vi.spyOn(actions, "enterBoxScope").mockImplementation(async () => undefined);

    actions.openSaveScopeAsBoxModal();

    expect(mockState.modalInstances.at(-1)?.messages).toEqual([
      "The card box will use the current query. 2 notes currently match.",
    ]);

    clickLatestModalButton("Create");
    await flushAsyncWork();

    const created = saveSettings.mock.calls[0]?.[0].boxes[0];
    const reloaded = createModalActions({
      scope: createFolderScope("notes", true),
      settings: createSettings({ boxes: [created], filter: { tags: [], properties: [] } }),
      files,
    });
    expect(reloaded.collectBoxFilesById(created.id)).toHaveLength(2);
    expect(reloaded.countBoxCards(created)).toBe(2);
  });

  it("add-scope-to-box appends a property-different rule and dedupes an identical one", async () => {
    const openClause: PropertyFilterClause = { key: "status", values: [{ kind: "text", value: "open" }] };
    const doneClause: PropertyFilterClause = { key: "status", values: [{ kind: "text", value: "done" }] };
    const existingRule = {
      folder: "notes",
      includeSubfolders: true,
      tags: ["project"],
      properties: [openClause],
      id: 'r:notes|true|project|[["status",["[\\"t\\",\\"open\\"]"]]]',
      name: "",
    };
    const boxWithRule = { ...box, rules: [existingRule] };

    const appendedSave = vi.fn(async (_patch: Record<string, any>) => undefined);
    const appended = createModalActions({
      scope: createFolderScope("notes", true),
      settings: createSettings({
        boxes: [boxWithRule],
        filter: { tags: ["project"], properties: [doneClause] },
      }),
      saveSettings: appendedSave,
    });
    appended.handleBoxCommand({ command: "add-scope-to-box", boxId: box.id });
    await flushAsyncWork();

    const appendedQuery = appendedSave.mock.calls[0]?.[0].boxes[0].query;
    expect(appendedQuery).toMatchObject({
      operator: "or", children: [
        { id: existingRule.id, rule: true },
        { operator: "and", rule: true, children: [
          { kind: "folder", path: "notes", includeSubfolders: true },
          { kind: "tag", tag: "project" },
          { kind: "property", key: "status", values: doneClause.values },
        ] },
      ],
    });
    expect(appendedSave.mock.calls[0]?.[0]).not.toHaveProperty("filter");

    const dedupedSave = vi.fn(async (_patch: Record<string, any>) => undefined);
    const deduped = createModalActions({
      scope: createFolderScope("notes", true),
      settings: createSettings({
        boxes: [boxWithRule],
        filter: { tags: ["project"], properties: [openClause] },
      }),
      saveSettings: dedupedSave,
    });
    deduped.handleBoxCommand({ command: "add-scope-to-box", boxId: box.id });
    await flushAsyncWork();

    expect(dedupedSave.mock.calls[0]?.[0].boxes[0].rules).toEqual([existingRule]);
  });

  it("countBoxCards recomputes when a rule's property clauses change the signature", () => {
    const openClause: PropertyFilterClause = { key: "status", values: [{ kind: "text", value: "open" }] };
    const doneClause: PropertyFilterClause = { key: "status", values: [{ kind: "text", value: "done" }] };
    const baseContent = { folder: "notes", includeSubfolders: true, tags: [] };
    const ruleWith = (clauses: PropertyFilterClause[]) => ({
      ...baseContent,
      properties: clauses,
      id: "r:notes|true|",
      name: "",
    });
    const actions = createModalActions({
      scope: createFolderScope("notes", true),
      settings: createSettings({ boxes: [{ ...box, rules: [ruleWith([openClause])] }] }),
      files: [
        { path: "notes/open-a.md", frontmatter: { status: "open" } },
        { path: "notes/open-b.md", frontmatter: { status: "open" } },
        { path: "notes/done.md", frontmatter: { status: "done" } },
      ],
    });

    const openBox = { ...box, rules: [ruleWith([openClause])] };
    expect(actions.countBoxCards(openBox)).toBe(2);
    expect(actions.countBoxCards(openBox)).toBe(2);
    expect(actions.countBoxCards({ ...box, rules: [ruleWith([doneClause])] })).toBe(1);
  });

  it("invalidateCache forces a recount at an unchanged membership signature (metadata lane)", () => {
    const openClause: PropertyFilterClause = { key: "status", values: [{ kind: "text", value: "open" }] };
    const rule = {
      folder: "notes",
      includeSubfolders: true,
      tags: [],
      properties: [openClause],
      id: "r:notes|true|",
      name: "",
    };
    const memberBox = { ...box, rules: [rule] };
    const byPath = new Map<string, Record<string, unknown>>([
      ["notes/a.md", { frontmatter: { status: "open" } }],
      ["notes/b.md", { frontmatter: { status: "open" } }],
    ]);
    const actions = new BoxActions({
      context: {
        getApp: () => ({
          metadataCache: {
            getFileCache: (file: { path: string }) => {
              const entry = byPath.get(file.path);
              return entry ? { tags: [], frontmatter: entry.frontmatter } : null;
            },
          },
          vault: {
            getAbstractFileByPath: (path: string) =>
              byPath.has(path) ? new mockState.MockTFile(path) : null,
          },
        }),
        store: { getScope: () => createFolderScope("notes", true), getBaseCards: () => [] },
        getSettings: () => createSettings({ boxes: [memberBox] }),
        getUiStrings: () => getUiStrings("en"),
        saveSettings: vi.fn(async () => undefined),
      },
      createProgrammaticSelectionRequest: vi.fn(),
      handleScopeSelection: vi.fn(async () => ({ action: "started" })),
      moveScopeToFolder: vi.fn(async () => ({ action: "started" })),
      returnToCardsViewIfSinglePane: vi.fn(),
      collectSupportedFiles: () =>
        [...byPath.keys()].map((path) => new mockState.MockTFile(path)),
    } as never);

    expect(actions.countBoxCards(memberBox)).toBe(2);

    // A metadata-only edit moves b.md out of the rule; the membership
    // signature is unchanged, so the cached count survives until the
    // metadata lane explicitly invalidates it.
    byPath.set("notes/b.md", { frontmatter: { status: "done" } });
    expect(actions.countBoxCards(memberBox)).toBe(2);

    actions.invalidateCache();
    expect(actions.countBoxCards(memberBox)).toBe(1);
  });

  it("moves away from the runtime-active box before deleting despite stale activeBoxId", async () => {
    const order: string[] = [];
    const moveScopeToFolder = vi.fn(async () => {
      order.push("move");
      return { action: "started" as const };
    });
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => {
      order.push("persist");
    });
    const actions = createModalActions({
      scope: createBoxScope(box.id),
      settings: createSettings({ activeBoxId: "stale-other-box" }),
      moveScopeToFolder,
      saveSettings,
    });

    actions.handleBoxCommand({ command: "delete", boxId: box.id });
    clickLatestModalButton("Delete");
    await flushAsyncWork();

    expect(moveScopeToFolder).toHaveBeenCalledWith("notes");
    expect(order).toEqual(["move", "persist"]);
    expect(saveSettings.mock.calls[0]?.[0]).toEqual({ boxes: [], favorites: [] });
    expect(mockState.modalInstances.at(-1)?.contentEl.isConnected).toBe(false);
  });

  it("keeps the active box and confirmation open when the folder migration is rejected", async () => {
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => undefined);
    const actions = createModalActions({
      scope: createBoxScope(box.id),
      saveSettings,
      moveScopeToFolder: vi.fn(async () => ({ action: "rejected_invalid" })),
    });

    actions.handleBoxCommand({ command: "delete", boxId: box.id });
    clickLatestModalButton("Delete");
    await flushAsyncWork();

    expect(saveSettings).not.toHaveBeenCalled();
    expect(mockState.modalInstances.at(-1)?.contentEl.isConnected).toBe(true);
  });

  it("deletes a non-active box without moving scope even when activeBoxId is stale", async () => {
    const moveScopeToFolder = vi.fn(async () => ({ action: "started" }));
    const saveSettings = vi.fn(async (_patch: Record<string, any>) => undefined);
    const actions = createModalActions({
      scope: createFolderScope("notes", false),
      settings: createSettings({ activeBoxId: box.id }),
      moveScopeToFolder,
      saveSettings,
    });

    actions.handleBoxCommand({ command: "delete", boxId: box.id });
    clickLatestModalButton("Delete");
    await flushAsyncWork();

    expect(moveScopeToFolder).not.toHaveBeenCalled();
    expect(saveSettings.mock.calls[0]?.[0]).toEqual({ boxes: [], favorites: [] });
  });
});

describe("card box context menus", () => {
  beforeEach(() => {
    resetFolderCardViewHarness();
  });

    const BOX_ID = "box-1";

    function createViewWithBox(activeBoxId: string | null = null): {
      view: FolderCardView;
      plugin: any;
    } {
      const { view, plugin } = createViewWithFile("notes/box-menu.md");
      plugin.getSettings = vi.fn(() => ({
        ...DEFAULT_SETTINGS,
        includeSubfolders: true,
        sort: { field: "mtime", direction: "desc" },
        visiblePropertyKeys: [],
        expandedPropertyKeys: [],
        filter: { tags: [], properties: [] },
        defaultView: "cards",
        lastFolderPath: "notes",
        pinnedPaths: [],
        previewLines: 5,
        sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, links: false },
        activeBoxId,
        boxes: [
          {
            id: BOX_ID,
            name: "Reading",
            rules: [],
            manualPaths: [],
            excludedPaths: [],
            pinnedPaths: [],
            sort: { field: "mtime", direction: "desc" },
            group: { ...DEFAULT_GROUP_SPEC },
          },
        ],
      }));
      if (activeBoxId !== null) {
        (view as any).cardScope = createBoxScope(activeBoxId);
      }
      return { view, plugin };
    }

    function getMenuTitles(): string[] {
      const menu = mockState.menuInstances[0];
      return menu.items
        .filter((item: any) => item.kind !== "separator")
        .map((item: any) => item.title);
    }

    function createNavPayload(overrides: Record<string, unknown>): Record<string, unknown> {
      const section = String(overrides.section ?? "boxes");
      const scope = overrides.scope === "item" ? "item" : "header";
      const itemId = typeof overrides.itemId === "string" ? overrides.itemId : "";
      const mouseEvent = Object.prototype.hasOwnProperty.call(overrides, "mouseEvent")
        ? overrides.mouseEvent
        : { clientX: 1, clientY: 2 };
      return {
        ...overrides,
        originId: scope === "header" ? `section:${section}` : `${section.slice(0, -1)}:${itemId}`,
        trigger: { kind: "pointer", mouseEvent },
      };
    }

    it("box row context menu offers open, configure, add-current-view, rename, duplicate, and delete", () => {
      const { view } = createViewWithBox();
      const mouseEvent = { clientX: 5, clientY: 6 };

      (view as any).openNavContextMenu(
        createNavPayload({ section: "boxes", scope: "item", itemId: BOX_ID, mouseEvent }),
      );

      expect(mockState.menuInstances).toHaveLength(1);
      expect(getMenuTitles()).toEqual([
        "Open card box",
        "Draw cards",
        "Edit query",
        "Configure card box…",
        "Add current view as a rule",
        "Add to favorites",
        "Change icon",
        "Make a copy",
        "Rename…",
        "Delete",
      ]);

      const menu = mockState.menuInstances[0];
      expect(menu.showAtMouseEvent).toHaveBeenCalledTimes(1);
      expect(menu.showAtMouseEvent).toHaveBeenCalledWith(mouseEvent);
      expect(menu.dom.classList.add).toHaveBeenCalledWith("fce-card-context-menu");
    });

    it("box section context menu offers creation entries and hides save-current-view inside a box", () => {
      const { view } = createViewWithBox();

      (view as any).openNavContextMenu(createNavPayload({ section: "boxes", scope: "header" }));
      expect(getMenuTitles()).toEqual([
        "New card box…",
        "Save current view as a card box…",
        "Add current view as a card box rule",
        "Hide this section",
        "Collapse section",
        "Move section up",
        "Move section down",
      ]);

      mockState.menuInstances.length = 0;

      const { view: boxModeView } = createViewWithBox(BOX_ID);
      (boxModeView as any).openNavContextMenu(createNavPayload({ section: "boxes", scope: "header" }));
      expect(getMenuTitles()).toEqual([
        "New card box…",
        "Hide this section",
        "Collapse section",
        "Move section up",
        "Move section down",
      ]);

      mockState.menuInstances.length = 0;

      (boxModeView as any).openNavContextMenu(
        createNavPayload({ section: "boxes", scope: "item", itemId: BOX_ID }),
      );
      expect(getMenuTitles()).not.toContain("Add current view as a rule");
    });

    it("add-current-view submenu targets every card box and routes to the scope rule", () => {
      const { view } = createViewWithBox();
      const addScopeToBox = vi.spyOn((view as any).modules.boxActions, "addScopeToBox").mockImplementation(() => undefined);

      (view as any).openNavContextMenu(createNavPayload({ section: "boxes", scope: "header" }));

      const item = findMenuItemByTitle(mockState.menuInstances[0], "Add current view as a card box rule");
      expect(item.icon).toBe("package-check");
      expect(item.submenu?.items.map((entry: any) => entry.title)).toEqual(["Reading"]);

      (item.submenu!.items[0] as any).clickHandler();

      expect(addScopeToBox).toHaveBeenCalledTimes(1);
      expect(addScopeToBox).toHaveBeenCalledWith(BOX_ID);
    });

    it("add-to-box submenu lists every card box with a box icon", () => {
      const { view } = createViewWithBox();
      const addPathsToBox = vi
        .spyOn((view as any).modules.boxActions, "addPathsToBox")
        .mockImplementation(async () => undefined);

      (view as any).modules.cardMenu.open({
        notePath: "notes/box-menu.md",
        trigger: "contextmenu",
        mouseEvent: { clientX: 3, clientY: 4 },
      });

      const item = findMenuItemByTitle(mockState.menuInstances[0], "Add to card box");
      const submenuItems = (item.submenu?.items ?? []).filter(
        (entry: any) => entry.kind !== "separator",
      );
      expect(submenuItems.map((entry: any) => ({ title: entry.title, icon: entry.icon }))).toEqual([
        { title: "Reading", icon: "box" },
        { title: "New card box…", icon: "plus" },
      ]);

      (submenuItems[0] as any).clickHandler();

      expect(addPathsToBox).toHaveBeenCalledWith(BOX_ID, ["notes/box-menu.md"]);
    });

    it("hides the add-current-view entry when no card box exists", () => {
      const { view, plugin } = createViewWithBox();
      const settings = plugin.getSettings();
      plugin.getSettings = vi.fn(() => ({ ...settings, boxes: [] }));

      (view as any).openNavContextMenu(createNavPayload({ section: "boxes", scope: "header" }));

      expect(getMenuTitles()).toEqual([
        "New card box…",
        "Save current view as a card box…",
        "Hide this section",
        "Collapse section",
        "Move section up",
        "Move section down",
      ]);
    });

    it("opens a flat box picker when a submenu is unavailable", () => {
      const { view } = createViewWithBox();
      const addScopeToBox = vi.spyOn((view as any).modules.boxActions, "addScopeToBox").mockImplementation(() => undefined);
      const mouseEvent = { clientX: 9, clientY: 11 };

      (view as any).modules.boxActions.openAddScopeToBoxPicker(mouseEvent);

      expect(mockState.menuInstances).toHaveLength(1);
      const menu = mockState.menuInstances[0];
      expect(menu.items.map((item: any) => item.title)).toEqual(["Reading"]);
      expect(menu.showAtMouseEvent).toHaveBeenCalledWith(mouseEvent);

      menu.items[0].clickHandler?.();
      expect(addScopeToBox).toHaveBeenCalledWith(BOX_ID);
    });

    it("skips the flat box picker inside a box, without boxes, or without a mouse event", () => {
      const { view: boxModeView } = createViewWithBox(BOX_ID);
      (boxModeView as any).modules.boxActions.openAddScopeToBoxPicker({ clientX: 1, clientY: 2 });

      const { view, plugin } = createViewWithBox();
      (view as any).modules.boxActions.openAddScopeToBoxPicker(null);

      const settings = plugin.getSettings();
      plugin.getSettings = vi.fn(() => ({ ...settings, boxes: [] }));
      (view as any).modules.boxActions.openAddScopeToBoxPicker({ clientX: 1, clientY: 2 });

      expect(mockState.menuInstances).toHaveLength(0);
    });

    it("nav context menu is ignored for an unknown box id or a non-mouse event", () => {
      const { view } = createViewWithBox();

      (view as any).openNavContextMenu(
        createNavPayload({
          section: "boxes",
          scope: "item",
          itemId: "missing",
          mouseEvent: { clientX: 5, clientY: 6 },
        }),
      );
      (view as any).openNavContextMenu(
        createNavPayload({ section: "boxes", scope: "item", itemId: BOX_ID, mouseEvent: null }),
      );

      for (const menu of mockState.menuInstances) {
        expect(menu.showAtMouseEvent).not.toHaveBeenCalled();
        expect(menu.items).toEqual([]);
        expect(menu.dom.classList.add).not.toHaveBeenCalled();
      }
    });

    it("routes the panel nav-context-menu callback into openNavContextMenu", async () => {
      const { view } = createViewWithBox();
      await (view as any).onOpen();

      const openNavContextMenu = vi
        .spyOn(view as any, "openNavContextMenu")
        .mockImplementation(() => undefined);

      const payload = createNavPayload({
        section: "boxes",
        scope: "item",
        itemId: BOX_ID,
        mouseEvent: { clientX: 3, clientY: 4 },
      });
      mockState.panelEventHandlers["nav-context-menu"]({ detail: payload });

      expect(openNavContextMenu).toHaveBeenCalledTimes(1);
      expect(openNavContextMenu).toHaveBeenCalledWith(payload);
    });
});
