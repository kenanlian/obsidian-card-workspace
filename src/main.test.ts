import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSearchPreviewMatcher, extractSearchPreviewSnippets } from "./search/search-preview";

interface MockSearchSnapshot {
  initialized: boolean;
  disposed: boolean;
  mode: "indexed";
  status: "ready" | "building" | "error";
  lastError: string | null;
  health: {
    outcome: "restored" | "rebuild-required" | "rebuilt" | "failed" | "none";
    readiness: "initializing" | "restoring" | "building" | "ready" | "rebuild-required" | "error";
    healthy: boolean;
    rebuilding: boolean;
    rebuildRequired: boolean;
    persistence: "unknown" | "healthy" | "storage-unavailable" | "read-failed" | "write-failed";
    documentCount: number | null;
    lastIndexedAt: number | null;
    rebuildReason:
      | "missing"
      | "version-drift"
      | "corrupt"
      | "read-failed"
      | "load-failed"
      | "storage-unavailable"
      | "folder-rebuild-required"
      | null;
    lastError: string | null;
    lastSuccessfulRestore: {
      outcome: "restored" | "rebuilt";
      at: number;
      documentCount: number;
      detail: string | null;
    } | null;
    lastSuccessfulBuild: {
      outcome: "restored" | "rebuilt";
      at: number;
      documentCount: number;
      detail: string | null;
    } | null;
    detail: string | null;
  };
}

function createMockHealth(overrides: Partial<MockSearchSnapshot["health"]> = {}): MockSearchSnapshot["health"] {
  return {
    outcome: "restored",
    readiness: "ready",
    healthy: true,
    rebuilding: false,
    rebuildRequired: false,
    persistence: "healthy",
    documentCount: 10,
    lastIndexedAt: 1,
    rebuildReason: null,
    lastError: null,
    lastSuccessfulRestore: {
      outcome: "restored",
      at: 1,
      documentCount: 10,
      detail: "restored",
    },
    lastSuccessfulBuild: null,
    detail: "restored",
    ...overrides,
  };
}

const searchMockState = vi.hoisted(() => {
  return {
    indexedInitializeShouldFail: false,
    restoreBarrier: null as Promise<void> | null,
    restoreResult: {
      status: "ready",
      outcome: "restored",
      detail: "restored",
    } as {
      status: "ready" | "building";
      outcome: "restored" | "rebuild-required";
      detail: string | null;
    },
    currentSnapshot: {
      initialized: true,
      disposed: false,
      mode: "indexed",
      status: "ready",
      lastError: null,
      health: createMockHealth(),
    } as MockSearchSnapshot,
    indexedServices: [] as Array<{
      initialize: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
      query: ReturnType<typeof vi.fn>;
      getSnapshot: ReturnType<typeof vi.fn>;
      subscribe: ReturnType<typeof vi.fn>;
      handleVaultMutation: ReturnType<typeof vi.fn>;
      emitSnapshot: (snapshot: MockSearchSnapshot) => void;
    }>,
    managers: [] as Array<{
      restore: ReturnType<typeof vi.fn>;
      rebuildFromSource: ReturnType<typeof vi.fn>;
      syncDocumentStateFromSource: ReturnType<typeof vi.fn>;
      syncDocumentStateCallCount: () => number;
      clearAndReset: ReturnType<typeof vi.fn>;
      getSnapshot: ReturnType<typeof vi.fn>;
      subscribe: ReturnType<typeof vi.fn>;
      initialize: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
      search: ReturnType<typeof vi.fn>;
      handleVaultMutation: ReturnType<typeof vi.fn>;
      markInitializationFailure: ReturnType<typeof vi.fn>;
    }>,
    stores: [] as Array<{ vaultNamespace: string }>,
    buildGuards: [] as Array<{
      canAutoBuild: ReturnType<typeof vi.fn>;
      markBuildStarted: ReturnType<typeof vi.fn>;
      markBuildCompleted: ReturnType<typeof vi.fn>;
      reset: ReturnType<typeof vi.fn>;
    }>,
    /** Automatic builds are permitted unless a test suspends the guard. */
    autoBuildAllowed: true,
  };
});

const obsidianMockState = vi.hoisted(() => {
  return {
    layoutReadyCallback: null as (() => void) | null,
    autoRunLayoutReady: true,
    workspaceCallbacks: {} as Record<string, (...args: unknown[]) => unknown>,
    vaultCallbacks: {} as Record<string, (...args: unknown[]) => void>,
    metadataCacheCallbacks: {} as Record<string, (...args: unknown[]) => unknown>,
    vaultTagsByPath: {} as Record<string, string[]>,
    notices: [] as string[],
    leavesByType: {} as Record<string, unknown[]>,
    targetPickers: [] as Array<{ getItems(): Array<{ leaf: unknown; label: string }>; onChooseItem(item: unknown): void; close(): void }>,
    menus: [] as Array<{
      items: Array<{ title: string; icon: string; onClick: (() => void) | null }>;
      positions: Array<{ x: number; y: number }>;
      dom: { classList: { add: ReturnType<typeof vi.fn> } };
    }>,
  };
});

const editorDropMockState = vi.hoisted(() => ({
  instances: [] as Array<{
    handleDragOver: ReturnType<typeof vi.fn>;
    handleDomDrop: ReturnType<typeof vi.fn>;
    handleWorkspaceEditorDrop: ReturnType<typeof vi.fn>;
    handleEditorChange: ReturnType<typeof vi.fn>;
    handleActiveLeafChange: ReturnType<typeof vi.fn>;
    handleTargetChange: ReturnType<typeof vi.fn>;
    handleVaultMutation: ReturnType<typeof vi.fn>;
    handleDragStart: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock("./services/EditorDropController", () => ({
  EditorDropController: class MockEditorDropController {
    handleDragOver = vi.fn(() => true);
    handleDomDrop = vi.fn(() => true);
    handleWorkspaceEditorDrop = vi.fn(() => true);
    handleEditorChange = vi.fn();
    handleActiveLeafChange = vi.fn();
    handleTargetChange = vi.fn();
    handleVaultMutation = vi.fn();
    handleDragStart = vi.fn();
    captureMenuTargetBeforeActivation = vi.fn();
    dispose = vi.fn();

    constructor() {
      editorDropMockState.instances.push(this);
    }
  },
}));

vi.mock("@codemirror/view", () => ({
  EditorView: {
    domEventHandlers: (handlers: unknown) => handlers,
  },
  dropCursor: () => ({ kind: "drop-cursor" }),
}));

const taskEditingMock = vi.hoisted(() => ({ refresh: vi.fn(), hosts: [] as unknown[] }));
vi.mock("./tasks/editor/register", () => ({
  registerTaskEditing: (host: unknown) => {
    taskEditingMock.hosts.push(host);
    return { refresh: taskEditingMock.refresh };
  },
}));

vi.mock("./search", async () => {
  const preview = await import("./search/search-preview");
  class MockIndexStore {
    vaultNamespace: string;

    constructor(options: { vaultNamespace: string }) {
      this.vaultNamespace = options.vaultNamespace;
      searchMockState.stores.push(this);
    }
  }

  class MockSearchIndexManager {
    private syncDocumentStateCounter = 0;

    restore = vi.fn(async () => {
      if (searchMockState.restoreBarrier) await searchMockState.restoreBarrier;
      return searchMockState.restoreResult;
    });
    rebuildFromSource = vi.fn(async () => undefined);
    syncDocumentStateFromSource = vi.fn(async () => {
      this.syncDocumentStateCounter += 1;
    });
    clearAndReset = vi.fn(async () => ({ outcome: "cleared" as const }));
    getSnapshot = vi.fn(() => searchMockState.currentSnapshot);
    subscribe = vi.fn((listener: (snapshot: MockSearchSnapshot) => void) => {
      listener(searchMockState.currentSnapshot);
      return () => undefined;
    });
    initialize = vi.fn(async () => undefined);
    dispose = vi.fn(() => undefined);
    search = vi.fn(async () => [] as string[]);
    handleVaultMutation = vi.fn(() => undefined);
    markInitializationFailure = vi.fn((error: unknown) => {
      const detail = error instanceof Error ? error.message : "Indexed search initialization failed.";
      searchMockState.currentSnapshot = {
        initialized: true,
        disposed: false,
        mode: "indexed",
        status: "error",
        lastError: detail,
        health: createMockHealth({
          outcome: "failed",
          readiness: "error",
          healthy: false,
          rebuilding: false,
          rebuildRequired: false,
          persistence: "unknown",
          documentCount: null,
          lastIndexedAt: null,
          rebuildReason: null,
          lastError: detail,
          lastSuccessfulRestore: null,
          detail,
        }),
      };
      for (const service of searchMockState.indexedServices) {
        service.emitSnapshot(searchMockState.currentSnapshot);
      }
    });

    constructor() {
      searchMockState.managers.push(this);
    }

    syncDocumentStateCallCount(): number {
      return this.syncDocumentStateCounter;
    }
  }

  class MockIndexedSearchService {
    private listeners = new Set<(snapshot: MockSearchSnapshot) => void>();

    initialize = vi.fn(async () => {
      if (searchMockState.indexedInitializeShouldFail) {
        throw new Error("indexed init failed");
      }
    });

    dispose = vi.fn(() => undefined);

    query = vi.fn(async () => {
      return {
        mode: "indexed",
        status: "ready",
        execution: "indexed-ready",
        orderedPaths: [],
      };
    });
    getSnapshot = vi.fn(() => searchMockState.currentSnapshot);
    subscribe = vi.fn((listener: (snapshot: MockSearchSnapshot) => void) => {
      this.listeners.add(listener);
      listener(searchMockState.currentSnapshot);
      return () => {
        this.listeners.delete(listener);
      };
    });
    handleVaultMutation = vi.fn(() => undefined);

    emitSnapshot(snapshot: MockSearchSnapshot): void {
      searchMockState.currentSnapshot = snapshot;
      for (const listener of this.listeners) {
        listener(snapshot);
      }
    }

    constructor() {
      searchMockState.indexedServices.push(this);
    }
  }

  class MockIndexBuildGuard {
    canAutoBuild = vi.fn(async () => searchMockState.autoBuildAllowed);
    isSuspended = vi.fn(() => !searchMockState.autoBuildAllowed);
    markBuildStarted = vi.fn(async () => undefined);
    markBuildCompleted = vi.fn(async () => undefined);
    reset = vi.fn(async () => undefined);

    constructor() {
      searchMockState.buildGuards.push(this);
    }
  }

  return {
    resolveSearchSnippetLocation: preview.resolveSearchSnippetLocation,
    IndexStore: MockIndexStore,
    SearchIndexManager: MockSearchIndexManager,
    IndexedSearchService: MockIndexedSearchService,
    IndexBuildGuard: MockIndexBuildGuard,
    // Startup index work is idle-deferred in production; run it inline so these
    // tests keep asserting what happens once the idle window arrives.
    scheduleIdleTask: vi.fn((task: () => void) => {
      task();
      return () => undefined;
    }),
    prepareSearchableDocument: vi.fn((input: { path: string; title: string; markdown?: string; mtime: number; ctime: number }) => ({
      path: input.path,
      title: input.title,
      normalizedTitle: input.title.toLowerCase(),
      content: input.markdown ?? "",
      excerpt: input.markdown ?? "",
      folderPath: "",
      mtime: input.mtime,
      ctime: input.ctime,
    })),
  };
});

vi.mock("./CardWorkspaceSettingTab", () => {
  return {
    CardWorkspaceSettingTab: class MockCardWorkspaceSettingTab { refreshSettingDefinitions = vi.fn(); },
  };
});

vi.mock("./view/FolderCardView", () => {
  return {
    FOLDER_CARD_VIEW: "folder-card-view",
    FolderCardView: class MockFolderCardView {
      refreshNavigationMetadata = vi.fn();
      cardScope: unknown = { kind: "folder", path: "", includeSubfolders: true };
      /** Mirrors `ScopeController.getLoadKey() !== null`: false until a load is accepted. */
      loadedScope = false;
      currentStream = true;
      waitForForeground = vi.fn(async () => undefined);
      hasCurrentStream(): boolean { return this.currentStream; }
      getSourceSummary(): string { return "Mock source"; }
      getCardScopes(): unknown[] { return [this.cardScope]; }
      onSearchSnapshot = vi.fn();
      applyUpdateIntent = vi.fn(async () => undefined);
      getCardScope(): unknown {
        return this.cardScope;
      }
      hasLoadedScope(): boolean {
        return this.loadedScope;
      }
      cleanupLifecycle(): void {}
      handleScopeSelection = vi.fn(async (request: { scope: unknown }) => {
        return {
          action: "rejected_invalid" as const,
          scope: request.scope,
          generationChanged: false as const,
          preserveUiState: true as const,
        };
      });
      handleVaultMutation(): { shouldRefresh: false; queueAction: "ignored"; selectedFolderPathAfterRename: null; incrementalResult: null } {
        return {
          shouldRefresh: false,
          queueAction: "ignored",
          selectedFolderPathAfterRename: null,
          incrementalResult: null,
        };
      }
      setSelectedFile(): void {}
      getCurrentFolderPath(): string | null {
        return null;
      }
      async refresh(): Promise<{ action: "started"; inFlightKey: null }> {
        return {
          action: "started",
          inFlightKey: null,
        };
      }
    },
  };
});

vi.mock("./input/QuickInputView", () => ({ QUICK_INPUT_VIEW: "card-workspace-quick-input", QuickInputView: class {} }));
vi.mock("./view/actions/template-actions", () => ({ TemplateActions: class { appendFileMenu() {} } }));

vi.mock("obsidian", async () => {
  const { getFrontMatterInfo } = await vi.importActual<typeof import("./__mocks__/obsidian")>("./__mocks__/obsidian");
  class MockComponent {
    load = vi.fn();
    unload = vi.fn();
    registerDomEvent = vi.fn();
  }
  class MockPlugin {
    app: unknown = null;
    registerView = vi.fn();
    addRibbonIcon = vi.fn((_icon: string, _title: string, _callback: () => void) => ({}));
    addSettingTab = vi.fn();
    addCommand = vi.fn();
    registerHoverLinkSource = vi.fn();
    registerDomEvent = vi.fn();
    registerEditorExtension = vi.fn();
    registerEvent = vi.fn((eventRef: unknown) => eventRef);
    register = vi.fn((_cb: () => void) => undefined);
    loadData = vi.fn(async () => null);
    saveData = vi.fn(async () => undefined);
  }

  class MockNotice {
    constructor(message: string) {
      obsidianMockState.notices.push(message);
    }
  }

  class MockMenu {
    useNativeMenu = true;

    setUseNativeMenu(useNativeMenu: boolean): this {
      this.useNativeMenu = useNativeMenu;
      return this;
    }

    items: Array<{ title: string; icon: string; onClick: (() => void) | null }> = [];
    positions: Array<{ x: number; y: number }> = [];
    dom = {
      classList: {
        add: vi.fn(),
      },
    };

    constructor() {
      obsidianMockState.menus.push(this);
    }

    addItem(configure: (item: {
      setTitle: (title: string) => unknown;
      setIcon: (icon: string) => unknown;
      onClick: (callback: () => void) => unknown;
    }) => void): this {
      const entry = { title: "", icon: "", onClick: null as (() => void) | null };
      const item = {
        setTitle: (title: string) => {
          entry.title = title;
          return item;
        },
        setIcon: (icon: string) => {
          entry.icon = icon;
          return item;
        },
        onClick: (callback: () => void) => {
          entry.onClick = callback;
          return item;
        },
      };
      configure(item);
      this.items.push(entry);
      return this;
    }

    showAtPosition(position: { x: number; y: number }): void {
      this.positions.push(position);
    }
  }

  class MockTAbstractFile {
    path: string;

    constructor(path: string) {
      this.path = path;
    }
  }

  class MockTFile extends MockTAbstractFile {
    extension = "md";
    basename: string;
    stat = {
      ctime: 1,
      mtime: 1,
    };

    constructor(path = "") {
      super(path);
      const leaf = path.split("/").at(-1) ?? "";
      this.basename = leaf.endsWith(".md") ? leaf.slice(0, -3) : leaf;
    }
  }

  class MockTFolder extends MockTAbstractFile {
    name: string;
    children: unknown[] = [];

    constructor(path: string) {
      super(path);
      this.name = path === "" ? "/" : path;
    }
  }

  const debounce = (callback: () => void) => {
    const debounced = (() => {
      callback();
    }) as (() => void) & { cancel: ReturnType<typeof vi.fn> };
    debounced.cancel = vi.fn();
    return debounced;
  };

  const addIcon = vi.fn();
  class MockFuzzySuggestModal {
    setTitle = vi.fn();
    setPlaceholder = vi.fn();
    open(): void { obsidianMockState.targetPickers.push(this as never); }
    close(): void { this.onClose(); }
    onClose(): void {}
  }

  return {
    FuzzySuggestModal: MockFuzzySuggestModal,
    Platform: { isDesktopApp: true, isMacOS: false },
    Plugin: MockPlugin,
    Component: MockComponent,
    Notice: MockNotice,
    Menu: MockMenu,
    addIcon,
    getFrontMatterInfo,
    getIconIds: () => [],
    getAllTags: vi.fn((cache: { path?: string } | null) => {
      return obsidianMockState.vaultTagsByPath[cache?.path ?? ""] ?? null;
    }),
    getLanguage: vi.fn(() => "en"),
    MarkdownView: class MockMarkdownView {
      leaf: unknown;

      constructor(leaf: unknown) {
        this.leaf = leaf;
      }
    },
    View: class MockView { leaf: unknown; },
    TAbstractFile: MockTAbstractFile,
    TFile: MockTFile,
    TFolder: MockTFolder,
    WorkspaceLeaf: class MockWorkspaceLeaf {},
    normalizePath: (path: string) => path.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\/+|\/+$/g, ""),
    debounce,
  };
});

vi.mock("./input/template-editor", () => ({ focusTemplateEditor: vi.fn(), focusTemplateNote: vi.fn(async () => {}) }));
import { focusTemplateEditor, focusTemplateNote } from "./input/template-editor";
import { MarkdownView, Menu, TFile, TFolder } from "obsidian";
import { TemplateActions } from "./view/actions/template-actions";
import { DEFAULT_GROUP_SPEC } from "./card-grouping-settings";
import { getAppStrings } from "./i18n";
import CardWorkspacePlugin from "./main";
import { NoteCreationService } from "./services/NoteCreationService";
import { DEFAULT_SETTINGS } from "./settings";
import { CARD_BACKGROUND_TINTS } from "./card-background";
import { UnsupportedSettingsSchemaError } from "./settings-schema";
import { FolderCardView } from "./view/FolderCardView";
import { createBoxScope, createFolderScope } from "./view/scope";
import { createCardBox } from "./view/card-boxes";

function mutateStoreMemory(plugin: CardWorkspacePlugin, patch: Record<string, unknown>): void {
  const store = (plugin as unknown as { settingsStore: { memory: Record<string, unknown> } }).settingsStore;
  Object.assign(store.memory, patch);
}

function setLastFolderPath(plugin: CardWorkspacePlugin, path: string): void {
  mutateStoreMemory(plugin, { lastFolderPath: path });
}

function createPluginHarness(): {
  plugin: CardWorkspacePlugin;
  app: {
    workspace: {
      on: ReturnType<typeof vi.fn>;
      onLayoutReady: ReturnType<typeof vi.fn>;
      getActiveFile: ReturnType<typeof vi.fn>;
      getLeavesOfType: ReturnType<typeof vi.fn>;
      detachLeavesOfType: ReturnType<typeof vi.fn>;
      getActiveViewOfType: ReturnType<typeof vi.fn>;
      getLeaf: ReturnType<typeof vi.fn>;
      getMostRecentLeaf: ReturnType<typeof vi.fn>;
      createLeafBySplit: ReturnType<typeof vi.fn>;
      openPopoutLeaf?: ReturnType<typeof vi.fn>;
      getLeftLeaf: ReturnType<typeof vi.fn>;
      getRightLeaf: ReturnType<typeof vi.fn>;
      revealLeaf: ReturnType<typeof vi.fn>;
      setActiveLeaf: ReturnType<typeof vi.fn>;
      rootSplit: { id: string };
      leftSplit: { id: string };
      rightSplit: { id: string };
    };
    metadataCache: {
      getFileCache: ReturnType<typeof vi.fn>;
      on: ReturnType<typeof vi.fn>;
    };
    vault: {
      on: ReturnType<typeof vi.fn>;
      getAbstractFileByPath: ReturnType<typeof vi.fn>;
      getFiles: ReturnType<typeof vi.fn>;
      getRoot: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      getMarkdownFiles: ReturnType<typeof vi.fn>;
      cachedRead: ReturnType<typeof vi.fn>;
      adapter: { basePath: string };
      getName: ReturnType<typeof vi.fn>;
    };
  };
} {
  const deviceStorage = new Map<string, unknown>();
  const app = {
    loadLocalStorage: (key: string) => deviceStorage.get(key) ?? null,
    saveLocalStorage: (key: string, data: unknown) => { deviceStorage.set(key, data); },
    workspace: {
      on: vi.fn((eventName: string, callback: (...args: unknown[]) => unknown) => {
        obsidianMockState.workspaceCallbacks[eventName] = callback;
        return { eventName };
      }),
      onLayoutReady: vi.fn((callback: () => void) => {
        obsidianMockState.layoutReadyCallback = callback;
        if (obsidianMockState.autoRunLayoutReady) {
          callback();
        }
      }),
      getActiveFile: vi.fn(() => null),
      getLeavesOfType: vi.fn((type: string) => obsidianMockState.leavesByType[type] ?? []),
      detachLeavesOfType: vi.fn(),
      getActiveViewOfType: vi.fn(() => null),
      getLeaf: vi.fn(() => ({ openFile: vi.fn(async () => undefined) })),
      getMostRecentLeaf: vi.fn(() => null),
      createLeafBySplit: vi.fn(() => ({ openFile: vi.fn(async () => undefined) })),
      openPopoutLeaf: vi.fn(async () => ({ openFile: vi.fn(async () => undefined) })),
      getLeftLeaf: vi.fn(() => ({ setViewState: vi.fn(async () => undefined) })),
      getRightLeaf: vi.fn(() => ({ setViewState: vi.fn(async () => undefined) })),
      revealLeaf: vi.fn(async () => undefined),
      setActiveLeaf: vi.fn(),
      rootSplit: { id: "root-split" },
      leftSplit: { id: "left-split" },
      rightSplit: { id: "right-split" },
    },
    metadataCache: {
      getFileCache: vi.fn((file: { path: string }) => ({ path: file.path })),
      on: vi.fn((eventName: string, callback: (...args: unknown[]) => unknown) => {
        obsidianMockState.metadataCacheCallbacks[eventName] = callback;
        return { eventName };
      }),
    },
    vault: {
      on: vi.fn((eventName: string, callback: (...args: unknown[]) => void) => {
        obsidianMockState.vaultCallbacks[eventName] = callback;
        return { eventName };
      }),
      getAbstractFileByPath: vi.fn(() => null),
      getFiles: vi.fn(() => []),
      getRoot: vi.fn(() => ({ path: "", name: "/", children: [] })),
      create: vi.fn(async () => ({ path: "notes/new.md" })),
      getMarkdownFiles: vi.fn(() => []),
      cachedRead: vi.fn(async () => ""),
      adapter: { basePath: "/vault/base" },
      getName: vi.fn(() => "vault-name"),
    },
  };

  const plugin = new CardWorkspacePlugin({} as never, {} as never);
  (plugin as unknown as { app: unknown }).app = app;

  return { plugin, app };
}

async function waitForPluginLoad(plugin: CardWorkspacePlugin): Promise<void> {
  await (plugin as unknown as { startupPromise: Promise<void> }).startupPromise;
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
}

function getWorkspaceCallback<TArgs extends unknown[]>(eventName: string): (...args: TArgs) => unknown {
  const callback = obsidianMockState.workspaceCallbacks[eventName];
  if (!callback) {
    throw new Error(`Missing workspace callback for ${eventName}`);
  }

  return callback as (...args: TArgs) => unknown;
}

describe("CardWorkspacePlugin settings update intents", () => {
  afterEach(() => {
    obsidianMockState.leavesByType = {};
  });

  function attachView(): {
    plugin: CardWorkspacePlugin;
    view: FolderCardView & { applyUpdateIntent: ReturnType<typeof vi.fn> };
  } {
    const { plugin } = createPluginHarness();
    const ViewCtor = FolderCardView as unknown as {
      new (): FolderCardView & { applyUpdateIntent: ReturnType<typeof vi.fn> };
    };
    const view = new ViewCtor();
    obsidianMockState.leavesByType["folder-card-view"] = [{ view }];
    return { plugin, view };
  }

  it("does not update views when a patch has no semantic difference", async () => {
    const { plugin, view } = attachView();

    await plugin.saveSettings({ previewLines: plugin.getSettings().previewLines });

    expect(view.applyUpdateIntent).not.toHaveBeenCalled();
  });

  it("persists clearing the final card color and immediately updates the view", async () => {
    const { plugin, view } = attachView();
    await plugin.saveSettings({ cardBackgroundOverrides: { "editing.md": "red" } });
    view.applyUpdateIntent.mockClear();
    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;
    saveData.mockClear();

    const pending = plugin.saveSettings({ cardBackgroundOverrides: {} });
    expect(plugin.getSettings().cardBackgroundOverrides).toEqual({});
    expect(view.applyUpdateIntent).toHaveBeenCalledExactlyOnceWith("patch", "settings-change");
    await pending;
    expect(saveData).toHaveBeenCalledTimes(1);
    expect(saveData.mock.calls[0]?.[0]).toMatchObject({ userData: { cardBackgroundOverrides: {} } });
  });

  it("dispatches rehydrate when previewLines changes", async () => {
    const { plugin, view } = attachView();

    await plugin.saveSettings({ previewLines: plugin.getSettings().previewLines + 1 });

    expect(view.applyUpdateIntent).toHaveBeenCalledWith("rehydrate", "settings-change");
  });

  it("commits a chooser-shaped cross-layer patch as one whole-document save", async () => {
    const { plugin, view } = attachView();
    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;
    saveData.mockClear();

    await plugin.saveSettings({
      visiblePropertyKeys: ["status"],
      expandedPropertyKeys: ["status"],
      filter: { properties: [{ key: "status", values: [{ kind: "text", value: "open" }] }] },
    });

    expect(saveData).toHaveBeenCalledTimes(1);
    const persisted = saveData.mock.calls[0]?.[0] as {
      preferences: { visiblePropertyKeys: string[] };
      workspace: { expandedPropertyKeys: string[]; filterProperties: unknown };
    };
    expect(persisted.preferences.visiblePropertyKeys).toEqual(["status"]);
    expect(persisted.workspace.expandedPropertyKeys).toEqual(["status"]);
    expect(persisted.workspace.filterProperties).toEqual([
      { key: "status", values: [{ kind: "text", value: "open" }] },
    ]);
    // The clause change drives reproject even though the key enablement alone is patch.
    expect(view.applyUpdateIntent).toHaveBeenCalledWith("reproject", "settings-change");
  });

  it("dispatches a visible-key-only patch without touching card projection", async () => {
    const { plugin, view } = attachView();

    await plugin.saveSettings({ visiblePropertyKeys: ["status"] });

    expect(view.applyUpdateIntent).toHaveBeenCalledWith("patch", "settings-change");
    expect(plugin.getSettings().visiblePropertyKeys).toEqual(["status"]);
  });

  it("dispatches reproject when a property filter clause changes", async () => {
    const { plugin, view } = attachView();
    await plugin.saveSettings({ visiblePropertyKeys: ["status"] });
    view.applyUpdateIntent.mockClear();

    await plugin.saveSettings({
      filter: { properties: [{ key: "status", values: [{ kind: "missing" }] }] },
    });

    expect(view.applyUpdateIntent).toHaveBeenCalledWith("reproject", "settings-change");
  });

  it("dispatches a section-collapse patch before persistence resolves", async () => {
    const { plugin, view } = attachView();
    let releasePersistence!: () => void;
    const persistence = new Promise<void>((resolve) => {
      releasePersistence = resolve;
    });
    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;
    saveData.mockImplementationOnce(() => persistence);

    const pending = plugin.saveSettings({
      sectionCollapsed: { folders: !plugin.getSettings().sectionCollapsed.folders },
    });

    expect(saveData).toHaveBeenCalledTimes(1);
    expect(view.applyUpdateIntent).toHaveBeenCalledWith("patch", "settings-change");

    releasePersistence();
    await pending;
    expect(view.applyUpdateIntent).toHaveBeenCalledTimes(1);
  });

  it("dispatches the strongest intent when several settings change", async () => {
    const { plugin, view } = attachView();

    await plugin.saveSettings({
      sort: { field: "name" },
      includeSubfolders: !plugin.getSettings().includeSubfolders,
    });

    expect(view.applyUpdateIntent).toHaveBeenCalledWith("reload", "settings-change");
  });

  it("keeps the stronger intent for mixed projection and presentation changes", async () => {
    const { plugin, view } = attachView();

    await plugin.saveSettings({
      sort: { field: "name" },
      cardCornerRadius: "compact",
    });

    expect(view.applyUpdateIntent).toHaveBeenCalledWith("reproject", "settings-change");
  });

  it("dispatches box changes independently for each view runtime scope", async () => {
    const { plugin } = createPluginHarness();
    const ViewCtor = FolderCardView as unknown as {
      new (): {
        cardScope: unknown;
        applyUpdateIntent: ReturnType<typeof vi.fn>;
      };
    };
    const viewX = new ViewCtor();
    const viewY = new ViewCtor();
    viewX.cardScope = { kind: "box", boxId: "box-x" };
    viewY.cardScope = { kind: "box", boxId: "box-y" };
    obsidianMockState.leavesByType["folder-card-view"] = [{ view: viewX }, { view: viewY }];
    const baseBox = (id: string) => ({
      id,
      name: id,
      rules: [],
      manualPaths: [],
      excludedPaths: [],
      pinnedPaths: [],
      sort: { field: "mtime" as const, direction: "desc" as const },
      group: { ...DEFAULT_GROUP_SPEC },
    });

    await plugin.saveSettings({ boxes: [baseBox("box-x"), baseBox("box-y")] });
    await plugin.saveSettings({ activeBoxId: "box-y" });
    viewX.applyUpdateIntent.mockClear();
    viewY.applyUpdateIntent.mockClear();

    await plugin.saveSettings({
      boxes: [
        { ...baseBox("box-x"), manualPaths: ["notes/member.md"] },
        baseBox("box-y"),
      ],
    });

    expect(plugin.getSettings().activeBoxId).toBe("box-y");
    expect(viewX.applyUpdateIntent).toHaveBeenLastCalledWith("reload", "settings-change");
    expect(viewY.applyUpdateIntent).toHaveBeenLastCalledWith("patch", "settings-change");

    viewX.applyUpdateIntent.mockClear();
    viewY.applyUpdateIntent.mockClear();
    await plugin.saveSettings({
      boxes: [
        {
          ...baseBox("box-x"),
          manualPaths: ["notes/member.md"],
          sort: { field: "name", direction: "asc" },
        },
        baseBox("box-y"),
      ],
    });

    expect(viewX.applyUpdateIntent).toHaveBeenLastCalledWith("reproject", "settings-change");
    expect(viewY.applyUpdateIntent).toHaveBeenLastCalledWith("patch", "settings-change");
  });
});

describe("CardWorkspacePlugin scope dispatch and projection ownership", () => {
  type MockFolderCardView = {
    applyUpdateIntent: ReturnType<typeof vi.fn>;
    handleScopeSelection: ReturnType<typeof vi.fn>;
    handleVaultMutation: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
    cardScope?: unknown;
  };

  afterEach(() => {
    obsidianMockState.leavesByType = {};
    vi.restoreAllMocks();
  });

  function createMockView(): MockFolderCardView {
    const ViewCtor = FolderCardView as unknown as {
      new (): MockFolderCardView;
    };
    const view = new ViewCtor();
    view.handleVaultMutation = vi.fn(() => ({
      shouldRefresh: false,
      queueAction: "ignored",
      selectedFolderPathAfterRename: null,
      incrementalResult: null,
    }));
    view.refresh = vi.fn(async () => ({ action: "started", inFlightKey: null }));
    return view;
  }

  function attachViews(...views: MockFolderCardView[]): void {
    obsidianMockState.leavesByType["folder-card-view"] = views.map((view) => ({ view }));
  }

  function subscribeViewToVaultEvents(
    plugin: CardWorkspacePlugin,
    view: MockFolderCardView,
  ): void {
    plugin.subscribeVaultEvents((event) => {
      (view.handleVaultMutation as unknown as (payload: unknown) => unknown)(event);
    });
  }

  function createFolder(path: string): TFolder {
    const FolderCtor = TFolder as unknown as { new (folderPath: string): TFolder };
    return new FolderCtor(path);
  }

  function dispatchFolderRename(
    plugin: CardWorkspacePlugin,
    oldPath: string,
    path: string,
  ): void {
    (plugin as unknown as { registerVaultEventListeners: () => void }).registerVaultEventListeners();
    (plugin as unknown as {
      dispatchVaultMutation: (event: {
        eventType: "rename";
        path: string;
        oldPath: string;
        isFolder: true;
        fileKind: null;
      }) => void;
    }).dispatchVaultMutation({
      eventType: "rename",
      path,
      oldPath,
      isFolder: true,
      fileKind: null,
    });
  }

  it("passes an explicit folder CardScope end-to-end without caller persistence", async () => {
    const { plugin, app } = createPluginHarness();
    const view = createMockView();
    attachViews(view);
    const notes = createFolder("notes");
    app.vault.getAbstractFileByPath.mockReturnValue(notes);
    view.handleScopeSelection.mockImplementation(async (request: { scope: unknown }) => ({
      action: "started",
      scope: request.scope,
      generationChanged: true,
      preserveUiState: false,
    }));
    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;
    saveData.mockClear();

    await plugin.selectFolderByPath("notes", "panel-picker");

    expect(view.handleScopeSelection).toHaveBeenCalledWith(expect.objectContaining({
      scope: createFolderScope("notes", plugin.getSettings().includeSubfolders),
      source: "panel-picker",
    }));
    expect(saveData).not.toHaveBeenCalled();
  });

  it("retains mobile sequential broadcast and returns the first accepted selection", async () => {
    const { plugin } = createPluginHarness();
    const first = createMockView();
    const second = createMockView();
    attachViews(first, second);
    let releaseFirst!: () => void;
    const firstPending = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    first.handleScopeSelection.mockImplementation(async (request: { scope: unknown }) => {
      await firstPending;
      return {
        action: "started",
        scope: request.scope,
        generationChanged: true,
        preserveUiState: false,
      };
    });
    second.handleScopeSelection.mockImplementation(async (request: { scope: unknown }) => ({
      action: "rejected_invalid",
      scope: request.scope,
      generationChanged: false,
      preserveUiState: true,
    }));
    const scope = createBoxScope("box-1");
    const request = (plugin as any).createSelectionRequest(scope, "programmatic");

    const dispatched = (plugin as any).dispatchSelectionRequest(request);
    expect(second.handleScopeSelection).not.toHaveBeenCalled();
    releaseFirst();

    await expect(dispatched).resolves.toMatchObject({ action: "started", scope });
    expect(second.handleScopeSelection).toHaveBeenCalledTimes(1);
  });

  it("leaves desktop restored source loading to the leaf and clears the legacy activeBoxId projection", async () => {
    const { plugin, app } = createPluginHarness();
    const view = createMockView();
    attachViews(view);
    const notes = createFolder("notes");
    app.vault.getAbstractFileByPath.mockReturnValue(notes);
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      lastFolderPath: "notes",
      activeBoxId: "box-1",
    });

    plugin.onload();
    await waitForPluginLoad(plugin);
    expect(plugin.getSettings().activeBoxId).toBeNull();
    expect(view.handleScopeSelection).not.toHaveBeenCalled();
    expect((view as any).waitForForeground).toHaveBeenCalledOnce();
  });

  it("shares navigation hiding across every open scope synchronously and flushes failed writes on retry", async () => {
    const { plugin } = createPluginHarness();
    const first = createMockView(), second = createMockView();
    second.cardScope = createBoxScope("box-1");
    attachViews(first, second);
    const save = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;
    save.mockRejectedValueOnce(new Error("disk failed"));
    const patch = { hiddenFolderPaths: ["A"], hiddenTagPaths: ["work"], hiddenNavSections: ["folders" as const] };
    const pending = plugin.saveSettings(patch);
    expect(first.applyUpdateIntent).toHaveBeenCalledExactlyOnceWith("patch", "settings-change");
    expect(second.applyUpdateIntent).toHaveBeenCalledExactlyOnceWith("patch", "settings-change");
    expect(plugin.getSettings()).toMatchObject(patch);
    await expect(pending).rejects.toThrow("disk failed");
    await plugin.saveSettings(patch);
    const beforeFlush = save.mock.calls.length;
    await plugin.flushSettings();
    expect(save.mock.calls.length).toBe(beforeFlush + 1);
    expect(first.applyUpdateIntent).toHaveBeenCalledTimes(1);
    expect(second.applyUpdateIntent).toHaveBeenCalledTimes(1);
  });

  it("fans saved folder orders out to every open view as a patch", async () => {
    const { plugin } = createPluginHarness();
    const first = createMockView(), second = createMockView();
    attachViews(first, second);
    await plugin.saveSettings({ folderSiblingOrders: { "": ["B", "A"] } });
    expect(plugin.getSettings().folderSiblingOrders).toEqual({ "": ["B", "A"] });
    expect(first.applyUpdateIntent).toHaveBeenCalledExactlyOnceWith("patch", "settings-change");
    expect(second.applyUpdateIntent).toHaveBeenCalledExactlyOnceWith("patch", "settings-change");
    await plugin.saveSettings({ folderSiblingOrders: {} });
    expect(plugin.getSettings().folderSiblingOrders).toEqual({});
    expect(first.applyUpdateIntent).toHaveBeenCalledTimes(2);
    expect(second.applyUpdateIntent).toHaveBeenCalledTimes(2);
  });

  it("fans expansion-only patches out synchronously to every open view", async () => {
    const { plugin } = createPluginHarness();
    const first = createMockView();
    const second = createMockView();
    attachViews(first, second);

    const pending = plugin.saveSettings({ expandedFolderPaths: ["Notes"] });
    expect(plugin.getSettings().expandedFolderPaths).toEqual(["Notes"]);
    expect(first.applyUpdateIntent).toHaveBeenCalledWith("patch", "settings-change");
    expect(second.applyUpdateIntent).toHaveBeenCalledWith("patch", "settings-change");
    await pending;
  });

  it("V27b-6 reconciles the projection independently of viewed scopes, including all-box views", async () => {
    const { plugin } = createPluginHarness();
    const viewA = createMockView();
    const viewB = createMockView();
    viewA.cardScope = createBoxScope("box-a");
    viewB.cardScope = createBoxScope("box-b");
    attachViews(viewA, viewB);
    setLastFolderPath(plugin, "B/deep");

    dispatchFolderRename(plugin, "A", "renamed-A");
    await Promise.resolve();
    expect(plugin.getSettings().lastFolderPath).toBe("B/deep");

    dispatchFolderRename(plugin, "B", "renamed-B");
    await vi.waitFor(() => expect(plugin.getSettings().lastFolderPath).toBe("renamed-B/deep"));
  });

  it("V27b-7 rewrites X/b from the projection rather than the first view's X/a", async () => {
    const { plugin } = createPluginHarness();
    const viewA = createMockView();
    const viewB = createMockView();
    viewA.cardScope = createFolderScope("X/a", true);
    viewB.cardScope = createFolderScope("X/b", true);
    viewA.handleVaultMutation.mockReturnValue({
      shouldRefresh: false,
      queueAction: "ignored",
      selectedFolderPathAfterRename: "Y/a",
      incrementalResult: null,
    });
    attachViews(viewA, viewB);
    setLastFolderPath(plugin, "X/b");

    dispatchFolderRename(plugin, "X", "Y");

    await vi.waitFor(() => expect(plugin.getSettings().lastFolderPath).toBe("Y/b"));
  });

  it("V27b-8 catches and warns on transitional projection persistence rejection", async () => {
    const { plugin } = createPluginHarness();
    const view = createMockView();
    attachViews(view);
    setLastFolderPath(plugin, "X/b");
    vi.spyOn(plugin, "saveSettings").mockRejectedValue(new Error("disk unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);

    try {
      (plugin as unknown as { registerVaultEventListeners: () => void }).registerVaultEventListeners();
      subscribeViewToVaultEvents(plugin, view);
      expect(() => dispatchFolderRename(plugin, "X", "Y")).not.toThrow();
      await vi.waitFor(() => {
        expect(warn).toHaveBeenCalledWith(
          "[Card Workspace] Vault event listener failed.",
          expect.objectContaining({ message: "disk unavailable" }),
        );
      });
      expect(unhandled).not.toHaveBeenCalled();
      await vi.waitFor(() => {
        expect(view.handleVaultMutation).toHaveBeenCalled();
      });
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("V52 records C12 order scopePath → pinnedPaths → boxes → favorites → tagPrune → search → views", async () => {
    const { plugin } = createPluginHarness();
    const view = createMockView();
    attachViews(view);
    setLastFolderPath(plugin, "X/b");
    const internals = plugin as unknown as {
      registerVaultEventListeners: () => void;
      vaultEventBus: {
        publish: (event: {
          eventType: "rename";
          path: string;
          oldPath: string;
          isFolder: true;
          fileKind: null;
        }) => Promise<void>;
      };
      reconcileLastFolderPath: (event: unknown) => Promise<void>;
      pinnedPathReconciler: { onStep?: (step: string) => void };
      boxReconciler: { onStep?: (step: string) => void };
      favoriteReconciler: { onStep?: (step: string) => void };
      searchCoordinator: { applyVaultMutation: (event: unknown) => void };
    };
    internals.registerVaultEventListeners();

    const steps: string[] = [];
    const originalScope = internals.reconcileLastFolderPath.bind(plugin);
    vi.spyOn(internals, "reconcileLastFolderPath").mockImplementation(async (event) => {
      steps.push("scopePath");
      return originalScope(event);
    });
    internals.pinnedPathReconciler.onStep = (step) => steps.push(step);
    internals.boxReconciler.onStep = (step) => steps.push(step);
    internals.favoriteReconciler.onStep = (step) => steps.push(step);
    const originalSearch = internals.searchCoordinator.applyVaultMutation.bind(internals.searchCoordinator);
    vi.spyOn(internals.searchCoordinator, "applyVaultMutation").mockImplementation((event) => {
      steps.push("search");
      return originalSearch(event);
    });
    view.handleVaultMutation.mockImplementation(() => {
      steps.push("views");
      return {
        shouldRefresh: false,
        queueAction: "ignored",
        selectedFolderPathAfterRename: null,
        incrementalResult: null,
      };
    });
    subscribeViewToVaultEvents(plugin, view);

    await internals.vaultEventBus.publish({
      eventType: "rename",
      path: "Y",
      oldPath: "X",
      isFolder: true,
      fileKind: null,
    });

    expect(steps).toEqual(["scopePath", "pinnedPaths", "boxes", "favorites", "tagPrune", "search", "views"]);
  });

  it("V52 isolates L-scopePath saveSettings rejection so the other six steps still run", async () => {
    const { plugin } = createPluginHarness();
    const view = createMockView();
    attachViews(view);
    setLastFolderPath(plugin, "X/b");
    vi.spyOn(plugin, "saveSettings").mockRejectedValue(new Error("disk unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);

    const internals = plugin as unknown as {
      registerVaultEventListeners: () => void;
      vaultEventBus: {
        publish: (event: {
          eventType: "rename";
          path: string;
          oldPath: string;
          isFolder: true;
          fileKind: null;
        }) => Promise<void>;
      };
      reconcileLastFolderPath: (event: unknown) => Promise<void>;
      pinnedPathReconciler: { onStep?: (step: string) => void };
      boxReconciler: { onStep?: (step: string) => void };
      favoriteReconciler: { onStep?: (step: string) => void };
      searchCoordinator: { applyVaultMutation: (event: unknown) => void };
    };
    internals.registerVaultEventListeners();

    const steps: string[] = [];
    const originalScope = internals.reconcileLastFolderPath.bind(plugin);
    vi.spyOn(internals, "reconcileLastFolderPath").mockImplementation(async (event) => {
      steps.push("scopePath");
      return originalScope(event);
    });
    internals.pinnedPathReconciler.onStep = (step) => steps.push(step);
    internals.boxReconciler.onStep = (step) => steps.push(step);
    internals.favoriteReconciler.onStep = (step) => steps.push(step);
    const originalSearch = internals.searchCoordinator.applyVaultMutation.bind(internals.searchCoordinator);
    vi.spyOn(internals.searchCoordinator, "applyVaultMutation").mockImplementation((event) => {
      steps.push("search");
      return originalSearch(event);
    });
    view.handleVaultMutation.mockImplementation(() => {
      steps.push("views");
      return {
        shouldRefresh: false,
        queueAction: "ignored",
        selectedFolderPathAfterRename: null,
        incrementalResult: null,
      };
    });
    subscribeViewToVaultEvents(plugin, view);

    try {
      await expect(
        internals.vaultEventBus.publish({
          eventType: "rename",
          path: "Y",
          oldPath: "X",
          isFolder: true,
          fileKind: null,
        }),
      ).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        "[Card Workspace] Vault event listener failed.",
        expect.objectContaining({ message: "disk unavailable" }),
      );
      expect(steps).toEqual(["scopePath", "pinnedPaths", "boxes", "favorites", "tagPrune", "search", "views"]);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("V53 view listener observes reconciled boxes and favorites, not pre-reconcile paths", async () => {
    const { plugin } = createPluginHarness();
    mutateStoreMemory(plugin, {
      boxes: [{
        id: "box-1",
        name: "Inbox",
        rules: [],
        manualPaths: ["Projects/A.md"],
        excludedPaths: [],
        pinnedPaths: [],
        sort: { field: "mtime", direction: "desc" },
        group: { ...DEFAULT_GROUP_SPEC },
      }],
      favorites: [{ kind: "folder", ref: "Projects" }],
    });
    const internals = plugin as unknown as {
      registerVaultEventListeners: () => void;
      vaultEventBus: {
        publish: (event: {
          eventType: "rename";
          path: string;
          oldPath: string;
          isFolder: true;
          fileKind: null;
        }) => Promise<void>;
      };
    };
    internals.registerVaultEventListeners();

    let observedManualPaths: string[] | null = null;
    let observedFavorites: Array<{ kind: string; ref: string }> | null = null;
    plugin.subscribeVaultEvents(() => {
      const settings = plugin.getSettings();
      observedManualPaths = settings.boxes[0]?.manualPaths ?? [];
      observedFavorites = settings.favorites;
    });

    await internals.vaultEventBus.publish({
      eventType: "rename",
      path: "Work",
      oldPath: "Projects",
      isFolder: true,
      fileKind: null,
    });

    expect(observedManualPaths).toEqual(["Work/A.md"]);
    expect(observedFavorites).toEqual([{ kind: "folder", ref: "Work" }]);
  });

  it("reconciles global pinned paths through vault rename/delete and reprojects open views", async () => {
    const { plugin } = createPluginHarness();
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      pinnedPaths: ["Projects/A.md", "Projects/pin.md", "Other.md"],
    });
    const folderView = createMockView();
    const boxView = createMockView();
    boxView.cardScope = createBoxScope("box-1");
    attachViews(folderView, boxView);

    plugin.onload();
    await waitForPluginLoad(plugin);
    expect(plugin.getSettings().pinnedPaths).toEqual(["Projects/A.md", "Projects/pin.md", "Other.md"]);

    const workFolder = createFolder("Work");
    obsidianMockState.vaultCallbacks.rename?.(workFolder, "Projects");

    await vi.waitFor(() => {
      expect(plugin.getSettings().pinnedPaths).toEqual(["Work/A.md", "Work/pin.md", "Other.md"]);
    });
    // Global pin changes reproject folder views; the box view harmlessly receives
    // the same intent while continuing to use its Box-local pins.
    expect(folderView.applyUpdateIntent).toHaveBeenCalledWith("reproject", "settings-change");
    expect(boxView.applyUpdateIntent).toHaveBeenCalledWith("reproject", "settings-change");

    folderView.applyUpdateIntent.mockClear();
    boxView.applyUpdateIntent.mockClear();
    obsidianMockState.vaultCallbacks.delete?.(workFolder);

    await vi.waitFor(() => {
      expect(plugin.getSettings().pinnedPaths).toEqual(["Other.md"]);
    });
    expect(folderView.applyUpdateIntent).toHaveBeenCalledWith("reproject", "settings-change");
    expect(boxView.applyUpdateIntent).toHaveBeenCalledWith("reproject", "settings-change");
  });

  it("leaves a pinned file untouched when only a prefix lookalike folder is renamed", async () => {
    const { plugin } = createPluginHarness();
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      pinnedPaths: ["Projected/B.md", "Other.md"],
    });

    plugin.onload();
    await waitForPluginLoad(plugin);

    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;
    saveData.mockClear();
    obsidianMockState.vaultCallbacks.rename?.(createFolder("Project2"), "Project");

    // No pin lives at or under "Project", so nothing may be written or changed.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(plugin.getSettings().pinnedPaths).toEqual(["Projected/B.md", "Other.md"]);
    expect(saveData).not.toHaveBeenCalled();
  });

  it("isolates global-pin saveSettings rejection so later listeners still run", async () => {
    const { plugin } = createPluginHarness();
    mutateStoreMemory(plugin, { pinnedPaths: ["X/a.md"] });
    vi.spyOn(plugin, "saveSettings").mockRejectedValue(new Error("disk unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);

    const internals = plugin as unknown as {
      registerVaultEventListeners: () => void;
      vaultEventBus: {
        publish: (event: {
          eventType: "rename";
          path: string;
          oldPath: string;
          isFolder: true;
          fileKind: null;
        }) => Promise<void>;
      };
      pinnedPathReconciler: { onStep?: (step: string) => void };
      boxReconciler: { onStep?: (step: string) => void };
    };
    internals.registerVaultEventListeners();

    const steps: string[] = [];
    internals.pinnedPathReconciler.onStep = (step) => steps.push(step);
    internals.boxReconciler.onStep = (step) => steps.push(step);

    try {
      await expect(
        internals.vaultEventBus.publish({
          eventType: "rename",
          path: "Y",
          oldPath: "X",
          isFolder: true,
          fileKind: null,
        }),
      ).resolves.toBeUndefined();
      expect(steps).toEqual(["pinnedPaths", "boxes"]);
      expect(warn).toHaveBeenCalledWith(
        "[Card Workspace] Vault event listener failed.",
        expect.objectContaining({ message: "disk unavailable" }),
      );
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
      warn.mockRestore();
    }
  });
});

describe("CardWorkspacePlugin activateView", () => {
  beforeEach(() => { obsidianMockState.leavesByType = {}; });

  function createView(): FolderCardView {
    const ViewCtor = FolderCardView as unknown as { new (): FolderCardView };
    return new ViewCtor();
  }

  it("creates the panel in the left sidebar when no card view leaf exists", async () => {
    const { plugin, app } = createPluginHarness();
    const view = createView();
    const leaf = { view: null as unknown, setViewState: vi.fn(async () => { leaf.view = view; }) };
    app.workspace.getLeftLeaf.mockReturnValue(leaf);

    await expect((plugin as unknown as { activateView: () => Promise<FolderCardView | null> }).activateView()).resolves.toBe(view);

    expect(app.workspace.getLeftLeaf).toHaveBeenCalledWith(false);
    expect(app.workspace.getRightLeaf).not.toHaveBeenCalled();
    expect(leaf.setViewState).toHaveBeenCalledWith({
      type: "folder-card-view",
      active: true,
    });
    expect(app.workspace.revealLeaf).toHaveBeenCalledWith(leaf);
    expect(app.workspace.setActiveLeaf).toHaveBeenCalledWith(leaf, { focus: false });
  });

  it("registers a ribbon entry point that activates the view", async () => {
    const { plugin, app } = createPluginHarness();
    const existingLeaf = { view: createView(), setViewState: vi.fn(async () => undefined) };
    obsidianMockState.leavesByType["folder-card-view"] = [existingLeaf];
    const globals = globalThis as unknown as { document?: unknown; activeDocument?: unknown };
    globals.document = {};
    globals.activeDocument = globals.document;

    try {
      plugin.onload();
      await waitForPluginLoad(plugin);

      const addRibbonIcon = (plugin as unknown as { addRibbonIcon: ReturnType<typeof vi.fn> }).addRibbonIcon;
      expect(addRibbonIcon).toHaveBeenCalledTimes(1);
      const [icon, title, callback] = addRibbonIcon.mock.calls[0] as [string, string, () => void];
      expect(icon).toBe("card-workspace");
      expect(title).toBe("Open Card Workspace");

      callback();
      await Promise.resolve();

      await vi.waitFor(() => expect(app.workspace.setActiveLeaf).toHaveBeenCalledWith(existingLeaf, { focus: false }));
    } finally {
      Reflect.deleteProperty(globals, "activeDocument");
      Reflect.deleteProperty(globals, "document");
    }
  });

  it("reuses an existing card view leaf before creating a new sidebar leaf", async () => {
    const { plugin, app } = createPluginHarness();
    const existingLeaf = { view: createView(), setViewState: vi.fn(async () => undefined) };
    obsidianMockState.leavesByType["folder-card-view"] = [existingLeaf];

    await (plugin as unknown as { activateView: () => Promise<void> }).activateView();

    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
    expect(existingLeaf.setViewState).not.toHaveBeenCalled();
    expect(app.workspace.revealLeaf).toHaveBeenCalledWith(existingLeaf);
    expect(app.workspace.setActiveLeaf).toHaveBeenCalledWith(existingLeaf, { focus: false });
  });

  it("loads only the selected deferred leaf before returning its checked view", async () => {
    const { plugin, app } = createPluginHarness();
    const view = createView();
    const first = { view: {}, loadIfDeferred: vi.fn(async () => { first.view = view; }) };
    const second = { view: {}, loadIfDeferred: vi.fn(async () => undefined) };
    obsidianMockState.leavesByType["folder-card-view"] = [first, second];

    const activation = (plugin as any).activateView();
    const picker = obsidianMockState.targetPickers.at(-1)!;
    expect(first.loadIfDeferred).not.toHaveBeenCalled();
    expect(second.loadIfDeferred).not.toHaveBeenCalled();
    picker.onChooseItem(picker.getItems()[0]);
    picker.close();
    await expect(activation).resolves.toBe(view);

    expect(first.loadIfDeferred).toHaveBeenCalledTimes(1);
    expect(second.loadIfDeferred).not.toHaveBeenCalled();
    expect(app.workspace.setActiveLeaf).toHaveBeenCalledWith(first, { focus: false });
  });

  it("does not start deferred loading after unload wins a delayed reveal", async () => {
    obsidianMockState.autoRunLayoutReady = false;
    const { plugin, app } = createPluginHarness();
    const reveal = deferred<void>();
    const leaf = { view: {}, loadIfDeferred: vi.fn(async () => undefined) };
    obsidianMockState.leavesByType["folder-card-view"] = [leaf];
    app.workspace.revealLeaf.mockReturnValueOnce(reveal.promise);
    plugin.onload();
    await waitForPluginLoad(plugin);

    const activation = (plugin as any).activateView();
    await vi.waitFor(() => expect(app.workspace.revealLeaf).toHaveBeenCalledWith(leaf));
    plugin.onunload();
    reveal.resolve();

    await expect(activation).resolves.toBeNull();
    expect(leaf.loadIfDeferred).not.toHaveBeenCalled();
    expect(app.workspace.setActiveLeaf).not.toHaveBeenCalled();
  });

  it("returns null for no left leaf, a wrong loaded view, or deferred-load rejection", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const missing = createPluginHarness();
    missing.app.workspace.getLeftLeaf.mockReturnValue(null);
    await expect((missing.plugin as any).activateView()).resolves.toBeNull();

    const wrong = createPluginHarness();
    obsidianMockState.leavesByType["folder-card-view"] = [{ view: {} }];
    await expect((wrong.plugin as any).activateView()).resolves.toBeNull();
    expect(wrong.app.workspace.setActiveLeaf).not.toHaveBeenCalled();

    const rejected = createPluginHarness();
    obsidianMockState.leavesByType["folder-card-view"] = [{
      view: {}, loadIfDeferred: vi.fn(async () => { throw new Error("deferred failed"); }),
    }];
    await expect((rejected.plugin as any).activateView()).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "[Card Workspace] View activation failed.", expect.objectContaining({ message: "deferred failed" }),
    );
  });
});

describe("CardWorkspacePlugin startup leaf suppression and guaranteed scope load", () => {
  type ScopeLoadingView = FolderCardView & {
    loadedScope: boolean;
    handleScopeSelection: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    obsidianMockState.layoutReadyCallback = null;
    obsidianMockState.autoRunLayoutReady = true;
    obsidianMockState.leavesByType = {};
    obsidianMockState.targetPickers = [];
    vi.clearAllMocks();
  });

  afterEach(() => {
    obsidianMockState.leavesByType = {};
  });

  function createFolder(path: string): TFolder {
    return new (TFolder as unknown as { new (folderPath: string): TFolder })(path);
  }

  /** A view whose accepted load flips `hasLoadedScope()`, as `ScopeController` does. */
  function createScopeLoadingView(): ScopeLoadingView {
    const view = new (FolderCardView as unknown as { new (): ScopeLoadingView })();
    view.handleScopeSelection.mockImplementation(async (request: { scope: unknown }) => {
      view.loadedScope = true;
      return {
        action: "started" as const,
        scope: request.scope,
        generationChanged: true as const,
        preserveUiState: false as const,
      };
    });
    return view;
  }

  function loadedScopes(view: ScopeLoadingView): unknown[] {
    return view.handleScopeSelection.mock.calls.map(([request]) => (request as { scope: unknown }).scope);
  }

  function getRibbonCallback(plugin: CardWorkspacePlugin): () => void {
    const addRibbonIcon = (plugin as unknown as { addRibbonIcon: ReturnType<typeof vi.fn> }).addRibbonIcon;
    const callback = addRibbonIcon.mock.calls[0]?.[2] as (() => void) | undefined;
    if (!callback) {
      throw new Error("Missing ribbon callback");
    }
    return callback;
  }

  function latestHandledRequestId(plugin: CardWorkspacePlugin): number {
    return (plugin as unknown as { latestHandledRequestId: number }).latestHandledRequestId;
  }

  it("V22 creates no leaf and dispatches no scope when startup finds no card view", async () => {
    const { plugin, app } = createPluginHarness();
    // A resolvable root proves suppression comes from the missing leaf, not a missing folder.
    app.vault.getRoot.mockReturnValue(createFolder(""));

    plugin.onload();
    await waitForPluginLoad(plugin);

    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
    expect(app.workspace.revealLeaf).not.toHaveBeenCalled();
    expect(app.workspace.setActiveLeaf).not.toHaveBeenCalled();
    expect(latestHandledRequestId(plugin)).toBe(0);
  });

  it("V23 loads the persisted folder scope once when the ribbon opens the first leaf", async () => {
    const { plugin, app } = createPluginHarness();
    const view = createScopeLoadingView();
    const leaf = {
      view: null as unknown,
      setViewState: vi.fn(async () => {
        leaf.view = view;
        obsidianMockState.leavesByType["folder-card-view"] = [leaf];
      }),
    };
    app.workspace.getLeftLeaf.mockReturnValue(leaf);
    app.vault.getAbstractFileByPath.mockReturnValue(createFolder("notes"));
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      lastFolderPath: "notes",
    });

    plugin.onload();
    await waitForPluginLoad(plugin);
    expect(view.handleScopeSelection).not.toHaveBeenCalled();

    getRibbonCallback(plugin)();
    await vi.waitFor(() => expect(view.handleScopeSelection).toHaveBeenCalledTimes(1));

    expect(app.workspace.getLeftLeaf).toHaveBeenCalledWith(false);
    expect(leaf.setViewState).toHaveBeenCalledWith({ type: "folder-card-view", active: true });
    expect(loadedScopes(view)).toEqual([
      createFolderScope("notes", plugin.getSettings().includeSubfolders),
    ]);
    await expect(view.handleScopeSelection.mock.results[0]?.value).resolves.toMatchObject({
      action: "started",
      generationChanged: true,
    });
  });

  it("V24 dispatches no selection when the ribbon reopens a leaf-owned restored view", async () => {
    const { plugin, app } = createPluginHarness();
    const view = createScopeLoadingView();
    view.loadedScope = true;
    obsidianMockState.leavesByType["folder-card-view"] = [{ view }];
    app.vault.getAbstractFileByPath.mockReturnValue(createFolder("notes"));
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      lastFolderPath: "notes",
    });

    plugin.onload();
    await waitForPluginLoad(plugin);
    expect(view.handleScopeSelection).not.toHaveBeenCalled();
    const handledAfterRestore = latestHandledRequestId(plugin);

    getRibbonCallback(plugin)();
    await vi.waitFor(() => expect(app.workspace.revealLeaf).toHaveBeenCalledTimes(1));

    expect(view.handleScopeSelection).not.toHaveBeenCalled();
    expect(latestHandledRequestId(plugin)).toBe(handledAfterRestore);
  });

  it("V25 waits the legacy leaf's own migration without dispatching a replacement scope", async () => {
    const { plugin, app } = createPluginHarness();
    const view = createScopeLoadingView();
    obsidianMockState.leavesByType["folder-card-view"] = [{ view }];
    app.vault.getAbstractFileByPath.mockReturnValue(createFolder("notes"));
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      lastFolderPath: "notes",
    });

    plugin.onload();
    await waitForPluginLoad(plugin);
    expect((view as any).waitForForeground).toHaveBeenCalledOnce();
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
    expect(loadedScopes(view)).toEqual([]);
  });
});

describe("CardWorkspacePlugin editor drop registration", () => {
  it("starts a native file drag through the plugin and retires it on unload", async () => {
    const { plugin, app } = createPluginHarness();
    const file = Object.assign(new TFile(), { path: "notes/a.md" });
    const draggable = { type: "file", file };
    const manager = {
      draggable: null as unknown,
      dragFile: vi.fn(() => draggable),
      onDragStart: vi.fn((_event: DragEvent, value: unknown) => { manager.draggable = value; }),
      onDragEnd: vi.fn(() => { manager.draggable = null; }),
    };
    Object.assign(app, { dragManager: manager });
    app.vault.getAbstractFileByPath.mockReturnValue(file);
    plugin.onload();
    await waitForPluginLoad(plugin);
    const event = { dataTransfer: {} } as DragEvent;
    const finish = plugin.startCardFileDrag({ path: file.path, event });
    expect(manager.dragFile).toHaveBeenCalledExactlyOnceWith(event, file);
    expect(manager.onDragStart).toHaveBeenCalledExactlyOnceWith(event, draggable);
    plugin.onunload();
    finish!();
    expect(manager.onDragEnd).toHaveBeenCalledOnce();
    expect(plugin.startCardFileDrag({ path: file.path, event })).toBeNull();
  });

  it("forwards editor, leaf, file, vault, drag-start and unload invalidation to the drop controller", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);
    const controller = editorDropMockState.instances.at(-1)!;
    const editor = {};
    const info = { editor };
    getWorkspaceCallback<[typeof editor, typeof info]>("editor-change")(editor, info);
    getWorkspaceCallback<[null]>("active-leaf-change")(null);
    getWorkspaceCallback<[null]>("file-open")(null);
    expect(controller.handleEditorChange).toHaveBeenCalledWith(editor, info);
    expect(controller.handleActiveLeafChange).toHaveBeenCalledWith(null);
    expect(controller.handleTargetChange).toHaveBeenCalledTimes(1);

    const testDocument = {};
    getWorkspaceCallback<[unknown, { document: typeof testDocument }]>("window-open")({}, { document: testDocument });
    const events = (plugin as unknown as { popoutEvents: Map<unknown, { registerDomEvent: ReturnType<typeof vi.fn>; unload: ReturnType<typeof vi.fn> }> }).popoutEvents;
    const owned = [...events.values()][0]!;
    const registration = owned.registerDomEvent.mock.calls.find((call) => call[0] === testDocument);
    expect(registration?.[1]).toBe("dragstart");
    const dragEvent = {};
    registration?.[2](dragEvent);
    expect(controller.handleDragStart).toHaveBeenCalledWith(dragEvent);
    getWorkspaceCallback<[unknown, unknown]>("window-close")({}, [...events.keys()][0]);
    expect(owned.unload).toHaveBeenCalledOnce(); expect(events.size).toBe(0);

    const event = { eventType: "modify", path: "Source.md", oldPath: null, isFolder: false, fileKind: "markdown" } as const;
    await (plugin as unknown as { vaultEventBus: { publish: (event: unknown) => Promise<void> } }).vaultEventBus.publish(event);
    expect(controller.handleVaultMutation).toHaveBeenCalledWith(event);
    plugin.onunload();
    plugin.onunload();
    expect(controller.dispose).toHaveBeenCalledTimes(1);
  });

  it("stops legacy draft image links before a file-backed editor can paste them", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);
    const paste = getWorkspaceCallback<[ClipboardEvent, unknown, { file: { path: string } | null }]>("editor-paste");
    const file = { path: "Note.md" };
    const link = "![pic](card-workspace-draft:unavailable)";
    const attempt = (contents: Record<string, string>, target: typeof file | null = file) => {
      const event = new Event("paste", { cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => contents[type] ?? "" } });
      paste(event as ClipboardEvent, {}, { file: target });
      return event.defaultPrevented;
    };
    expect(attempt({ "text/plain": link })).toBe(true);
    expect(attempt({ "text/plain": "picture", "text/html": '<img src="card-workspace-draft:unavailable">' })).toBe(true);
    expect(obsidianMockState.notices).toContain(plugin.getUiStrings().noteInput.unresolvedDraftAttachment);
    expect(attempt({ "text/plain": "![pic](data:image/png;base64,YQ==)" })).toBe(false);
    expect(attempt({ "text/markdown": "`" + link + "`" })).toBe(false);
    expect(attempt({ "text/plain": link }, null)).toBe(false);
    plugin.onunload();
  });

  it("forwards editor extension and workspace drop events to the controller", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    const controller = editorDropMockState.instances.at(-1);
    if (!controller) {
      throw new Error("Missing editor drop controller instance");
    }

    const registerEditorExtension = (plugin as unknown as {
      registerEditorExtension: ReturnType<typeof vi.fn>;
    }).registerEditorExtension;
    const extensions = registerEditorExtension.mock.calls[0]?.[0] as [unknown, { inner: {
      dragover?: (event: DragEvent) => boolean;
      drop?: (event: DragEvent, view: unknown) => boolean;
    } }];
    const handlers = extensions[1].inner;
    const preventDefault = vi.fn();
    const dragEvent = { defaultPrevented: false, preventDefault } as unknown as DragEvent;
    const editorView = {};

    expect(handlers?.dragover?.(dragEvent)).toBe(true);
    expect(controller.handleDragOver).toHaveBeenCalledWith(dragEvent);
    expect(handlers?.drop?.(dragEvent, editorView)).toBe(true);
    expect(controller.handleDomDrop).toHaveBeenCalledWith(dragEvent, editorView);

    const editor = {};
    const info = { editor };
    getWorkspaceCallback<[DragEvent, typeof editor, typeof info]>("editor-drop")(dragEvent, editor, info);
    expect(controller.handleWorkspaceEditorDrop).toHaveBeenCalledWith(dragEvent, editor, info);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("leaves an already-handled workspace editor drop alone", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    const controller = editorDropMockState.instances.at(-1);
    if (!controller) {
      throw new Error("Missing editor drop controller instance");
    }
    const preventDefault = vi.fn();
    const dragEvent = { defaultPrevented: true, preventDefault } as unknown as DragEvent;
    const editor = {};
    const info = { editor };

    getWorkspaceCallback<[DragEvent, typeof editor, typeof info]>("editor-drop")(dragEvent, editor, info);

    expect(controller.handleWorkspaceEditorDrop).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("does not claim a workspace editor drop the controller declines", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    const controller = editorDropMockState.instances.at(-1);
    if (!controller) {
      throw new Error("Missing editor drop controller instance");
    }
    controller.handleWorkspaceEditorDrop.mockReturnValueOnce(false);
    const preventDefault = vi.fn();
    const dragEvent = { defaultPrevented: false, preventDefault } as unknown as DragEvent;
    const editor = {};
    const info = { editor };

    getWorkspaceCallback<[DragEvent, typeof editor, typeof info]>("editor-drop")(dragEvent, editor, info);

    expect(controller.handleWorkspaceEditorDrop).toHaveBeenCalledWith(dragEvent, editor, info);
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe("CardWorkspacePlugin open destination routing", () => {
  it.each([true, false])("routes unknown formats to the default app without creating a leaf (success: %s)", async (success) => {
    const desktop = await import("./view/desktop-shell");
    const open = vi.spyOn(desktop, "openInDefaultApp").mockResolvedValue(success ? { ok: true } : { ok: false, error: "No default app" });
    const { plugin, app } = createPluginHarness();
    const file = Object.assign(new TFile(), { path: "files/archive.zip" });
    app.vault.getAbstractFileByPath.mockReturnValue(file);
    try {
      await plugin.openNoteFromCard(file.path, "new-tab");
      expect(open).toHaveBeenCalledWith(app, file.path, plugin.getUiStrings().desktopShell);
      expect(app.workspace.getLeaf).not.toHaveBeenCalled();
      if (!success) expect(obsidianMockState.notices).toContain("No default app");
    } finally { open.mockRestore(); }
  });

  it("opens a plugin-registered format in the host", async () => {
    const { plugin, app } = createPluginHarness();
    Object.assign(app, { viewRegistry: { typeByExtension: { custom: "custom-view" } } });
    const file = Object.assign(new TFile(), { path: "files/asset.custom" });
    const leaf = { openFile: vi.fn(async () => undefined) };
    app.vault.getAbstractFileByPath.mockReturnValue(file); app.workspace.getLeaf.mockReturnValue(leaf);
    await plugin.openNoteFromCard(file.path, "new-tab");
    expect(leaf.openFile).toHaveBeenCalledWith(file, { active: true });
  });

  beforeEach(() => {
    obsidianMockState.notices = [];
    vi.stubGlobal("window", globalThis);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setDefaultCardOpenBehavior(
    plugin: CardWorkspacePlugin,
    value: "smart" | "new-tab" | "split-right" | "new-window",
  ): void {
    mutateStoreMemory(plugin, { defaultCardOpenBehavior: value });
  }

  function linkOpenHarness(mode: "source" | "preview" = "source") {
    const { plugin, app } = createPluginHarness();
    mutateStoreMemory(plugin, { locateLinkCardOnOpen: true });
    const target = new TFile();
    target.path = "notes/linked.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);
    const view = Object.assign(new MarkdownView({} as never), {
      file: target,
      containerEl: new EventTarget(),
      getMode: vi.fn(() => mode),
      getViewData: vi.fn(() => "intro\nlinked [[target]] here\nmore"),
      setEphemeralState: vi.fn(),
      editor: { setCursor: vi.fn(), setSelection: vi.fn(), scrollIntoView: vi.fn() },
    });
    const leaf = { view, openFile: vi.fn(async () => undefined) };
    app.workspace.getLeaf.mockReturnValue(leaf);
    app.workspace.getActiveViewOfType.mockReturnValue(view);
    const location = { line: 1, ch: 7, expectedText: "[[target]]", identity: "back:1" };
    return { plugin, app, target, view, leaf, location };
  }

  it.each(["source", "preview"] as const)("explicit reference clicks locate in %s with automatic link positioning disabled", async (mode) => {
    vi.useFakeTimers();
    try {
      const { plugin, target, view, location } = linkOpenHarness(mode);
      mutateStoreMemory(plugin, { locateLinkCardOnOpen: false });
      let current = true;
      await plugin.openNoteFromCard(target.path, "new-tab", { kind: "link-reference", location, isCurrent: () => current });
      if (mode === "source") expect(view.editor.setCursor).toHaveBeenCalledWith({ line: 1, ch: 7 });
      else expect(view.setEphemeralState).toHaveBeenCalledWith({ line: 1 });
      current = false;
      vi.advanceTimersByTime(400);
      expect(mode === "source" ? view.editor.setCursor : view.setEphemeralState).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it("does not guess when a reference moved within its old line", async () => {
    const { plugin, target, view, location } = linkOpenHarness();
    view.getViewData.mockReturnValue("intro\nlinked changed [[target]] here\nmore");
    await plugin.openNoteFromCard(target.path, "new-tab", { kind: "link-reference", location, isCurrent: () => true });
    expect(view.editor.setCursor).not.toHaveBeenCalled();
  });

  it("positions edit and reading views, then corrects at 400 ms", async () => {
    vi.useFakeTimers();
    try {
      const edit = linkOpenHarness("source");
      await edit.plugin.openNoteFromCard(edit.target.path, "new-tab", edit.location);
      expect(edit.view.editor.setCursor).toHaveBeenCalledWith({ line: 1, ch: 7 });
      expect(edit.view.editor.scrollIntoView).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(400);
      expect(edit.view.editor.setCursor).toHaveBeenCalledTimes(2);

      const reading = linkOpenHarness("preview");
      await reading.plugin.openNoteFromCard(reading.target.path, "new-tab", reading.location);
      expect(reading.view.setEphemeralState).toHaveBeenCalledWith({ line: 1 });
      expect(reading.view.editor.setCursor).not.toHaveBeenCalled();
      vi.advanceTimersByTime(400);
      expect(reading.view.setEphemeralState).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("skips stale positions and leaves ordinary opening unchanged when disabled", async () => {
    const { plugin, target, view, location } = linkOpenHarness();
    await plugin.openNoteFromCard(target.path, "new-tab", { ...location, line: 99 });
    expect(view.editor.setCursor).not.toHaveBeenCalled();
    mutateStoreMemory(plugin, { locateLinkCardOnOpen: false });
    await plugin.openNoteFromCard(target.path, "new-tab", location);
    expect(view.editor.setCursor).not.toHaveBeenCalled();
  });

  it("opens a searched link card at the previewed body hit", async () => {
    vi.useFakeTimers();
    try {
      const { plugin, target, view } = linkOpenHarness();
      await plugin.openNoteFromCard(target.path, "new-tab", { query: "more" });
      expect(view.editor.setCursor).toHaveBeenCalledWith({ line: 2, ch: 0 });
    } finally { vi.useRealTimers(); }
  });

  async function snippetLocation(source = "intro\nlinked [[target]] here\nmore") {
    const [snippet] = (await extractSearchPreviewSnippets(source, {
      limit: 5, idPrefix: "open", matcher: createSearchPreviewMatcher("linked"),
    }))!;
    return { kind: "search-snippet" as const, snippet: snippet.location };
  }

  it("does not position a card when another view is active, even if the target is the most recent editor", async () => {
    const { plugin, app, target, view, leaf, location } = linkOpenHarness();
    app.workspace.getMostRecentLeaf.mockReturnValue(leaf);
    app.workspace.getActiveViewOfType.mockReturnValue({});
    await plugin.openNoteFromCard(target.path, "new-tab", location);
    expect(view.editor.setCursor).not.toHaveBeenCalled();
    await plugin.openNoteFromCard(target.path, "new-tab", await snippetLocation());
    expect(view.editor.setSelection).not.toHaveBeenCalled();
  });

  it("rechecks the active view before the delayed correction", async () => {
    vi.useFakeTimers();
    try {
      const { plugin, app, target, view, location } = linkOpenHarness();
      await plugin.openNoteFromCard(target.path, "new-tab", location);
      expect(view.editor.setCursor).toHaveBeenCalledOnce();
      app.workspace.getActiveViewOfType.mockReturnValue({});
      await vi.advanceTimersByTimeAsync(400);
      expect(view.editor.setCursor).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it("always locates a search snippet, selects its source text, and preserves reading mode", async () => {
    vi.useFakeTimers();
    try {
      const location = await snippetLocation();
      const editing = linkOpenHarness("source");
      mutateStoreMemory(editing.plugin, { locateLinkCardOnOpen: false });
      await editing.plugin.openNoteFromCard(editing.target.path, "new-tab", location);
      expect(editing.view.editor.setSelection).toHaveBeenCalledWith({ line: 1, ch: 0 }, { line: 1, ch: 6 });
      expect(editing.view.editor.scrollIntoView).toHaveBeenCalledWith({ from: { line: 1, ch: 0 }, to: { line: 1, ch: 6 } }, true);
      await vi.advanceTimersByTimeAsync(400);
      expect(editing.view.editor.setSelection).toHaveBeenCalledTimes(2);

      const reading = linkOpenHarness("preview");
      mutateStoreMemory(reading.plugin, { locateLinkCardOnOpen: false });
      await reading.plugin.openNoteFromCard(reading.target.path, "new-tab", location);
      expect(reading.view.setEphemeralState).toHaveBeenCalledWith({ line: 1 });
      expect(reading.view.editor.setSelection).not.toHaveBeenCalled();
      expect(reading.view.getMode()).toBe("preview");
    } finally { vi.useRealTimers(); }
  });

  it("relocates a uniquely moved snippet and opens normally when deleted, ambiguous, or stale", async () => {
    const { plugin, target, view } = linkOpenHarness();
    const source = view.getViewData();
    const location = await snippetLocation(source);
    view.getViewData.mockReturnValue("inserted\n" + source);
    await plugin.openNoteFromCard(target.path, "new-tab", location);
    expect(view.editor.setSelection).toHaveBeenCalledWith({ line: 2, ch: 0 }, { line: 2, ch: 6 });
    view.editor.setSelection.mockClear();
    for (const changed of [source.replace("linked", "removed"), "inserted\n" + source + "\n" + source]) {
      view.getViewData.mockReturnValue(changed);
      await plugin.openNoteFromCard(target.path, "new-tab", location);
      expect(view.editor.setSelection).not.toHaveBeenCalled();
    }
    view.getViewData.mockReturnValue(source);
    await plugin.openNoteFromCard(target.path, "new-tab", { ...location, isCurrent: () => false });
    expect(view.editor.setSelection).not.toHaveBeenCalled();
  });

  it.each(["pointerdown", "keydown", "wheel", "touchstart", "input"])("cancels first positioning on %s while openFile is pending", async (event) => {
    const { plugin, target, view, leaf } = linkOpenHarness();
    const location = await snippetLocation();
    let finish!: () => void;
    const barrier = new Promise<void>(resolve => {finish = resolve;});
    leaf.openFile.mockImplementation(async () => { await barrier; return undefined; });
    const opened = plugin.openNoteFromCard(target.path, "new-tab", location);
    await Promise.resolve();
    view.containerEl.dispatchEvent(new Event(event));
    finish();
    await opened;
    expect(view.editor.setSelection).not.toHaveBeenCalled();
  });

  it("cancels snippet correction on input, pane switching, a newer open, and query invalidation", async () => {
    vi.useFakeTimers();
    try {
      const location = await snippetLocation();
      const { plugin, target, view } = linkOpenHarness();
      for (const event of ["pointerdown", "keydown", "wheel", "touchstart", "input"]) {
        view.editor.setSelection.mockClear();
        await plugin.openNoteFromCard(target.path, "new-tab", location);
        view.containerEl.dispatchEvent(new Event(event));
        await vi.advanceTimersByTimeAsync(400);
        expect(view.editor.setSelection).toHaveBeenCalledTimes(1);
      }
      for (const cancel of [
        () => obsidianMockState.workspaceCallbacks["active-leaf-change"]?.({}),
        () => plugin.openNoteFromCard(target.path, "new-tab"),
      ]) {
        view.editor.setSelection.mockClear();
        await plugin.openNoteFromCard(target.path, "new-tab", location);
        await cancel();
        await vi.advanceTimersByTimeAsync(400);
        expect(view.editor.setSelection).toHaveBeenCalledTimes(1);
      }
      let current = true;
      view.editor.setSelection.mockClear();
      await plugin.openNoteFromCard(target.path, "new-tab", { ...location, isCurrent: () => current });
      current = false;
      await vi.advanceTimersByTimeAsync(400);
      expect(view.editor.setSelection).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it("cancels correction after manual input, pane switching, or a newer card open", async () => {
    vi.useFakeTimers();
    try {
      const { plugin, app, target, view, location } = linkOpenHarness();
      await plugin.openNoteFromCard(target.path, "new-tab", location);
      view.containerEl.dispatchEvent(new Event("wheel"));
      vi.advanceTimersByTime(400);
      expect(view.editor.setCursor).toHaveBeenCalledTimes(1);

      await plugin.openNoteFromCard(target.path, "new-tab", location);
      obsidianMockState.workspaceCallbacks["active-leaf-change"]?.({});
      vi.advanceTimersByTime(400);
      expect(view.editor.setCursor).toHaveBeenCalledTimes(2);

      await plugin.openNoteFromCard(target.path, "new-tab", location);
      await plugin.openNoteFromCard(target.path, "new-tab");
      vi.advanceTimersByTime(400);
      expect(view.editor.setCursor).toHaveBeenCalledTimes(3);
      expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    } finally { vi.useRealTimers(); }
  });

  it("never applies a late jump from an older pending open", async () => {
    vi.useFakeTimers();
    try {
      const { plugin, target, view, leaf, location } = linkOpenHarness();
      const firstOpen = deferred<undefined>();
      leaf.openFile.mockImplementationOnce(() => firstOpen.promise);
      const older = plugin.openNoteFromCard(target.path, "new-tab", location);
      await Promise.resolve();
      const newer = plugin.openNoteFromCard(target.path, "new-tab", location);
      await newer;
      expect(view.editor.setCursor).toHaveBeenCalledTimes(1);
      firstOpen.resolve(undefined);
      await older;
      expect(view.editor.setCursor).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(400);
      expect(view.editor.setCursor).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("reuses the most recent root markdown leaf for default card opens when unpinned", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/current.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const leaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: false })),
      openFile: vi.fn(async () => undefined),
    };
    app.workspace.getMostRecentLeaf.mockReturnValue(leaf);

    await plugin.openNoteFromCard("notes/current.md");

    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(leaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("opens a new tab for default card opens when the most recent root leaf is pinned", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/pinned.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const pinnedLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: true })),
      openFile: vi.fn(async () => undefined),
    };
    const newTabLeaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getMostRecentLeaf.mockReturnValue(pinnedLeaf);
    app.workspace.getLeaf.mockReturnValue(newTabLeaf);

    await plugin.openNoteFromCard("notes/pinned.md");

    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    expect(newTabLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
    expect(pinnedLeaf.openFile).not.toHaveBeenCalled();
  });

  it("reuses the most recent root canvas leaf for default card opens when sidebar focus hides the editor", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/sidebar-root-canvas.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const sidebarLeaf = {
      getRoot: vi.fn(() => app.workspace.leftSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: false })),
    };
    const rootCanvasLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "canvas", pinned: false })),
      openFile: vi.fn(async () => undefined),
    };
    app.workspace.getActiveViewOfType.mockReturnValue({ leaf: sidebarLeaf });
    app.workspace.getMostRecentLeaf.mockReturnValue(rootCanvasLeaf);

    await plugin.openNoteFromCard("notes/sidebar-root-canvas.md");

    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(rootCanvasLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("opens a new tab for default card opens when the most recent root canvas leaf is pinned", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/sidebar-root-canvas-pinned.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const sidebarLeaf = {
      getRoot: vi.fn(() => app.workspace.leftSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: false })),
    };
    const pinnedRootCanvasLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "canvas", pinned: true })),
      openFile: vi.fn(async () => undefined),
    };
    const newTabLeaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getActiveViewOfType.mockReturnValue({ leaf: sidebarLeaf });
    app.workspace.getMostRecentLeaf.mockReturnValue(pinnedRootCanvasLeaf);
    app.workspace.getLeaf.mockReturnValue(newTabLeaf);

    await plugin.openNoteFromCard("notes/sidebar-root-canvas-pinned.md");

    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    expect(newTabLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
    expect(pinnedRootCanvasLeaf.openFile).not.toHaveBeenCalled();
  });

  it("uses the active root markdown leaf when no recent file-capable root leaf exists", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/active-root-markdown.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const activeRootMarkdownLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: false })),
      openFile: vi.fn(async () => undefined),
    };
    app.workspace.getActiveViewOfType.mockReturnValue({ leaf: activeRootMarkdownLeaf });
    app.workspace.getMostRecentLeaf.mockReturnValue(null);

    await plugin.openNoteFromCard("notes/active-root-markdown.md");

    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(activeRootMarkdownLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("uses an existing root markdown leaf when the most recent root leaf is empty", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/existing-root-markdown.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const sidebarLeaf = {
      getRoot: vi.fn(() => app.workspace.leftSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: false })),
    };
    const recentEmptyLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "empty" })),
      openFile: vi.fn(async () => undefined),
    };
    const existingRootMarkdownLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: false })),
      openFile: vi.fn(async () => undefined),
    };
    app.workspace.getActiveViewOfType.mockReturnValue({ leaf: sidebarLeaf });
    app.workspace.getMostRecentLeaf.mockReturnValue(recentEmptyLeaf);
    app.workspace.getLeavesOfType.mockReturnValue([sidebarLeaf, existingRootMarkdownLeaf]);

    await plugin.openNoteFromCard("notes/existing-root-markdown.md");

    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(existingRootMarkdownLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
    expect(recentEmptyLeaf.openFile).not.toHaveBeenCalled();
  });

  it("opens a new tab for default card opens when no suitable root leaf exists", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/no-main-leaf.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const sidebarLeaf = {
      getRoot: vi.fn(() => app.workspace.leftSplit),
      getViewState: vi.fn(() => ({ type: "markdown", pinned: false })),
    };
    const recentEmptyLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "empty" })),
      openFile: vi.fn(async () => undefined),
    };
    const newTabLeaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getActiveViewOfType.mockReturnValue({ leaf: sidebarLeaf });
    app.workspace.getMostRecentLeaf.mockReturnValue(recentEmptyLeaf);
    app.workspace.getLeavesOfType.mockReturnValue([sidebarLeaf]);
    app.workspace.getLeaf.mockReturnValue(newTabLeaf);

    await plugin.openNoteFromCard("notes/no-main-leaf.md");

    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    expect(newTabLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
    expect(recentEmptyLeaf.openFile).not.toHaveBeenCalled();
  });


  it("resolveTargetLeaf skips sidebar markdown views and prefers the most recent root leaf", () => {
    const { plugin, app } = createPluginHarness();
    const sidebarLeaf = {
      getRoot: vi.fn(() => app.workspace.leftSplit),
      getViewState: vi.fn(() => ({ type: "markdown" })),
    };
    const rootLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "canvas" })),
    };
    app.workspace.getActiveViewOfType.mockReturnValue({ leaf: sidebarLeaf });
    app.workspace.getMostRecentLeaf.mockReturnValue(rootLeaf);

    const resolvedLeaf = (plugin as unknown as { resolveTargetLeaf: () => unknown }).resolveTargetLeaf();

    expect(app.workspace.getMostRecentLeaf).toHaveBeenCalledWith(app.workspace.rootSplit);
    expect(resolvedLeaf).toBe(rootLeaf);
  });

  it("resolveTargetLeaf uses an existing root markdown leaf before opening a new tab", () => {
    const { plugin, app } = createPluginHarness();
    const sidebarLeaf = {
      getRoot: vi.fn(() => app.workspace.leftSplit),
      getViewState: vi.fn(() => ({ type: "markdown" })),
    };
    const rootLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "markdown" })),
    };
    app.workspace.getLeavesOfType.mockReturnValue([sidebarLeaf, rootLeaf]);

    const resolvedLeaf = (plugin as unknown as { resolveTargetLeaf: () => unknown }).resolveTargetLeaf();

    expect(resolvedLeaf).toBe(rootLeaf);
    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
  });

  it("resolveTargetLeaf opens a new root leaf when no root leaf exists", () => {
    const { plugin, app } = createPluginHarness();
    const sidebarLeaf = {
      getRoot: vi.fn(() => app.workspace.leftSplit),
      getViewState: vi.fn(() => ({ type: "markdown" })),
    };
    const newRootLeaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getLeavesOfType.mockReturnValue([sidebarLeaf]);
    app.workspace.getLeaf.mockReturnValue(newRootLeaf);

    const resolvedLeaf = (plugin as unknown as { resolveTargetLeaf: () => unknown }).resolveTargetLeaf();

    expect(resolvedLeaf).toBe(newRootLeaf);
    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
  });

  it("resolveTargetLeaf reuses a non-markdown root leaf before opening a new tab", () => {
    const { plugin, app } = createPluginHarness();
    const rootLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "canvas" })),
    };
    app.workspace.getMostRecentLeaf.mockReturnValue(rootLeaf);

    const resolvedLeaf = (plugin as unknown as { resolveTargetLeaf: () => unknown }).resolveTargetLeaf();

    expect(resolvedLeaf).toBe(rootLeaf);
    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
  });

  it("opens in a new tab with getLeaf(true) and syncs selection", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/new-tab.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const leaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getLeaf.mockReturnValue(leaf);
    const syncSelection = vi.spyOn(plugin as unknown as { syncSelection: (path: string) => void }, "syncSelection");

    await plugin.openNoteFromCard("notes/new-tab.md", "new-tab");

    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    expect(leaf.openFile).toHaveBeenCalledWith(target, { active: true });
    expect(syncSelection).toHaveBeenCalledWith("notes/new-tab.md");
  });

  it("uses the configured new-tab default for direct card opens", async () => {
    const { plugin, app } = createPluginHarness();
    setDefaultCardOpenBehavior(plugin, "new-tab");
    const target = new TFile();
    target.path = "notes/default-new-tab.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const leaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getLeaf.mockReturnValue(leaf);

    await plugin.openNoteFromCard("notes/default-new-tab.md");

    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    expect(leaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("opens in split-right by splitting the resolved main editor leaf", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/split.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const targetLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "canvas" })),
    };
    const splitLeaf = { openFile: vi.fn(async () => undefined) };
    vi.spyOn(plugin as unknown as { findExistingRootEditorLeaf: () => unknown }, "findExistingRootEditorLeaf").mockReturnValue(targetLeaf);
    app.workspace.createLeafBySplit.mockReturnValue(splitLeaf);

    await plugin.openNoteFromCard("notes/split.md", "split-right");

    expect(app.workspace.createLeafBySplit).toHaveBeenCalledWith(targetLeaf, "vertical");
    expect(splitLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("uses the configured split-right default for direct card opens", async () => {
    const { plugin, app } = createPluginHarness();
    setDefaultCardOpenBehavior(plugin, "split-right");
    const target = new TFile();
    target.path = "notes/default-split.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const targetLeaf = {
      getRoot: vi.fn(() => app.workspace.rootSplit),
      getViewState: vi.fn(() => ({ type: "canvas" })),
    };
    const splitLeaf = { openFile: vi.fn(async () => undefined) };
    vi.spyOn(plugin as unknown as { findExistingRootEditorLeaf: () => unknown }, "findExistingRootEditorLeaf").mockReturnValue(targetLeaf);
    app.workspace.createLeafBySplit.mockReturnValue(splitLeaf);

    await plugin.openNoteFromCard("notes/default-split.md");

    expect(app.workspace.createLeafBySplit).toHaveBeenCalledWith(targetLeaf, "vertical");
    expect(splitLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("opens in split-right via a new root leaf when no main editor leaf exists", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/split-new-root.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const newRootLeaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getLeaf.mockReturnValue(newRootLeaf);

    await plugin.openNoteFromCard("notes/split-new-root.md", "split-right");

    expect(app.workspace.createLeafBySplit).not.toHaveBeenCalled();
    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    expect(newRootLeaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("opens in a new window via openPopoutLeaf when available", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/window.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const leaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.openPopoutLeaf = vi.fn(async () => leaf);

    await plugin.openNoteFromCard("notes/window.md", "new-window");

    expect(app.workspace.openPopoutLeaf).toHaveBeenCalledTimes(1);
    expect(leaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("uses the configured new-window default for direct card opens", async () => {
    const { plugin, app } = createPluginHarness();
    setDefaultCardOpenBehavior(plugin, "new-window");
    const target = new TFile();
    target.path = "notes/default-window.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const leaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.openPopoutLeaf = vi.fn(async () => leaf);

    await plugin.openNoteFromCard("notes/default-window.md");

    expect(app.workspace.openPopoutLeaf).toHaveBeenCalledTimes(1);
    expect(leaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("shows exact desktop-only notice and no-ops when popout leaf API is unavailable", async () => {
    const { plugin, app } = createPluginHarness();
    const target = new TFile();
    target.path = "notes/window-missing.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const defaultLeaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getLeaf.mockReturnValue(defaultLeaf);
    delete app.workspace.openPopoutLeaf;

    await plugin.openNoteFromCard("notes/window-missing.md", "new-window");

    expect(obsidianMockState.notices).toEqual([
      "Open in new window is available on desktop only.",
    ]);
    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(defaultLeaf.openFile).not.toHaveBeenCalled();
  });

  it("explicit destinations still override the configured default behavior", async () => {
    const { plugin, app } = createPluginHarness();
    setDefaultCardOpenBehavior(plugin, "new-window");
    const target = new TFile();
    target.path = "notes/explicit-new-tab.md";
    app.vault.getAbstractFileByPath.mockReturnValue(target);

    const leaf = { openFile: vi.fn(async () => undefined) };
    app.workspace.getLeaf.mockReturnValue(leaf);

    await plugin.openNoteFromCard("notes/explicit-new-tab.md", "new-tab");

    expect(app.workspace.getLeaf).toHaveBeenCalledWith(true);
    expect(app.workspace.openPopoutLeaf).not.toHaveBeenCalled();
    expect(leaf.openFile).toHaveBeenCalledWith(target, { active: true });
  });

  it("opens newly created notes in new-tab explicitly", async () => {
    const { plugin, app } = createPluginHarness();
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => ["notes", "Projects"].includes(path) ? Object.assign(new TFolder(), { path }) : null);
    app.vault.create.mockResolvedValue({ path: "notes/Untitled.md" });
    const openNoteFromCard = vi.spyOn(plugin, "openNoteFromCard").mockResolvedValue(undefined);

    await plugin.createNoteInFolder("notes");

    expect(openNoteFromCard).toHaveBeenCalledWith("notes/Untitled.md", "new-tab");
  });

  it("creates notes without a tags property by default", async () => {
    const { plugin, app } = createPluginHarness();
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => ["notes", "Projects"].includes(path) ? Object.assign(new TFolder(), { path }) : null);
    app.vault.create.mockResolvedValue({ path: "notes/Untitled.md" });
    vi.spyOn(plugin, "openNoteFromCard").mockResolvedValue(undefined);

    await plugin.createNoteInFolder("notes");

    expect(app.vault.create).toHaveBeenCalledWith("notes/Untitled.md", "");
  });

  it("adds the created note to the captured box using its latest manual membership", async () => {
    const { plugin, app } = createPluginHarness();
    const box = createCardBox("Reading", []);
    const other = createCardBox("Other", [box]);
    mutateStoreMemory(plugin, { boxes: [box, other], activeBoxId: box.id });
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    const writing = deferred<TFile>();
    app.vault.create.mockReturnValue(writing.promise);
    const open = vi.spyOn(plugin, "openNoteFromCard").mockResolvedValue(undefined);

    const pending = plugin.createNoteInFolder("", [], {}, box.id);
    mutateStoreMemory(plugin, {
      activeBoxId: other.id,
      boxes: [{ ...box, name: "Renamed", manualPaths: ["existing.md"], excludedPaths: ["Untitled.md"] }, other],
    });
    writing.resolve(Object.assign(new TFile(), { path: "Untitled.md" }));
    await pending;

    expect(plugin.getSettings().boxes[0]).toMatchObject({
      id: box.id, name: "Renamed", manualPaths: ["existing.md", "Untitled.md"], excludedPaths: [],
    });
    expect(plugin.getSettings().boxes[1]).toEqual(other);
    expect(plugin.getSettings().activeBoxId).toBe(other.id);
    expect(open).toHaveBeenCalledWith("Untitled.md", "new-tab");
  });

  it("rejects a missing box before creating a note", async () => {
    const { plugin, app } = createPluginHarness();
    await expect(plugin.createNoteInFolder("", [], {}, "missing")).rejects.toMatchObject({ code: "missing-box" });
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("does not restore a box deleted while note creation was pending", async () => {
    const { plugin, app } = createPluginHarness();
    const box = createCardBox("Reading", []);
    mutateStoreMemory(plugin, { boxes: [box] });
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    const writing = deferred<TFile>();
    app.vault.create.mockReturnValue(writing.promise);
    const pending = plugin.createNoteInFolder("", [], {}, box.id);
    mutateStoreMemory(plugin, { boxes: [] });
    writing.resolve(Object.assign(new TFile(), { path: "Untitled.md" }));

    await expect(pending).rejects.toMatchObject({ code: "missing-box" });
    expect(plugin.getSettings().boxes).toEqual([]);
  });

  it("leaves box membership unchanged when note creation fails", async () => {
    const { plugin, app } = createPluginHarness();
    const box = createCardBox("Reading", []);
    mutateStoreMemory(plugin, { boxes: [box] });
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    app.vault.create.mockRejectedValue(new Error("write failed"));

    await expect(plugin.createNoteInFolder("", [], {}, box.id)).rejects.toThrow("write failed");
    expect(plugin.getSettings().boxes).toEqual([box]);
  });

  it("seeds an empty tags property when the tags-frontmatter template is configured", async () => {
    const { plugin, app } = createPluginHarness();
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => ["notes", "Projects"].includes(path) ? Object.assign(new TFolder(), { path }) : null);
    mutateStoreMemory(plugin, { newNoteTemplate: "tags-frontmatter" });
    app.vault.create.mockResolvedValue({ path: "notes/Untitled.md" });
    vi.spyOn(plugin, "openNoteFromCard").mockResolvedValue(undefined);

    await plugin.createNoteInFolder("notes");

    expect(app.vault.create).toHaveBeenCalledWith("notes/Untitled.md", "---\ntags:\n---\n\n");
  });

  it("does not expose createNoteInCurrentFolder", () => {
    const { plugin } = createPluginHarness();
    expect("createNoteInCurrentFolder" in plugin).toBe(false);
    expect(typeof plugin.createNoteInFolder).toBe("function");
  });

  it("creates a note in an explicit folder", async () => {
    const { plugin, app } = createPluginHarness();
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => ["notes", "Projects"].includes(path) ? Object.assign(new TFolder(), { path }) : null);
    app.vault.create.mockResolvedValue({ path: "Projects/Untitled.md" });
    const openNoteFromCard = vi.spyOn(plugin, "openNoteFromCard").mockResolvedValue(undefined);

    await plugin.createNoteInFolder("Projects");

    expect(app.vault.create).toHaveBeenCalledWith("Projects/Untitled.md", "");
    expect(openNoteFromCard).toHaveBeenCalledWith("Projects/Untitled.md", "new-tab");
  });

  it("treats the vault-root folder path as an empty prefix", async () => {
    const { plugin, app } = createPluginHarness();
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => ["notes", "Projects"].includes(path) ? Object.assign(new TFolder(), { path }) : null);
    app.vault.create.mockResolvedValue({ path: "Untitled.md" });
    vi.spyOn(plugin, "openNoteFromCard").mockResolvedValue(undefined);

    // `TFolder.path` is "/" for the vault root, so an unnormalized prefix would
    // produce "//Untitled.md" and the create would never land.
    await plugin.createNoteInFolder("/", ["work"]);

    expect(app.vault.create).toHaveBeenCalledWith("Untitled.md", "---\ntags:\n  - work\n---\n\n");
  });

  it("writes explicit tags even when the blank template is configured", async () => {
    const { plugin, app } = createPluginHarness();
    app.vault.getRoot.mockReturnValue(Object.assign(new TFolder(), { path: "" }));
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => ["notes", "Projects"].includes(path) ? Object.assign(new TFolder(), { path }) : null);
    mutateStoreMemory(plugin, { newNoteTemplate: "blank" });
    app.vault.create.mockResolvedValue({ path: "Projects/Untitled.md" });
    vi.spyOn(plugin, "openNoteFromCard").mockResolvedValue(undefined);

    await plugin.createNoteInFolder("Projects", ["work"]);

    expect(app.vault.create).toHaveBeenCalledWith(
      "Projects/Untitled.md",
      "---\ntags:\n  - work\n---\n\n",
    );
  });
});

describe("CardWorkspacePlugin indexed search lifecycle", () => {
  beforeEach(() => {
    (globalThis as unknown as { document?: unknown; activeDocument?: unknown }).document = {};
    (globalThis as unknown as { activeDocument?: unknown }).activeDocument =
      (globalThis as unknown as { document?: unknown }).document;
    searchMockState.indexedInitializeShouldFail = false;
    searchMockState.restoreBarrier = null;
    searchMockState.restoreResult = {
      status: "ready",
      outcome: "restored",
      detail: "restored",
    };
    searchMockState.currentSnapshot = {
      initialized: true,
      disposed: false,
      mode: "indexed",
      status: "ready",
      lastError: null,
      health: createMockHealth(),
    };
    searchMockState.indexedServices.length = 0;
    searchMockState.managers.length = 0;
    searchMockState.stores.length = 0;
    searchMockState.buildGuards.length = 0;
    searchMockState.autoBuildAllowed = true;
    obsidianMockState.layoutReadyCallback = null;
    obsidianMockState.autoRunLayoutReady = true;
    obsidianMockState.workspaceCallbacks = {};
    obsidianMockState.vaultCallbacks = {};
    obsidianMockState.metadataCacheCallbacks = {};
    obsidianMockState.vaultTagsByPath = {};
    obsidianMockState.notices = [];
    obsidianMockState.leavesByType = {};
    obsidianMockState.targetPickers = [];
    vi.clearAllMocks();
  });

  it("registers every user surface and the core bus prefix before delayed settings or search I/O", async () => {
    const settings = deferred<unknown>();
    const { plugin, app } = createPluginHarness();
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockReturnValue(settings.promise);
    const coreListeners = vi.spyOn(plugin as any, "registerVaultEventListeners");

    plugin.onload();

    const host = plugin as unknown as {
      registerView: ReturnType<typeof vi.fn>; addRibbonIcon: ReturnType<typeof vi.fn>;
      addSettingTab: ReturnType<typeof vi.fn>; addCommand: ReturnType<typeof vi.fn>;
      registerEditorExtension: ReturnType<typeof vi.fn>; registerEvent: ReturnType<typeof vi.fn>;
    };
    expect(coreListeners).toHaveBeenCalledTimes(1);
    expect(coreListeners.mock.invocationCallOrder[0]).toBeLessThan(host.registerView.mock.invocationCallOrder[0]!);
    expect(host.registerView).toHaveBeenCalledTimes(2);
    expect(host.addRibbonIcon).toHaveBeenCalledTimes(1);
    expect(host.addSettingTab).toHaveBeenCalledTimes(1);
    expect(host.addCommand).toHaveBeenCalled();
    expect(host.registerEditorExtension).toHaveBeenCalledTimes(1);
    expect(host.registerEvent).toHaveBeenCalled();
    expect(app.workspace.onLayoutReady).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers).toHaveLength(0);
    expect(app.vault.on).not.toHaveBeenCalled();

    settings.resolve(null);
    await waitForPluginLoad(plugin);
    expect(searchMockState.managers).toHaveLength(1);
  });

  it("keeps offering disabled task features until an explicit opt-out, including across reloads", () => {
    const { plugin } = createPluginHarness();
    plugin.app.saveLocalStorage("card-workspace.task-editing-tip.v1", true);
    const all = { editing: true, created: true, done: true };
    expect(plugin.getTaskEditingTip()).toEqual(all);
    expect(plugin.getTaskEditingTip()).toEqual(all);
    plugin.dismissTaskEditingTip();
    expect(plugin.getTaskEditingTip()).toBeUndefined();
    const next = createPluginHarness().plugin;
    next.app = plugin.app;
    expect(next.getTaskEditingTip()).toBeUndefined();
  });

  it("preserves saved task date preferences without suggesting an enabled feature", async () => {
    const { plugin } = createPluginHarness();
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      enhancedTaskEditing: true, autoCreatedDate: true, autoDoneDate: true,
    });
    plugin.onload();
    await waitForPluginLoad(plugin);
    expect(plugin.getSettings()).toMatchObject({ enhancedTaskEditing: true, autoCreatedDate: true, autoDoneDate: true });
    expect(plugin.getTaskEditingTip()).toBeUndefined();
    await plugin.saveSettings({ autoDoneDate: false });
    expect(plugin.getTaskEditingTip()).toEqual({ editing: false, created: false, done: true });
  });

  it("refreshes registered settings options only after delayed template data has loaded", async () => {
    const settings = deferred<unknown>();
    const { plugin } = createPluginHarness();
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockReturnValue(settings.promise);
    plugin.onload();
    const tab = (plugin as unknown as { addSettingTab: ReturnType<typeof vi.fn> }).addSettingTab.mock.calls[0]![0] as { refreshSettingDefinitions: ReturnType<typeof vi.fn> };
    const templates = [{ id: "daily", name: "日记", filePath: "Templates/daily.md", targetFolderPath: "", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm:ss" }];
    const snapshots: unknown[] = [];
    tab.refreshSettingDefinitions.mockImplementation(() => snapshots.push(plugin.getSettings().noteTemplates));
    expect(tab.refreshSettingDefinitions).not.toHaveBeenCalled();
    settings.resolve({ noteTemplates: templates });
    await waitForPluginLoad(plugin);
    expect(snapshots).toEqual([templates]);
  });

  it("updates template settings choices from synchronous settings memory when templates change", async () => {
    const { plugin } = createPluginHarness(); plugin.onload(); await waitForPluginLoad(plugin);
    const tab = (plugin as unknown as { addSettingTab: ReturnType<typeof vi.fn> }).addSettingTab.mock.calls[0]![0] as { refreshSettingDefinitions: ReturnType<typeof vi.fn> };
    tab.refreshSettingDefinitions.mockClear();
    const snapshots: unknown[] = [];
    tab.refreshSettingDefinitions.mockImplementation(() => snapshots.push(plugin.getSettings().noteTemplates));
    const template = { id: "daily", name: "日记", filePath: "Templates/daily.md", targetFolderPath: "", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm:ss" };
    await plugin.saveSettings({ noteTemplates: [template] });
    await plugin.saveSettings({ noteTemplates: [{ ...template, name: "每日记录" }] });
    await plugin.saveSettings({ noteTemplates: [] });
    expect(snapshots).toEqual([[template], [{ ...template, name: "每日记录" }], []]);
    await plugin.saveSettings({ previewLines: 8 });
    expect(tab.refreshSettingDefinitions).toHaveBeenCalledTimes(3);
    await plugin.saveSettings({ quickInputTemplateId: "missing" });
    expect(tab.refreshSettingDefinitions).toHaveBeenCalledTimes(4);
  });

  it("warns on saved template bodies with multiple cursor markers until corrected", async () => {
    const { plugin, app } = createPluginHarness();
    plugin.onload(); await waitForPluginLoad(plugin);
    const file = Object.assign(new TFile(), { path: "Templates/daily.md", extension: "md" });
    await plugin.saveSettings({ noteTemplates: [{ id: "daily", filePath: file.path, targetFolderPath: "", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm:ss" }] });
    app.vault.getAbstractFileByPath.mockImplementation((path: string) => path === file.path ? file : null);
    const warning = plugin.getUiStrings().noteInput.templateMultipleCursorMarkers(file.path);
    const warnings = () => obsidianMockState.notices.filter(notice => notice === warning);
    const modify = obsidianMockState.vaultCallbacks.modify;
    app.vault.cachedRead.mockClear();
    modify(Object.assign(new TFile(), { path: "ordinary.md", extension: "md" }));
    expect(app.vault.cachedRead).not.toHaveBeenCalled();

    const save = async (content: string) => {
      app.vault.cachedRead.mockResolvedValueOnce(content);
      modify(file);
      await Promise.resolve();
    };
    await save('---\nexample: "{{cursor}} {{cursor}}"\n---\n{{cursor}}');
    expect(warnings()).toHaveLength(0);
    await save("First {{cursor}} and second {{cursor}}");
    expect(warnings()).toHaveLength(1);
    await save("Updated {{cursor}} and second {{cursor}}");
    expect(warnings()).toHaveLength(1);
    await save("Just one {{cursor}}");
    await save("First {{cursor}} and second {{cursor}}");
    expect(warnings()).toHaveLength(2);
  });

  it("ignores a saved template validation result superseded by a newer save", async () => {
    const { plugin, app } = createPluginHarness();
    plugin.onload(); await waitForPluginLoad(plugin);
    const file = Object.assign(new TFile(), { path: "Templates/daily.md", extension: "md" });
    await plugin.saveSettings({ noteTemplates: [{ id: "daily", filePath: file.path, targetFolderPath: "", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm:ss" }] });
    app.vault.getAbstractFileByPath.mockReturnValue(file);
    const earlier = deferred<string>();
    app.vault.cachedRead.mockReturnValueOnce(earlier.promise).mockResolvedValueOnce("Corrected {{cursor}}");
    obsidianMockState.vaultCallbacks.modify(file);
    obsidianMockState.vaultCallbacks.modify(file);
    earlier.resolve("{{cursor}} obsolete {{cursor}}");
    await Promise.resolve();
    expect(obsidianMockState.notices).not.toContain(plugin.getUiStrings().noteInput.templateMultipleCursorMarkers(file.path));
  });

  it("runs initial navigation reconciliation with zero vault events", async () => {
    const { plugin, app } = createPluginHarness();
    const canonical = new (TFolder as unknown as { new (path: string): TFolder })("Projects/Alpha");
    app.vault.getAbstractFileByPath.mockImplementation((path: string) =>
      path === "projects/alpha" ? canonical : null);
    const FileCtor = TFile as unknown as { new (path: string): TFile };
    app.vault.getMarkdownFiles.mockReturnValue([new FileCtor("tagged.md")]);
    obsidianMockState.vaultTagsByPath["tagged.md"] = ["#Work/AI"];
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      expandedFolderPaths: ["projects/alpha", "missing"],
      expandedTagPaths: ["work", "work/ai", "stale"],
    });

    plugin.onload();
    await waitForPluginLoad(plugin);
    await vi.waitFor(() => expect(plugin.getSettings().expandedFolderPaths).toEqual(["Projects/Alpha"]));
    expect(plugin.getSettings().expandedTagPaths).toEqual(["work", "work/ai"]);
    expect(app.vault.on).toHaveBeenCalledTimes(4);
  });

  it("retains startup Tags on an untrustworthy vault and still starts search", async () => {
    const { plugin, app } = createPluginHarness();
    app.vault.getMarkdownFiles.mockReturnValue([]);
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      expandedTagPaths: ["keep"],
    });

    plugin.onload();
    await waitForPluginLoad(plugin);
    expect(plugin.getSettings().expandedTagPaths).toEqual(["keep"]);
    expect(searchMockState.managers[0]?.restore).toHaveBeenCalledTimes(1);
  });

  it("isolates initial navigation persistence failure from search startup", async () => {
    const { plugin, app } = createPluginHarness();
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({
      expandedFolderPaths: ["missing"],
    });
    (app as unknown as { saveLocalStorage: () => void }).saveLocalStorage = () => { throw new Error("disk unavailable"); };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    plugin.onload();
    await waitForPluginLoad(plugin);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(
      "[Card Workspace] Initial navigation reconciliation failed.",
      expect.objectContaining({ message: "disk unavailable" }),
    ));
    expect(searchMockState.managers[0]?.restore).toHaveBeenCalledTimes(1);
  });

  it("does not restore search until the selected scope foreground promise resolves", async () => {
    obsidianMockState.autoRunLayoutReady = false;
    const { plugin, app } = createPluginHarness();
    const scopeLoad = deferred<{
      action: "started"; scope: unknown; generationChanged: true; preserveUiState: false;
    }>();
    const ViewCtor = FolderCardView as unknown as { new (): FolderCardView & { handleScopeSelection: ReturnType<typeof vi.fn> } };
    const view = new ViewCtor();
    (view as any).waitForForeground.mockImplementation(() => scopeLoad.promise);
    const root = new (TFolder as unknown as { new (path: string): TFolder })("");
    app.vault.getRoot.mockReturnValue(root);
    obsidianMockState.leavesByType["folder-card-view"] = [{ view }];

    plugin.onload();
    await waitForPluginLoad(plugin);
    obsidianMockState.layoutReadyCallback?.();
    await vi.waitFor(() => expect((view as any).waitForForeground).toHaveBeenCalledTimes(1));

    expect(app.vault.on).toHaveBeenCalledTimes(4);
    expect(searchMockState.managers).toHaveLength(0);
    scopeLoad.resolve({ action: "started", scope: createFolderScope("", true), generationChanged: true, preserveUiState: false });
    await waitForPluginLoad(plugin);
    expect(searchMockState.managers[0]?.restore).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.syncDocumentStateFromSource).toHaveBeenCalledTimes(1);
  });

  it("keeps registered surfaces available while IndexedDB restore is delayed", async () => {
    const restore = deferred<void>();
    searchMockState.restoreBarrier = restore.promise;
    const { plugin } = createPluginHarness();

    plugin.onload();
    await vi.waitFor(() => expect(searchMockState.managers[0]?.restore).toHaveBeenCalledTimes(1));

    const host = plugin as unknown as {
      registerView: ReturnType<typeof vi.fn>; addRibbonIcon: ReturnType<typeof vi.fn>;
      addCommand: ReturnType<typeof vi.fn>; registerEditorExtension: ReturnType<typeof vi.fn>;
    };
    expect(host.registerView).toHaveBeenCalledTimes(2);
    expect(host.addRibbonIcon).toHaveBeenCalledTimes(1);
    expect(host.addCommand).toHaveBeenCalled();
    expect(host.registerEditorExtension).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.syncDocumentStateFromSource).not.toHaveBeenCalled();

    restore.resolve();
    await waitForPluginLoad(plugin);
    expect(searchMockState.managers[0]?.syncDocumentStateFromSource).toHaveBeenCalledTimes(1);
  });

  it("makes unload final during settings, deferred-view load, and search restore", async () => {
    obsidianMockState.autoRunLayoutReady = false;
    const settingsCase = createPluginHarness();
    const settings = deferred<unknown>();
    (settingsCase.plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockReturnValue(settings.promise);
    settingsCase.plugin.onload();
    settingsCase.app.workspace.onLayoutReady.mock.calls[0]?.[0]?.();
    settingsCase.plugin.onunload();
    settings.resolve(null);
    await waitForPluginLoad(settingsCase.plugin);
    expect(settingsCase.app.vault.on).not.toHaveBeenCalled();

    const viewCase = createPluginHarness();
    const viewLoad = deferred<void>();
    const ViewCtor = FolderCardView as unknown as { new (): FolderCardView & { handleScopeSelection: ReturnType<typeof vi.fn> } };
    const deferredLeaf = { view: {}, loadIfDeferred: vi.fn(async () => {
      await viewLoad.promise; deferredLeaf.view = new ViewCtor();
    }) };
    const root = new (TFolder as unknown as { new (path: string): TFolder })("");
    viewCase.app.vault.getRoot.mockReturnValue(root);
    obsidianMockState.leavesByType["folder-card-view"] = [deferredLeaf];
    viewCase.plugin.onload(); await waitForPluginLoad(viewCase.plugin);
    const activation = (viewCase.plugin as any).activateView();
    await vi.waitFor(() => expect(deferredLeaf.loadIfDeferred).toHaveBeenCalledTimes(1));
    viewCase.plugin.onunload(); viewLoad.resolve();
    await activation;
    expect((deferredLeaf.view as any).handleScopeSelection).not.toHaveBeenCalled();
    expect(viewCase.app.workspace.setActiveLeaf).not.toHaveBeenCalled();
    expect(searchMockState.managers).toHaveLength(0);

    const restoreCase = createPluginHarness();
    const restore = deferred<void>();
    searchMockState.restoreBarrier = restore.promise;
    restoreCase.plugin.onload(); await waitForPluginLoad(restoreCase.plugin);
    obsidianMockState.layoutReadyCallback?.();
    await vi.waitFor(() => expect(searchMockState.managers.at(-1)?.restore).toHaveBeenCalledTimes(1));
    const manager = searchMockState.managers.at(-1)!;
    restoreCase.plugin.onunload(); restore.resolve();
    await waitForPluginLoad(restoreCase.plugin);
    expect(manager.syncDocumentStateFromSource).not.toHaveBeenCalled();
    expect(manager.rebuildFromSource).not.toHaveBeenCalled();
  });

  it("initializes indexed service and attempts restore during startup", async () => {
    const { plugin } = createPluginHarness();

    plugin.onload();
    await waitForPluginLoad(plugin);

    const mockPlugin = plugin as unknown as {
      registerHoverLinkSource: ReturnType<typeof vi.fn>;
      addCommand: ReturnType<typeof vi.fn>;
      registerDomEvent: ReturnType<typeof vi.fn>;
      registerEvent: ReturnType<typeof vi.fn>;
    } & {
      addIcon?: ReturnType<typeof vi.fn>;
    };

    expect(mockPlugin.registerHoverLinkSource).toHaveBeenCalledTimes(1);
    expect(mockPlugin.registerHoverLinkSource).toHaveBeenCalledWith("card-workspace", {
      display: "Card Workspace",
      defaultMod: true,
    });
    expect(mockPlugin.registerHoverLinkSource.mock.invocationCallOrder[0]).toBeLessThan(
      mockPlugin.addCommand.mock.invocationCallOrder[0],
    );
    expect(mockPlugin.registerHoverLinkSource.mock.invocationCallOrder[0]).toBeLessThan(
      mockPlugin.registerEvent.mock.invocationCallOrder[0],
    );
    expect(mockPlugin.registerDomEvent.mock.calls.every((call) => ["dragstart", "unload"].includes(call[1] as string))).toBe(true);

    const obsidianModule = await import("obsidian");
    const addIcon = vi.mocked(obsidianModule.addIcon);
    expect(addIcon).toHaveBeenCalledTimes(13);
    expect(addIcon).toHaveBeenCalledWith("columns-2-plus-right", expect.stringContaining('d="M16 12h6"'));
    for (const tint of CARD_BACKGROUND_TINTS) {
      expect(addIcon).toHaveBeenCalledWith(
        `card-workspace-background-${tint}`,
        expect.stringContaining(`class="fce-card-color-icon fce-card-color-${tint}"`),
      );
    }
    expect(addIcon).toHaveBeenNthCalledWith(
      1,
      "card-workspace",
      expect.stringContaining('d="M3 4v16"'),
    );
    expect(addIcon).toHaveBeenNthCalledWith(
      2,
      "card-workspace-folder",
      expect.stringContaining("fill=\"none\" stroke=\"currentColor\""),
    );
    expect(addIcon).toHaveBeenNthCalledWith(
      3,
      "card-workspace-package-import",
      expect.stringContaining("fill=\"none\" stroke=\"currentColor\""),
    );
    expect(addIcon).toHaveBeenNthCalledWith(
      4,
      "card-workspace-package-export",
      expect.stringContaining("fill=\"none\" stroke=\"currentColor\""),
    );

    expect(searchMockState.indexedServices).toHaveLength(1);
    expect(searchMockState.managers).toHaveLength(1);
    expect(searchMockState.stores[0]?.vaultNamespace).toBe("path:/vault/base");
    expect(searchMockState.indexedServices[0]?.initialize).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.restore).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.restore).toHaveBeenCalledWith(expect.objectContaining({
      vaultNamespace: "path:/vault/base",
      schemaVersion: "phase3-v2",
      tokenizerVersion: "search-text-v4-han-bigram-capped",
      pluginVersion: expect.any(String),
    }));
    expect(searchMockState.managers[0]?.syncDocumentStateFromSource).toHaveBeenCalledTimes(1);
    expect(plugin.getSearchService()).toBe(searchMockState.indexedServices[0]);
  });

  it("keeps indexed service bound and marks indexed initialization failure when startup init fails", async () => {
    const { plugin } = createPluginHarness();
    searchMockState.indexedInitializeShouldFail = true;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    plugin.onload();
    await waitForPluginLoad(plugin);

    expect(searchMockState.indexedServices[0]?.initialize).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.markInitializationFailure).toHaveBeenCalledTimes(1);
    expect(plugin.getSearchService()).toBe(searchMockState.indexedServices[0]);
    expect(plugin.getSearchSnapshot()).toEqual({
      initialized: true,
      disposed: false,
      mode: "indexed",
      status: "error",
      lastError: "indexed init failed",
      health: expect.objectContaining({
        outcome: "failed",
        readiness: "error",
        healthy: false,
        rebuilding: false,
        rebuildRequired: false,
        persistence: "unknown",
        lastError: "indexed init failed",
        detail: "indexed init failed",
      }),
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "[Card Workspace] Indexed search initialization failed.",
      expect.any(Error),
    );
    warnSpy.mockRestore();
  });

  it("registers search status, rebuild, and clear/reset commands", async () => {
    const { plugin } = createPluginHarness();

    plugin.onload();
    await waitForPluginLoad(plugin);

    const addCommandCalls = (plugin as unknown as { addCommand: ReturnType<typeof vi.fn> }).addCommand.mock.calls;
    const searchCommands = addCommandCalls
      .map((entry: unknown[]) => entry[0] as { id: string; name: string })
      .filter((command) => command.id.includes("folder-card-search-index"))
      .map((command) => ({ id: command.id, name: command.name }));

    expect(searchCommands).toHaveLength(4);
    expect(searchCommands).toEqual([
      {
        id: "show-folder-card-search-index-status",
        name: "Show Card Workspace local search index lifecycle status",
      },
      {
        id: "recover-folder-card-search-index",
        name: "Recover Card Workspace local search index lifecycle",
      },
      {
        id: "rebuild-folder-card-search-index",
        name: "Rebuild Card Workspace local search index from notes",
      },
      {
        id: "clear-reset-folder-card-search-index",
        name: "Clear and reset Card Workspace local search index state",
      },
    ]);
  });

  it("registers task editing on load and refreshes it after settings load and save", async () => {
    const { plugin } = createPluginHarness();
    taskEditingMock.refresh.mockClear();
    const hostsBefore = taskEditingMock.hosts.length;

    plugin.onload();
    await waitForPluginLoad(plugin);

    expect(taskEditingMock.hosts.length).toBe(hostsBefore + 1);
    expect(taskEditingMock.refresh).toHaveBeenCalledTimes(1);

    await plugin.saveSettings({ autoDoneDate: true });
    expect(taskEditingMock.refresh).toHaveBeenCalledTimes(2);
  });

  it("routes recover, rebuild, and clear/reset commands through plugin-owned lifecycle", async () => {
    const { plugin } = createPluginHarness();

    plugin.onload();
    await waitForPluginLoad(plugin);

    const commands = (plugin as unknown as { addCommand: ReturnType<typeof vi.fn> }).addCommand.mock.calls.map(
      (entry: unknown[]) => entry[0] as { id: string; callback: () => void },
    );

    const recover = commands.find((command) => command.id === "recover-folder-card-search-index");
    const rebuild = commands.find((command) => command.id === "rebuild-folder-card-search-index");
    const reset = commands.find((command) => command.id === "clear-reset-folder-card-search-index");
    recover?.callback();
    rebuild?.callback();
    reset?.callback();

    // A guarded build persists its attempt marker before starting, so the
    // rebuild lands a tick later than the command callback returns.
    await vi.waitFor(() => {
      expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledTimes(2);
    });

    expect(searchMockState.managers[0]?.restore).toHaveBeenCalledTimes(2);
    expect(searchMockState.managers[0]?.clearAndReset).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.syncDocumentStateFromSource).toHaveBeenCalledTimes(2);
    expect(searchMockState.managers[0]?.restore).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        vaultNamespace: "path:/vault/base",
      }),
    );
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenNthCalledWith(
      1,
      "Manual rebuild command requested local search index rebuild.",
    );
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenNthCalledWith(
      2,
      "Manual clear/reset command requested full local search index rebuild.",
    );
    expect(searchMockState.managers[0]?.clearAndReset).toHaveBeenCalledWith(
      "Manual clear/reset command requested local search index reset.",
    );
    expect(obsidianMockState.notices).toContain(
      "Card Workspace local search index cleared. Rebuilding from notes...",
    );
  });

  it("keeps clear/reset command idempotent while a local index reset is already running", async () => {
    const { plugin } = createPluginHarness();
    const clearAndResetGate = (() => {
      let resolvePromise: (() => void) | null = null;
      const promise = new Promise<void>((resolve) => {
        resolvePromise = resolve;
      });
      return {
        promise,
        resolve(): void {
          resolvePromise?.();
        },
      };
    })();

    searchMockState.managers.length = 0;

    plugin.onload();
    await waitForPluginLoad(plugin);

    searchMockState.managers[0]?.clearAndReset.mockImplementation(async () => {
      await clearAndResetGate.promise;
      return { outcome: "cleared" as const };
    });

    const commands = (plugin as unknown as { addCommand: ReturnType<typeof vi.fn> }).addCommand.mock.calls.map(
      (entry: unknown[]) => entry[0] as { id: string; callback: () => void },
    );
    const reset = commands.find((command) => command.id === "clear-reset-folder-card-search-index");

    reset?.callback();
    reset?.callback();
    await Promise.resolve();

    expect(searchMockState.managers[0]?.clearAndReset).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledTimes(0);

    clearAndResetGate.resolve();

    await vi.waitFor(() => {
      expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledTimes(1);
    });
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledWith(
      "Manual clear/reset command requested full local search index rebuild.",
    );
  });

  it("shows local-only search index status with health fields and query availability", async () => {
    const { plugin } = createPluginHarness();
    searchMockState.currentSnapshot = {
      initialized: true,
      disposed: false,
      mode: "indexed",
      status: "ready",
      lastError: null,
      health: createMockHealth({
        outcome: "rebuilt",
        readiness: "ready",
        healthy: true,
        rebuilding: false,
        rebuildRequired: false,
        persistence: "healthy",
        documentCount: 14,
        rebuildReason: null,
        lastError: null,
        lastSuccessfulRestore: {
          outcome: "restored",
          at: 12,
          documentCount: 11,
          detail: "restored",
        },
        lastSuccessfulBuild: {
          outcome: "rebuilt",
          at: 25,
          documentCount: 14,
          detail: "rebuilt",
        },
      }),
    };

    plugin.onload();
    await waitForPluginLoad(plugin);

    const observability = plugin.getSearchIndexObservabilitySnapshot();
    expect(observability).toEqual({
      status: "ready",
      queriesAllowed: true,
      health: expect.objectContaining({
        outcome: "rebuilt",
        readiness: "ready",
        persistence: "healthy",
        documentCount: 14,
        rebuildReason: null,
        lastError: null,
        lastSuccessfulRestore: {
          outcome: "restored",
          at: 12,
          documentCount: 11,
          detail: "restored",
        },
        lastSuccessfulBuild: {
          outcome: "rebuilt",
          at: 25,
          documentCount: 14,
          detail: "rebuilt",
        },
      }),
    });

    const commands = (plugin as unknown as { addCommand: ReturnType<typeof vi.fn> }).addCommand.mock.calls.map(
      (entry: unknown[]) => entry[0] as { id: string; callback: () => void },
    );
    const status = commands.find((command) => command.id === "show-folder-card-search-index-status");
    status?.callback();

    expect(obsidianMockState.notices).toContain(
      [
        "Card Workspace local search index lifecycle",
        "Status: ready",
        "Query availability: available",
        "Readiness: ready",
        "Persistence: healthy",
        "Documents: 14",
        "Last outcome: rebuilt",
        "Last restore: restored at 12 (11 docs)",
        "Last build: rebuilt at 25 (14 docs)",
        "Rebuild reason: none",
        "Last error: none",
      ].join("\n"),
    );
  });

  it("reports queriesAllowed false for degraded search index states", async () => {
    const cases = [
      {
        status: "building" as const,
        health: createMockHealth({
          outcome: "rebuild-required",
          readiness: "rebuild-required",
          healthy: false,
          rebuilding: true,
          rebuildRequired: true,
          persistence: "healthy",
          documentCount: null,
          lastIndexedAt: null,
          rebuildReason: "folder-rebuild-required",
          lastError: null,
          detail: "Folder rename requires rebuild.",
        }),
      },
      {
        status: "error" as const,
        health: createMockHealth({
          outcome: "failed",
          readiness: "error",
          healthy: false,
          rebuilding: false,
          rebuildRequired: false,
          persistence: "storage-unavailable",
          documentCount: null,
          lastIndexedAt: null,
          rebuildReason: "storage-unavailable",
          lastError: "IndexedDB unavailable.",
          lastSuccessfulRestore: null,
          lastSuccessfulBuild: null,
          detail: "IndexedDB unavailable.",
        }),
      },
    ];

    for (const testCase of cases) {
      searchMockState.currentSnapshot = {
        initialized: true,
        disposed: false,
        mode: "indexed",
        status: testCase.status,
        lastError: testCase.health.lastError,
        health: testCase.health,
      };

      const { plugin } = createPluginHarness();
      plugin.onload();
      await waitForPluginLoad(plugin);

      const observability = plugin.getSearchIndexObservabilitySnapshot();
      expect(observability).toEqual({
        status: testCase.status,
        queriesAllowed: false,
        health: expect.objectContaining({
          outcome: testCase.health.outcome,
          readiness: testCase.health.readiness,
          healthy: false,
          rebuildRequired: testCase.health.rebuildRequired,
          persistence: testCase.health.persistence,
          rebuildReason: testCase.health.rebuildReason,
          lastError: testCase.health.lastError,
        }),
      });
    }
  });

  it("forwards vault mutations to search service and unloads plugin-owned lifecycle without detaching leaves", async () => {
    const { plugin, app } = createPluginHarness();
    const ViewCtor = FolderCardView as unknown as { new (leaf: unknown, plugin: unknown): FolderCardView };
    const viewA = new ViewCtor({}, {});
    const viewB = new ViewCtor({}, {});
    const cleanupA = vi.spyOn(viewA, "cleanupLifecycle");
    const cleanupB = vi.spyOn(viewB, "cleanupLifecycle");
    obsidianMockState.leavesByType["folder-card-view"] = [{ view: viewA }, { view: viewB }];

    plugin.onload();
    await waitForPluginLoad(plugin);

    const createCallback = obsidianMockState.vaultCallbacks.create;
    const createdFile = new TFile() as TFile & { path: string; extension: string };
    createdFile.path = "notes/new-note.md";
    createdFile.extension = "md";
    createCallback?.(createdFile);

    await vi.waitFor(() => {
      expect(searchMockState.indexedServices[0]?.handleVaultMutation).toHaveBeenCalledWith({
        type: "create",
        path: "notes/new-note.md",
        oldPath: null,
        isMarkdown: true,
        isFolder: false,
      });
    });

    await plugin.onunload();

    expect(searchMockState.indexedServices[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(plugin.getSearchService()).toBeNull();
    expect(cleanupA).toHaveBeenCalledTimes(1);
    expect(cleanupB).toHaveBeenCalledTimes(1);
    expect(app.workspace.detachLeavesOfType).not.toHaveBeenCalled();
  });

  it("drops favorited tags that no longer exist anywhere in the vault", async () => {
    const { plugin, app } = createPluginHarness();
    const mockPlugin = plugin as unknown as { loadData: ReturnType<typeof vi.fn> };
    mockPlugin.loadData.mockResolvedValue({
      favorites: [
        { kind: "tag", ref: "work" },
        { kind: "tag", ref: "archive" },
        { kind: "folder", ref: "notes" },
      ],
    });

    const survivor = new TFile() as TFile & { path: string; extension: string };
    survivor.path = "notes/survivor.md";
    survivor.extension = "md";
    app.vault.getMarkdownFiles.mockReturnValue([survivor]);
    obsidianMockState.vaultTagsByPath["notes/survivor.md"] = ["#work/ai"];

    plugin.onload();
    await waitForPluginLoad(plugin);

    const deleted = new TFile() as TFile & { path: string; extension: string };
    deleted.path = "notes/gone.md";
    deleted.extension = "md";
    obsidianMockState.vaultCallbacks.delete?.(deleted);

    // "work" survives through its child tag; "archive" is gone for good.
    // The persisted order is kept verbatim (manual order, no kind re-sort).
    await vi.waitFor(() => {
      expect(plugin.getSettings().favorites).toEqual([
        { kind: "tag", ref: "work" },
        { kind: "folder", ref: "notes" },
      ]);
    });
  });

  it("never prunes favorited tags on create, where the metadata cache may lag", async () => {
    const { plugin, app } = createPluginHarness();
    const mockPlugin = plugin as unknown as { loadData: ReturnType<typeof vi.fn> };
    mockPlugin.loadData.mockResolvedValue({
      favorites: [{ kind: "tag", ref: "archive" }],
    });

    const unparsed = new TFile() as TFile & { path: string; extension: string };
    unparsed.path = "notes/unparsed.md";
    unparsed.extension = "md";
    app.vault.getMarkdownFiles.mockReturnValue([unparsed]);

    plugin.onload();
    await waitForPluginLoad(plugin);

    obsidianMockState.vaultCallbacks.create?.(unparsed);

    expect(plugin.getSettings().favorites).toEqual([{ kind: "tag", ref: "archive" }]);
  });

  it("keeps favorited tags when the vault reports no markdown files to inspect", async () => {
    const { plugin, app } = createPluginHarness();
    const mockPlugin = plugin as unknown as { loadData: ReturnType<typeof vi.fn> };
    mockPlugin.loadData.mockResolvedValue({
      favorites: [{ kind: "tag", ref: "archive" }],
    });
    app.vault.getMarkdownFiles.mockReturnValue([]);

    plugin.onload();
    await waitForPluginLoad(plugin);

    const deleted = new TFile() as TFile & { path: string; extension: string };
    deleted.path = "notes/gone.md";
    deleted.extension = "md";
    obsidianMockState.vaultCallbacks.delete?.(deleted);

    expect(plugin.getSettings().favorites).toEqual([{ kind: "tag", ref: "archive" }]);
  });

  it("treats markdown-to-non-markdown file renames as markdown search mutations", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    const renameCallback = obsidianMockState.vaultCallbacks.rename;
    const renamedFile = new TFile() as TFile & { path: string; extension: string };
    renamedFile.path = "notes/renamed.canvas";
    renamedFile.extension = "canvas";
    renameCallback?.(renamedFile, "notes/renamed.md");

    await vi.waitFor(() => {
      expect(searchMockState.indexedServices[0]?.handleVaultMutation).toHaveBeenCalledWith({
        type: "rename",
        path: "notes/renamed.canvas",
        oldPath: "notes/renamed.md",
        isMarkdown: true,
        isFolder: false,
      });
    });
  });

  it("schedules plugin-owned rebuild when forwarded mutation reaches rebuild-required state", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    const renameCallback = obsidianMockState.vaultCallbacks.rename;
    const TFolderCtor = TFolder as unknown as { new (path: string): TFolder };
    const renamedFolder = new TFolderCtor("archive");
    renameCallback?.(renamedFolder, "notes");

    await vi.waitFor(() => {
      expect(searchMockState.indexedServices[0]?.handleVaultMutation).toHaveBeenCalledWith({
        type: "rename",
        path: "archive",
        oldPath: "notes",
        isMarkdown: false,
        isFolder: true,
      });
    });

    const service = searchMockState.indexedServices[0];
    service?.emitSnapshot({
      ...searchMockState.currentSnapshot,
      status: "building",
      health: {
        ...searchMockState.currentSnapshot.health,
        outcome: "rebuild-required",
        readiness: "rebuild-required",
        rebuilding: true,
        healthy: false,
        rebuildRequired: true,
        rebuildReason: "folder-rebuild-required",
      },
    });

    await vi.waitFor(() => expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledTimes(1));
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledWith(
      "Unsafe vault mutation requires full search rebuild.",
    );
  });

  it("delivers snapshots once through the subscription seam with boundary-only recovery notices", async () => {
    const { plugin } = createPluginHarness();
    const ViewCtor = FolderCardView as unknown as { new (): { onSearchSnapshot: ReturnType<typeof vi.fn> } };
    const view = new ViewCtor();
    obsidianMockState.leavesByType["folder-card-view"] = [{ view }];

    const seenStatuses: string[] = [];
    const unsubscribe = plugin.subscribeSearchSnapshots((snapshot) => {
      seenStatuses.push(snapshot.status);
      (view.onSearchSnapshot as unknown as () => void)();
    });

    plugin.onload();
    await waitForPluginLoad(plugin);

    const service = searchMockState.indexedServices[0];
    service?.emitSnapshot({
      ...searchMockState.currentSnapshot,
      status: "building",
      health: {
        ...searchMockState.currentSnapshot.health,
        outcome: "rebuild-required",
        readiness: "rebuild-required",
        rebuilding: true,
        healthy: false,
        rebuildRequired: true,
      },
    });
    service?.emitSnapshot({
      ...searchMockState.currentSnapshot,
      status: "ready",
      health: {
        ...searchMockState.currentSnapshot.health,
        outcome: "rebuilt",
        readiness: "ready",
        rebuilding: false,
        healthy: true,
        rebuildRequired: false,
      },
    });

    expect(view.onSearchSnapshot).toHaveBeenCalledTimes(seenStatuses.length);
    expect(seenStatuses).toContain("ready");
    expect(seenStatuses).toContain("building");
    expect(obsidianMockState.notices).toEqual([
      "Card Workspace search index requires recovery.",
      "Card Workspace search index is ready.",
    ]);

    unsubscribe();
  });

  it("schedules startup rebuild after restore requires rebuild", async () => {
    const { plugin } = createPluginHarness();
    searchMockState.restoreResult = {
      status: "building",
      outcome: "rebuild-required",
      detail: "missing persisted index",
    };

    plugin.onload();
    await waitForPluginLoad(plugin);
    await Promise.resolve();

    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledWith(
      "Startup restore required full search rebuild.",
    );
  });

  it("defers first-run startup rebuild and vault observers until layout ready", async () => {
    obsidianMockState.autoRunLayoutReady = false;
    const { plugin, app } = createPluginHarness();
    searchMockState.restoreResult = {
      status: "building",
      outcome: "rebuild-required",
      detail: "missing persisted index",
    };

    plugin.onload();
    await waitForPluginLoad(plugin);

    expect(searchMockState.managers).toHaveLength(0);
    expect(app.vault.on).not.toHaveBeenCalled();

    obsidianMockState.layoutReadyCallback?.();
    await waitForPluginLoad(plugin);

    expect(app.vault.on).toHaveBeenCalledTimes(4);
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledWith(
      "Startup restore required full search rebuild.",
    );
  });

  it("restores the index only after the foreground layout startup boundary", async () => {
    obsidianMockState.autoRunLayoutReady = false;
    const { plugin, app } = createPluginHarness();

    plugin.onload();
    await waitForPluginLoad(plugin);

    expect(plugin.getSearchIndexObservabilitySnapshot()).toBeNull();
    expect(searchMockState.managers).toHaveLength(0);
    expect(app.vault.on).not.toHaveBeenCalled();

    obsidianMockState.layoutReadyCallback?.();
    await waitForPluginLoad(plugin);

    expect(plugin.getSearchIndexObservabilitySnapshot()).toEqual({
      status: "ready",
      queriesAllowed: true,
      health: expect.objectContaining({
        outcome: "restored",
        readiness: "ready",
        healthy: true,
        rebuildRequired: false,
      }),
    });
    expect(searchMockState.managers[0]?.syncDocumentStateCallCount()).toBe(1);
    expect(searchMockState.managers[0]?.syncDocumentStateFromSource).toHaveBeenCalledTimes(1);
    expect(app.vault.on).toHaveBeenCalledTimes(4);

    const indexedService = searchMockState.indexedServices[0] as {
      query: (request: {
        query: string;
        candidatePaths: string[];
      }) => Promise<unknown>;
    };
    const queryResult = await indexedService.query({
      query: "alpha",
      candidatePaths: ["notes/a.md"],
    });
    expect(queryResult).toEqual({
      mode: "indexed",
      status: "ready",
      execution: "indexed-ready",
      orderedPaths: [],
    });

  });

  it("keeps recovery and rebuild commands idempotent before layout ready after missing store restore", async () => {
    obsidianMockState.autoRunLayoutReady = false;
    const { plugin, app } = createPluginHarness();
    searchMockState.restoreResult = {
      status: "building",
      outcome: "rebuild-required",
      detail: "missing persisted index",
    };

    plugin.onload();
    await waitForPluginLoad(plugin);

    const commands = (plugin as unknown as { addCommand: ReturnType<typeof vi.fn> }).addCommand.mock.calls.map(
      (entry: unknown[]) => entry[0] as { id: string; callback: () => void },
    );
    const recover = commands.find((command) => command.id === "recover-folder-card-search-index");
    const rebuild = commands.find((command) => command.id === "rebuild-folder-card-search-index");

    recover?.callback();
    recover?.callback();
    rebuild?.callback();
    rebuild?.callback();
    await Promise.resolve();
    await Promise.resolve();

    expect(searchMockState.managers[0]?.restore).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.rebuildFromSource).not.toHaveBeenCalled();
    expect(app.vault.on).not.toHaveBeenCalled();

    obsidianMockState.layoutReadyCallback?.();
    await waitForPluginLoad(plugin);

    expect(app.vault.on).toHaveBeenCalledTimes(4);
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledTimes(1);
    expect(searchMockState.managers[0]?.rebuildFromSource).toHaveBeenCalledWith(
      "Manual rebuild command requested local search index rebuild.",
    );
  });

  it("does not emit duplicate degraded notices for repeated failure snapshots", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    const service = searchMockState.indexedServices[0];
    service?.emitSnapshot({
      ...searchMockState.currentSnapshot,
      status: "error",
      health: {
        ...searchMockState.currentSnapshot.health,
        outcome: "failed",
        readiness: "error",
        healthy: false,
        rebuildRequired: false,
      },
    });
    service?.emitSnapshot({
      ...searchMockState.currentSnapshot,
      status: "error",
      health: {
        ...searchMockState.currentSnapshot.health,
        outcome: "failed",
        readiness: "error",
        healthy: false,
        rebuildRequired: false,
      },
    });

    expect(obsidianMockState.notices.filter((message) => message.includes("requires recovery"))).toHaveLength(1);
  });
});

describe("CardWorkspacePlugin metadata event bus", () => {
  beforeEach(() => {
    obsidianMockState.layoutReadyCallback = null;
    obsidianMockState.autoRunLayoutReady = true;
    obsidianMockState.workspaceCallbacks = {};
    obsidianMockState.vaultCallbacks = {};
    obsidianMockState.metadataCacheCallbacks = {};
    obsidianMockState.leavesByType = {};
    obsidianMockState.targetPickers = [];
    vi.clearAllMocks();
  });

  it("registers metadataCache changed then resolved observers through registerEvent at layout-ready", async () => {
    obsidianMockState.autoRunLayoutReady = false;
    const { plugin, app } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    expect(app.metadataCache.on).not.toHaveBeenCalled();

    obsidianMockState.layoutReadyCallback?.();
    await waitForPluginLoad(plugin);

    expect(app.metadataCache.on).toHaveBeenCalledTimes(2);
    expect(app.metadataCache.on).toHaveBeenNthCalledWith(1, "changed", expect.any(Function));
    expect(app.metadataCache.on).toHaveBeenNthCalledWith(2, "resolved", expect.any(Function));
    const changedRef = app.metadataCache.on.mock.results[0]?.value;
    const resolvedRef = app.metadataCache.on.mock.results[1]?.value;
    const registerEvent = (plugin as unknown as { registerEvent: ReturnType<typeof vi.fn> }).registerEvent;
    expect(registerEvent).toHaveBeenCalledWith(changedRef);
    expect(registerEvent).toHaveBeenCalledWith(resolvedRef);
  });

  it("disposeRuntime disposes the metadata event bus so later publish delivers nothing", async () => {
    const { plugin } = createPluginHarness();
    plugin.onload();
    await waitForPluginLoad(plugin);

    const received: string[] = [];
    plugin.subscribeMetadataEvents((event) => {
      received.push(event.path);
    });

    (plugin as unknown as { disposeRuntime: () => void }).disposeRuntime();
    await     (plugin as unknown as {
      metadataEventBus: { publish: (event: { kind: "changed" | "resolved"; path: string }) => Promise<void> };
    }).metadataEventBus.publish({ kind: "changed", path: "notes/a.md" });

    expect(received).toEqual([]);
  });

  it("exposes an on-demand task index that stays empty through load and inert after unload", async () => {
    const { plugin, app } = createPluginHarness();
    const index = plugin.getTaskIndex();
    const listener = vi.fn();
    index.subscribe(listener);
    expect(index.get("notes/a.md")).toBeNull();

    plugin.onload();
    await waitForPluginLoad(plugin);

    expect(index.get("notes/a.md")).toBeNull();
    expect(listener).not.toHaveBeenCalled();
    expect(app.vault.cachedRead).not.toHaveBeenCalled();
    plugin.onunload();
    await expect(index.ensure(["notes/a.md"])).resolves.toBeUndefined();
    expect(index.get("notes/a.md")).toBeNull();
    expect(app.vault.cachedRead).not.toHaveBeenCalled();
  });
});

describe("CardWorkspacePlugin unsupported settings schema (C4)", () => {
  const futureDocument = {
    schemaVersion: 3,
    preferences: { futureOnly: { nested: [1] } },
    workspace: { unknownWorkspace: true },
    userData: { boxes: "opaque-future-shape" },
  };

  beforeEach(() => {
    obsidianMockState.notices = [];
    obsidianMockState.leavesByType = {};
    // Isolate from search-lifecycle state left by earlier tests in this file.
    searchMockState.restoreBarrier = null;
    searchMockState.restoreResult = { status: "ready", outcome: "restored", detail: "restored" };
    searchMockState.currentSnapshot = {
      initialized: true,
      disposed: false,
      mode: "indexed",
      status: "ready",
      lastError: null,
      health: createMockHealth(),
    };
  });

  afterEach(() => {
    obsidianMockState.leavesByType = {};
  });

  async function createBlockedPlugin(): Promise<{
    plugin: CardWorkspacePlugin;
    raw: typeof futureDocument;
  }> {
    const raw = structuredClone(futureDocument);
    const { plugin } = createPluginHarness();
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue(raw);
    plugin.onload();
    await waitForPluginLoad(plugin);
    return { plugin, raw };
  }

  it("degrades to a default read-only view with one localized startup notice and no write", async () => {
    const { plugin, raw } = await createBlockedPlugin();
    const rawJson = JSON.stringify(raw);
    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;

    expect(obsidianMockState.notices).toEqual([
      getAppStrings("en").settingsSchemaUnsupportedNotice,
    ]);
    // Usable default read view: the plugin registered and browses from root.
    expect(plugin.getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(saveData).not.toHaveBeenCalled();
    expect(JSON.stringify(raw)).toBe(rawJson);
  });

  it("carries a distinct localized notice string for Chinese", () => {
    expect(getAppStrings("zh").settingsSchemaUnsupportedNotice)
      .not.toBe(getAppStrings("en").settingsSchemaUnsupportedNotice);
    expect(getAppStrings("zh").settingsSchemaUnsupportedNotice.length).toBeGreaterThan(0);
  });

  it("shows the same notice and rejects explicit writes without view updates or disk writes", async () => {
    const { plugin } = await createBlockedPlugin();
    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;
    saveData.mockClear();
    obsidianMockState.notices = [];

    const ViewCtor = FolderCardView as unknown as {
      new (): FolderCardView & { applyUpdateIntent: ReturnType<typeof vi.fn> };
    };
    const view = new ViewCtor();
    obsidianMockState.leavesByType["folder-card-view"] = [{ view }];

    await expect(plugin.saveSettings({ previewLines: 7 }))
      .rejects.toBeInstanceOf(UnsupportedSettingsSchemaError);

    expect(obsidianMockState.notices).toEqual([
      getAppStrings("en").settingsSchemaUnsupportedNotice,
    ]);
    expect(view.applyUpdateIntent).not.toHaveBeenCalled();
    expect(saveData).not.toHaveBeenCalled();
    expect(plugin.getSettings().previewLines).toBe(DEFAULT_SETTINGS.previewLines);

    // An empty patch is not a write attempt: no notice, no rejection.
    obsidianMockState.notices = [];
    await expect(plugin.saveSettings({ previewLines: undefined })).resolves.toBeUndefined();
    expect(obsidianMockState.notices).toEqual([]);
  });

  it("preserves the future document byte-for-byte across load, rejected writes, and unload", async () => {
    const { plugin, raw } = await createBlockedPlugin();
    const rawJson = JSON.stringify(raw);
    const saveData = (plugin as unknown as { saveData: ReturnType<typeof vi.fn> }).saveData;

    await expect(plugin.saveSettings({ previewLines: 7 }))
      .rejects.toBeInstanceOf(UnsupportedSettingsSchemaError);
    plugin.onunload();
    // Let the detached settings flush settle; it must resolve without a write.
    await Promise.resolve();
    await Promise.resolve();

    expect(saveData).not.toHaveBeenCalled();
    expect(JSON.stringify(raw)).toBe(rawJson);
  });
});


describe("template creation assembly", () => {
  beforeEach(() => { vi.stubGlobal("document", new EventTarget()); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  function templateOpenHarness() {
    const { plugin, app } = createPluginHarness();
    const template = { id: "t", filePath: "Templates/Daily.md", targetFolderPath: "", dateFormat: "YYYY", timeFormat: "HH" };
    mutateStoreMemory(plugin, { noteTemplates: [template] });
    const target = Object.assign(new TFile(), { path: "generated.md" });
    const view = Object.assign(new MarkdownView({} as never), { file: target });
    const cursor = { content: "new body\n\nold body", offset: 8 };
    const create = vi.spyOn(NoteCreationService.prototype, "createTemplateNote").mockResolvedValue({ file: target, created: false, cursor });
    app.vault.getAbstractFileByPath.mockReturnValue(target);
    app.workspace.getActiveViewOfType.mockReturnValue(view);
    vi.mocked(focusTemplateNote).mockClear();
    return { plugin, app, target, view, cursor, create };
  }

  it("focuses the opened template note at the cursor snapshot returned by the write", async () => {
    const h = templateOpenHarness();
    await h.plugin.createNoteFromTemplate("t");
    expect(focusTemplateNote).toHaveBeenCalledWith(h.view, h.cursor, expect.any(Function), expect.any(AbortSignal));
  });

  it.each(["input", "leaf-change", "newer-open", "unload"])("does not open a delayed template result after %s", async (reason) => {
    const h = templateOpenHarness();
    const gate = deferred<{ file: TFile; created: boolean; cursor: typeof h.cursor }>();
    h.create.mockReturnValueOnce(gate.promise);
    const open = vi.spyOn(h.plugin, "openTemplateNoteFile");
    const pending = h.plugin.createNoteFromTemplate("t");
    if (reason === "input") document.dispatchEvent(new Event("keydown"));
    else if (reason === "leaf-change") getWorkspaceCallback("active-leaf-change")();
    else if (reason === "newer-open") await h.plugin.openNoteFromCard(h.target.path, "new-tab");
    else h.plugin.onunload();
    gate.resolve({ file: h.target, created: false, cursor: h.cursor });
    await pending;
    expect(open).not.toHaveBeenCalled();
    expect(focusTemplateNote).not.toHaveBeenCalled();
  });

  it("lets a newer template click supersede an earlier pending open", async () => {
    const h = templateOpenHarness();
    const gate = deferred<{ file: TFile; created: boolean; cursor: typeof h.cursor }>();
    h.create.mockReturnValueOnce(gate.promise);
    const open = vi.spyOn(h.plugin, "openTemplateNoteFile");
    const older = h.plugin.createNoteFromTemplate("t");
    await h.plugin.createNoteFromTemplate("t");
    gate.resolve({ file: h.target, created: false, cursor: h.cursor });
    await older;
    expect(open).toHaveBeenCalledOnce();
    expect(focusTemplateNote).toHaveBeenCalledOnce();
  });

  it("does not focus another editor if the active view changes while openFile is pending", async () => {
    const h = templateOpenHarness();
    const gate = deferred();
    h.app.workspace.getLeaf.mockReturnValue({ openFile: vi.fn(() => gate.promise) });
    const pending = h.plugin.createNoteFromTemplate("t");
    await Promise.resolve(); await Promise.resolve();
    h.app.workspace.getActiveViewOfType.mockReturnValue(new MarkdownView({} as never));
    gate.resolve();
    await pending;
    expect(focusTemplateNote).not.toHaveBeenCalled();
  });

  it("opens the service target while keeping linked card scopes and passes one time snapshot", async () => {
    const { plugin, app } = createPluginHarness();
    const template = { id: "t", filePath: "Templates/Daily.md", targetFolderPath: "", dateFormat: "YYYY", timeFormat: "HH" };
    mutateStoreMemory(plugin, { noteTemplates: [template] });
    const target = Object.assign(new TFile(), { path: "generated.md" });
    const create = vi.spyOn(NoteCreationService.prototype, "createTemplateNote").mockResolvedValueOnce({ file: target, created: false });
    const view = new (FolderCardView as unknown as { new(): { setSelectedFile: ReturnType<typeof vi.fn> } })();
    view.setSelectedFile = vi.fn();
    obsidianMockState.leavesByType["folder-card-view"] = [{ view }] as never;
    app.vault.getAbstractFileByPath.mockReturnValue(target);
    try {
      await plugin.createNoteFromTemplate("t");
      expect(create).toHaveBeenCalledWith(template, expect.any(Date));
      expect(view.setSelectedFile).toHaveBeenCalledWith("generated.md", true);
    } finally { create.mockRestore(); }
  });
});


describe("template editor opening", () => {
  beforeEach(() => { vi.mocked(focusTemplateEditor).mockClear(); });
  it("registers the native file menu without requiring a card view", async () => {
    const { plugin } = createPluginHarness();
    const append = vi.spyOn(TemplateActions.prototype, "appendFileMenu");
    plugin.onload(); await waitForPluginLoad(plugin);
    const menu = new Menu(), file = Object.assign(new TFile(), { path: "Card Workspace Templates/Daily.md" });
    obsidianMockState.workspaceCallbacks["file-menu"]!(menu, file, "file-explorer");
    expect(append).toHaveBeenCalledExactlyOnceWith(menu, file);
    obsidianMockState.workspaceCallbacks["file-menu"]!(menu, Object.assign(new TFolder(), { path: "Templates" }), "file-explorer");
    expect(append).toHaveBeenCalledOnce();
    expect((plugin as unknown as { registerEvent: ReturnType<typeof vi.fn> }).registerEvent).toHaveBeenCalledWith({ eventName: "file-menu" });
    plugin.onunload();
    obsidianMockState.workspaceCallbacks["file-menu"]!(menu, file, "file-explorer");
    expect(append).toHaveBeenCalledOnce();
    append.mockRestore();
  });
  it("waits for settings initialization before allowing template filesystem operations", async () => {
    const { plugin } = createPluginHarness();
    const barrier = deferred();
    (plugin as unknown as { settingsReadyPromise: Promise<void> }).settingsReadyPromise = barrier.promise;
    const work = vi.fn(async () => true);
    const pending = plugin.runTemplateOperation(work);
    await Promise.resolve(); await Promise.resolve();
    expect(work).not.toHaveBeenCalled();
    barrier.resolve(); await expect(pending).resolves.toBe(true);
    expect(work).toHaveBeenCalledOnce();
  });
  it("switches a template to editing mode and requests title selection", async () => {
    const { plugin, app } = createPluginHarness();
    vi.spyOn(plugin, "openTemplateNoteFile").mockResolvedValueOnce(undefined);
    const leaf = { getViewState: vi.fn(() => ({ type: "markdown", state: { file: "Template.md", mode: "preview" } })), setViewState: vi.fn(async () => undefined) };
    const view = Object.assign(new MarkdownView(leaf as never), { file: { path: "Template.md" }, getState: () => ({ file: "Template.md", mode: "preview", source: false }) });
    app.workspace.getActiveViewOfType.mockReturnValue(view);
    await plugin.openTemplateEditor("Template.md", true);
    expect(leaf.setViewState).toHaveBeenCalledWith({ type: "markdown", state: { file: "Template.md", mode: "source", source: false } });
    expect(focusTemplateEditor).toHaveBeenCalledWith(view, true, expect.any(Function));
  });
  it("drops a pending focus request if the active editor changes during mode switching", async () => {
    const { plugin, app } = createPluginHarness();
    vi.spyOn(plugin, "openTemplateNoteFile").mockResolvedValueOnce(undefined);
    const barrier = deferred();
    const leaf = { getViewState: () => ({ type: "markdown" }), setViewState: vi.fn(() => barrier.promise) };
    const view = Object.assign(new MarkdownView(leaf as never), { file: { path: "Template.md" }, getState: () => ({ file: "Template.md" }) });
    app.workspace.getActiveViewOfType.mockReturnValue(view);
    const pending = plugin.openTemplateEditor("Template.md", true);
    await vi.waitFor(() => expect(leaf.setViewState).toHaveBeenCalled());
    app.workspace.getActiveViewOfType.mockReturnValue(null); barrier.resolve(); await pending;
    expect(focusTemplateEditor).not.toHaveBeenCalled();
  });
});


describe("quick input startup and lifetime", () => {
  beforeEach(() => { obsidianMockState.autoRunLayoutReady = true; obsidianMockState.leavesByType = {}; });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); obsidianMockState.leavesByType = {}; });
  it("registers a saved global shortcut after layout readiness and before search, without initializing quick input", async () => {
    const { plugin } = createPluginHarness();
    obsidianMockState.autoRunLayoutReady = false;
    const shared = new Map<string, () => void>();
    const register = vi.fn((key: string, callback: () => void) => { shared.set(key, callback); return true; });
    const unregister = vi.fn((key: string) => { shared.delete(key); });
    vi.stubGlobal("electron", { remote: { globalShortcut: { register, unregister, isRegistered: (key: string) => shared.has(key) } } });
    (plugin as unknown as { loadData: ReturnType<typeof vi.fn> }).loadData.mockResolvedValue({ schemaVersion: 2, preferences: { quickInputGlobalShortcut: "Control+Shift+Q" } });
    const initialization = vi.spyOn(plugin.quickInputShortcut, "start");
    const searchInitialization = vi.spyOn((plugin as unknown as { searchCoordinator: { initialize(): Promise<void> } }).searchCoordinator, "initialize");
    plugin.onload(); await Promise.resolve(); await Promise.resolve();
    expect(register).not.toHaveBeenCalled();
    obsidianMockState.layoutReadyCallback!(); await waitForPluginLoad(plugin);
    expect(register).toHaveBeenCalledExactlyOnceWith("Control+Shift+Q", expect.any(Function));
    const internals = plugin as unknown as { quickInputManager: unknown; quickInputInitialization: unknown };
    expect(internals.quickInputManager).toBeNull(); expect(internals.quickInputInitialization).toBeNull();
    expect(initialization).toHaveBeenCalledOnce();
    expect(register.mock.invocationCallOrder[0]).toBeLessThan(searchInitialization.mock.invocationCallOrder[0]!);
    const open = vi.spyOn(plugin, "openQuickInput").mockResolvedValue({ outcome: "ok", value: undefined });
    shared.get("Control+Shift+Q")!(); expect(open).toHaveBeenCalledExactlyOnceWith();
    plugin.onunload(); expect(unregister).toHaveBeenCalledExactlyOnceWith("Control+Shift+Q");
  });

  it("detaches invalid restored quick-input leaves while preserving ordinary leaves", async () => {
    const { plugin } = createPluginHarness();
    const stale = { detach: vi.fn() }, ordinary = { detach: vi.fn() };
    obsidianMockState.leavesByType["card-workspace-quick-input"] = [stale];
    obsidianMockState.leavesByType["markdown"] = [ordinary];
    plugin.onload(); await waitForPluginLoad(plugin);
    expect(stale.detach).toHaveBeenCalledOnce(); expect(ordinary.detach).not.toHaveBeenCalled();
  });
});

describe("mobile sidebar card opening", () => {
  function setup() {
    const h = createPluginHarness();
    Object.assign(h.plugin, { runtimePlatform: { ...h.plugin.runtimePlatform, device: "phone" } });
    const collapse = vi.fn();
    Object.assign(h.app.workspace.leftSplit, { collapsed: false, collapse });
    const source = { leaf: { getRoot: () => h.app.workspace.leftSplit } };
    const editor = {};
    h.app.workspace.getActiveViewOfType.mockImplementation((ctor) => ctor === FolderCardView ? source : editor);
    const leaf = { view: editor, getRoot: () => h.app.workspace.rootSplit, openFile: vi.fn(async () => {}) };
    h.app.workspace.getLeaf.mockReturnValue(leaf);
    h.app.workspace.getLeavesOfType.mockReturnValue([source.leaf]);
    const file = Object.assign(new TFile(), { path: "note.md" });
    h.app.vault.getAbstractFileByPath.mockReturnValue(file);
    return { ...h, collapse, leaf, file };
  }
  it("collapses the mobile drawer after a successful main-workspace card open", async () => {
    const h = setup(); await h.plugin.openNoteFromCard(h.file.path, "new-tab");
    expect(h.collapse).toHaveBeenCalledOnce();
  });
  it("keeps the drawer available after a failed open", async () => {
    const h = setup(); h.leaf.openFile.mockRejectedValue(new Error("failed"));
    await expect(h.plugin.openNoteFromCard(h.file.path, "new-tab")).rejects.toThrow("failed");
    expect(h.collapse).not.toHaveBeenCalled();
  });
  it("does not collapse the drawer for an obsolete open", async () => {
    const h = setup(), pending = deferred<void>();
    h.leaf.openFile.mockImplementationOnce(() => pending.promise);
    const first = h.plugin.openNoteFromCard(h.file.path, "new-tab");
    await vi.waitFor(() => expect(h.leaf.openFile).toHaveBeenCalledOnce());
    await h.plugin.openNoteFromCard(h.file.path, "new-tab");
    h.collapse.mockClear(); pending.resolve(); await first;
    expect(h.collapse).not.toHaveBeenCalled();
  });
  it("does not collapse another active sidebar view", async () => {
    const h = setup(); h.app.workspace.getActiveViewOfType.mockReturnValue(null);
    await h.plugin.openNoteFromCard(h.file.path, "new-tab"); expect(h.collapse).not.toHaveBeenCalled();
  });
});

it("shares concurrent view activation rather than creating duplicate leaves", async () => {
  obsidianMockState.leavesByType = {};
  const { plugin, app } = createPluginHarness(), opening = deferred<void>();
  const ViewCtor = FolderCardView as unknown as { new (): FolderCardView };
  const view = new ViewCtor();
  const leaf = { view, setViewState: vi.fn(() => opening.promise), detach: vi.fn() };
  app.workspace.getLeftLeaf.mockReturnValue(leaf);
  const activate = () => (plugin as unknown as { activateView(): Promise<FolderCardView | null> }).activateView();
  const first = activate(), second = activate(); opening.resolve();
  expect(await first).toBe(view); expect(await second).toBe(view);
  expect(app.workspace.getLeftLeaf).toHaveBeenCalledOnce();
});

describe("desktop workspace target selection and independent panes", () => {
  const ownWindow = {} as Window;
  const otherWindow = {} as Window;

  beforeEach(() => {
    obsidianMockState.leavesByType = {};
    obsidianMockState.targetPickers = [];
    obsidianMockState.autoRunLayoutReady = true;
    vi.stubGlobal("activeWindow", ownWindow);
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  function targetHarness() {
    const harness = createPluginHarness();
    Object.assign(harness.app.workspace, {
      containerEl: { ownerDocument: { defaultView: ownWindow } },
      iterateAllLeaves: (callback: (leaf: unknown) => void) => {
        for (const leaves of Object.values(obsidianMockState.leavesByType)) leaves.forEach(callback);
      },
    });
    return harness;
  }

  function view() {
    return new (FolderCardView as unknown as { new (): FolderCardView & {
      loadedScope: boolean; currentStream: boolean; cardScope: unknown;
      handleScopeSelection: ReturnType<typeof vi.fn>; waitForForeground: ReturnType<typeof vi.fn>;
      applyUpdateIntent: ReturnType<typeof vi.fn>;
    } })();
  }

  function leafFor(candidate: unknown, win: Window, root: unknown = {}) {
    if (candidate && typeof candidate === "object" && !("getViewType" in candidate)) {
      Object.assign(candidate, { getViewType: () => "folder-card-view" });
    }
    return {
      view: candidate,
      getContainer: () => ({ win }), getRoot: () => root,
      getViewState: vi.fn(() => ({ type: "folder-card-view", state: {} })),
      setViewState: vi.fn(async () => undefined), detach: vi.fn(),
    };
  }

  async function choose(index: number): Promise<void> {
    await vi.waitFor(() => expect(obsidianMockState.targetPickers).toHaveLength(1));
    const picker = obsidianMockState.targetPickers[0]!;
    picker.onChooseItem(picker.getItems()[index]);
    picker.close();
  }

  it("directly activates the only same-window candidate without loading another window", async () => {
    const { plugin, app } = targetHarness();
    const selected = view();
    const local = leafFor(selected, ownWindow);
    const foreign = { ...leafFor({}, otherWindow), loadIfDeferred: vi.fn(async () => undefined) };
    obsidianMockState.leavesByType["folder-card-view"] = [foreign, local];
    await expect((plugin as any).activateView()).resolves.toBe(selected);
    expect(obsidianMockState.targetPickers).toHaveLength(0);
    expect(app.workspace.setActiveLeaf).toHaveBeenCalledExactlyOnceWith(local, { focus: false });
    expect(foreign.loadIfDeferred).not.toHaveBeenCalled();
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
  });

  it("chooses among same-window deferred leaves before loading only the selected target", async () => {
    const { plugin, app } = targetHarness();
    const selected = view();
    const first = { ...leafFor({}, ownWindow), loadIfDeferred: vi.fn(async () => undefined) };
    const second = { ...leafFor({}, ownWindow), loadIfDeferred: vi.fn(async () => { second.view = selected; }) };
    const foreign = { ...leafFor({}, otherWindow), loadIfDeferred: vi.fn(async () => undefined) };
    obsidianMockState.leavesByType["folder-card-view"] = [first, foreign, second];
    const activation = (plugin as any).activateView();
    expect(first.loadIfDeferred).not.toHaveBeenCalled();
    expect(second.loadIfDeferred).not.toHaveBeenCalled();
    await choose(1);
    expect(obsidianMockState.targetPickers[0]!.getItems().map(item => item.leaf)).toEqual([first, second]);
    await expect(activation).resolves.toBe(selected);
    expect(second.loadIfDeferred).toHaveBeenCalledOnce();
    expect(first.loadIfDeferred).not.toHaveBeenCalled();
    expect(foreign.loadIfDeferred).not.toHaveBeenCalled();
    expect(app.workspace.revealLeaf).toHaveBeenCalledExactlyOnceWith(second);
  });

  it("cancels a global source request without activation, loading, creation or broadcast", async () => {
    const { plugin, app } = targetHarness();
    const first = view(), second = view();
    const a = leafFor(first, ownWindow), b = leafFor(second, ownWindow);
    obsidianMockState.leavesByType["folder-card-view"] = [a, b];
    app.vault.getAbstractFileByPath.mockReturnValue(new (TFolder as any)("notes"));
    const selection = plugin.selectFolderByPath("notes", "programmatic");
    await vi.waitFor(() => expect(obsidianMockState.targetPickers).toHaveLength(1));
    obsidianMockState.targetPickers[0]!.close();
    await selection;
    expect(first.handleScopeSelection).not.toHaveBeenCalled();
    expect(second.handleScopeSelection).not.toHaveBeenCalled();
    expect(app.workspace.revealLeaf).not.toHaveBeenCalled();
    expect(app.workspace.setActiveLeaf).not.toHaveBeenCalled();
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
  });

  it("sends a desktop global source request only to the chosen workspace", async () => {
    const { plugin, app } = targetHarness();
    const first = view(), second = view();
    obsidianMockState.leavesByType["folder-card-view"] = [leafFor(first, ownWindow), leafFor(second, ownWindow)];
    app.vault.getAbstractFileByPath.mockReturnValue(new (TFolder as any)("notes"));
    const selection = plugin.selectFolderByPath("notes", "programmatic");
    await choose(1);
    await selection;
    expect(first.handleScopeSelection).not.toHaveBeenCalled();
    expect(second.handleScopeSelection).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scope: createFolderScope("notes", true) }));
  });

  it("asks before a global folder entry while a native modal popout owns activeWindow", async () => {
    const { plugin, app } = targetHarness();
    const first = view(), second = view(), third = view();
    const leaves = [first, second, third].map(candidate => {
      Object.assign(candidate, { containerEl: { ownerDocument: { defaultView: ownWindow } } });
      return leafFor(candidate, ownWindow);
    });
    Object.assign(app.workspace, {
      containerEl: { ownerDocument: { defaultView: ownWindow } },
      iterateAllLeaves: (cb: (leaf: unknown) => void) => leaves.forEach(cb),
    });
    app.workspace.getActiveViewOfType.mockReturnValue({ containerEl: { ownerDocument: { defaultView: ownWindow } } });
    vi.stubGlobal("activeWindow", otherWindow); // Settings popup, not a workspace container.
    obsidianMockState.leavesByType["folder-card-view"] = leaves;
    app.vault.getAbstractFileByPath.mockReturnValue(new (TFolder as any)("B"));
    const selection = plugin.selectFolderByPath("B", "panel-picker");
    await vi.waitFor(() => expect(obsidianMockState.targetPickers).toHaveLength(1));
    expect(obsidianMockState.targetPickers[0]!.getItems().map(item => item.leaf)).toEqual(leaves);
    obsidianMockState.targetPickers[0]!.close(); await selection;
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
    expect(app.workspace.revealLeaf).not.toHaveBeenCalled();
    for (const candidate of [first, second, third]) expect(candidate.handleScopeSelection).not.toHaveBeenCalled();
  });

  it("keeps an actual floating workspace window distinct from the main window", async () => {
    const { plugin, app } = targetHarness();
    const main = leafFor(view(), ownWindow);
    const floating = [leafFor(view(), otherWindow), leafFor(view(), otherWindow)];
    Object.assign(app.workspace, {
      containerEl: { ownerDocument: { defaultView: ownWindow } },
      iterateAllLeaves: (cb: (leaf: unknown) => void) => [main, ...floating].forEach(cb),
    });
    vi.stubGlobal("activeWindow", otherWindow);
    obsidianMockState.leavesByType["folder-card-view"] = [main, ...floating];
    const activation = (plugin as any).activateView();
    await vi.waitFor(() => expect(obsidianMockState.targetPickers).toHaveLength(1));
    expect(obsidianMockState.targetPickers[0]!.getItems().map(item => item.leaf)).toEqual(floating);
    obsidianMockState.targetPickers[0]!.close(); await activation;
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
    expect(app.workspace.revealLeaf).not.toHaveBeenCalled();
  });

  it("resolves a modal popout to a floating active view rather than the main window", async () => {
    const { plugin, app } = targetHarness();
    const main = leafFor(view(), ownWindow);
    const floating = [leafFor(view(), otherWindow), leafFor(view(), otherWindow)];
    Object.assign(app.workspace, {
      containerEl: { ownerDocument: { defaultView: ownWindow } },
      iterateAllLeaves: (cb: (leaf: unknown) => void) => [main, ...floating].forEach(cb),
    });
    app.workspace.getActiveViewOfType.mockReturnValue({ containerEl: { ownerDocument: { defaultView: otherWindow } } });
    vi.stubGlobal("activeWindow", {});
    obsidianMockState.leavesByType["folder-card-view"] = [main, ...floating];
    const activation = (plugin as any).activateView();
    await vi.waitFor(() => expect(obsidianMockState.targetPickers).toHaveLength(1));
    expect(obsidianMockState.targetPickers[0]!.getItems().map(item => item.leaf)).toEqual(floating);
    obsidianMockState.targetPickers[0]!.close(); await activation;
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
  });

  it("keeps mobile global source broadcast and left-sidebar targeting", async () => {
    const { plugin, app } = targetHarness();
    Object.defineProperty(plugin, "runtimePlatform", { value: { ...plugin.runtimePlatform, device: "phone" } });
    const first = view(), second = view();
    const a = leafFor(first, ownWindow, app.workspace.leftSplit), b = leafFor(second, otherWindow, app.workspace.leftSplit);
    obsidianMockState.leavesByType["folder-card-view"] = [a, b];
    app.vault.getAbstractFileByPath.mockReturnValue(new (TFolder as any)("notes"));
    await plugin.selectFolderByPath("notes", "programmatic");
    expect(first.handleScopeSelection).toHaveBeenCalledOnce();
    expect(second.handleScopeSelection).toHaveBeenCalledOnce();
    expect(app.workspace.setActiveLeaf).toHaveBeenCalledWith(a, { focus: false });
    expect(obsidianMockState.targetPickers).toHaveLength(0);
  });

  it("startup preserves saved empty and nonfolder sources and never loads deferred or hidden leaves", async () => {
    const { plugin, app } = targetHarness();
    const empty = view(), box = view(), hidden = view();
    empty.loadedScope = true; empty.currentStream = false;
    box.loadedScope = true; box.cardScope = createBoxScope("saved-box");
    Object.assign(hidden, { containerEl: { isShown: () => false } });
    const emptyLeaf = leafFor(empty, ownWindow);
    const saved = { version: 1, streams: [], currentStreamId: null };
    emptyLeaf.getViewState.mockReturnValue({ type: "folder-card-view", state: saved });
    const deferredLeaf = { ...leafFor({}, ownWindow), loadIfDeferred: vi.fn(async () => undefined) };
    obsidianMockState.leavesByType["folder-card-view"] = [emptyLeaf, leafFor(box, ownWindow), deferredLeaf, leafFor(hidden, ownWindow)];
    plugin.onload(); await waitForPluginLoad(plugin);
    expect(empty.waitForForeground).toHaveBeenCalledOnce();
    expect(box.waitForForeground).toHaveBeenCalledOnce();
    expect(hidden.waitForForeground).not.toHaveBeenCalled();
    expect(deferredLeaf.loadIfDeferred).not.toHaveBeenCalled();
    expect(empty.handleScopeSelection).not.toHaveBeenCalled();
    expect(box.handleScopeSelection).not.toHaveBeenCalled();
    expect(emptyLeaf.setViewState).not.toHaveBeenCalled();
    expect(emptyLeaf.getViewState().state).toBe(saved);
    expect(obsidianMockState.targetPickers).toHaveLength(0);
    expect(app.workspace.revealLeaf).not.toHaveBeenCalled();
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
    expect(searchMockState.managers.at(-1)?.restore).toHaveBeenCalledOnce();
  });

  it("opening a saved empty desktop workspace preserves its empty stream state", async () => {
    const { plugin, app } = targetHarness();
    const empty = view(); empty.loadedScope = true; empty.currentStream = false;
    obsidianMockState.leavesByType["folder-card-view"] = [leafFor(empty, ownWindow)];
    app.vault.getRoot.mockReturnValue(new (TFolder as any)(""));
    await (plugin as any).activateAndEnsureScope(true);
    expect(empty.handleScopeSelection).not.toHaveBeenCalled();
  });

  it("disables stream-only global commands for an intentionally empty desktop workspace", async () => {
    const { plugin, app } = targetHarness();
    const empty = view(); empty.loadedScope = true; empty.currentStream = false;
    const modules = { boxDraw: { available: true, canNext: true }, boxActions: { handleBoxCommand: vi.fn() } };
    Object.assign(empty, { modules });
    app.workspace.getActiveViewOfType.mockReturnValue(empty);
    plugin.onload(); await waitForPluginLoad(plugin);
    const command = (plugin as any).addCommand.mock.calls.map(([entry]: any[]) => entry).find((entry: any) => entry.id === "toggle-box-draw");
    expect(command.checkCallback(false)).toBe(false);
    expect(modules.boxActions.handleBoxCommand).not.toHaveBeenCalled();
    empty.currentStream = true;
    expect(command.checkCallback(false)).toBe(true);
    expect(modules.boxActions.handleBoxCommand).toHaveBeenCalledExactlyOnceWith({ command: "draw" });
  });

  it("creates a new leaf beside the same-window recent root editor without setting or activating it", async () => {
    const { plugin, app } = targetHarness();
    const origin = leafFor(view(), ownWindow, app.workspace.leftSplit);
    const editor = leafFor({ getViewType: () => "markdown" }, ownWindow, app.workspace.rootSplit);
    const created = { setViewState: vi.fn(), openFile: vi.fn() };
    app.workspace.getMostRecentLeaf.mockReturnValue(editor);
    app.workspace.createLeafBySplit.mockReturnValue(created);
    await expect(plugin.createCardStreamLeaf(origin as never)).resolves.toBe(created);
    expect(app.workspace.getMostRecentLeaf).toHaveBeenCalledWith(app.workspace.rootSplit);
    expect(app.workspace.createLeafBySplit).toHaveBeenCalledExactlyOnceWith(editor, "vertical");
    expect(created.setViewState).not.toHaveBeenCalled();
    expect(app.workspace.setActiveLeaf).not.toHaveBeenCalled();
    expect(app.workspace.openPopoutLeaf).not.toHaveBeenCalled();
    expect(app.workspace.getLeftLeaf).not.toHaveBeenCalled();
  });

  it("falls back to a same-window root leaf while skipping side docks and another window", async () => {
    const { plugin, app } = targetHarness();
    const origin = leafFor(view(), ownWindow, app.workspace.leftSplit);
    const foreign = leafFor({ getViewType: () => "markdown" }, otherWindow, app.workspace.rootSplit);
    const dock = leafFor({ getViewType: () => "markdown" }, ownWindow, app.workspace.rightSplit);
    const root = leafFor({ getViewType: () => "empty" }, ownWindow, app.workspace.rootSplit);
    app.workspace.getMostRecentLeaf.mockReturnValue(foreign);
    Object.assign(app.workspace, { iterateAllLeaves: (cb: (leaf: unknown) => void) => [origin, foreign, dock, root].forEach(cb) });
    await plugin.createCardStreamLeaf(origin as never);
    expect(app.workspace.createLeafBySplit).toHaveBeenCalledExactlyOnceWith(root, "vertical");
    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
  });

  it("uses getLeaf(true) when the origin window has no existing root leaf", async () => {
    const { plugin, app } = targetHarness();
    const origin = leafFor(view(), ownWindow, app.workspace.leftSplit);
    app.workspace.getMostRecentLeaf.mockReturnValue(leafFor({}, otherWindow, app.workspace.rootSplit));
    await plugin.createCardStreamLeaf(origin as never);
    expect(app.workspace.getLeaf).toHaveBeenCalledExactlyOnceWith(true);
    expect(app.workspace.createLeafBySplit).not.toHaveBeenCalled();
    expect(app.workspace.setActiveLeaf).not.toHaveBeenCalled();
  });

  it("grades a noncurrent stream box membership change for the entire desktop leaf", async () => {
    const { plugin } = targetHarness();
    const candidate = view();
    const box = { ...createCardBox("Box", []), id: "saved-box" };
    mutateStoreMemory(plugin, { boxes: [box] });
    candidate.getCardScopes = () => [createFolderScope("notes", true), createBoxScope(box.id)];
    obsidianMockState.leavesByType["folder-card-view"] = [leafFor(candidate, ownWindow)];
    await plugin.saveSettings({ boxes: [{ ...box, manualPaths: ["new.md"] }] });
    expect(candidate.applyUpdateIntent).toHaveBeenCalledExactlyOnceWith("reload", "settings-change");
  });

  it("keeps deleted desktop box sources missing when external settings remove their definition", async () => {
    const { plugin } = targetHarness();
    const candidate = view();
    const box = { ...createCardBox("Box", []), id: "saved-box" };
    mutateStoreMemory(plugin, { boxes: [box] });
    candidate.cardScope = createBoxScope(box.id);
    const exitBoxScope = vi.fn(); Object.assign(candidate, { modules: { boxActions: { exitBoxScope } } });
    obsidianMockState.leavesByType["folder-card-view"] = [leafFor(candidate, ownWindow)];
    (plugin as any).loadData.mockResolvedValue({ boxes: [] });
    await plugin.onExternalSettingsChange();
    expect(candidate.applyUpdateIntent).toHaveBeenCalledExactlyOnceWith("reload", "settings-change");
    expect(exitBoxScope).not.toHaveBeenCalled();
    expect(candidate.cardScope).toEqual(createBoxScope(box.id));
  });

  it("targets desktop stream commands only at an active pane with a current stream", () => {
    const { plugin, app } = targetHarness(); const candidate = view();
    const state = { streams: [{ id: "a" }, { id: "b" }], currentStreamId: "b" as string | null, recentlyClosedCount: 1 };
    const select = vi.fn(), reopenStream = vi.fn(), handleStreamCommand = vi.fn(), createRootStream = vi.fn();
    Object.assign(candidate, { streams: { getState: () => state, select }, reopenStream, handleStreamCommand, createRootStream });
    app.workspace.getActiveViewOfType.mockReturnValue(candidate);
    (plugin as any).registerStreamCommands();
    const commands = new Map((plugin as any).addCommand.mock.calls.map(([command]: any[]) => [command.id, command]));
    const close = commands.get("close-card-stream") as { checkCallback: (checking: boolean) => boolean };
    expect(close.checkCallback(true)).toBe(true); expect(handleStreamCommand).not.toHaveBeenCalled();
    expect(close.checkCallback(false)).toBe(true); expect(handleStreamCommand).toHaveBeenCalledExactlyOnceWith("b", "close");
    handleStreamCommand.mockClear(); state.currentStreamId = null;
    expect(close.checkCallback(false)).toBe(false); expect(handleStreamCommand).not.toHaveBeenCalled();
    expect((commands.get("next-card-stream") as any).checkCallback(false)).toBe(false); expect(select).not.toHaveBeenCalled();
    const create = commands.get("new-card-stream") as { icon: string; checkCallback: (checking: boolean) => boolean };
    expect(create.icon).toBe("columns-2-plus-right");
    expect(create.checkCallback(false)).toBe(true); expect(createRootStream).toHaveBeenCalledOnce();
    expect((commands.get("reopen-card-stream") as any).checkCallback(false)).toBe(true); expect(reopenStream).toHaveBeenCalledOnce();
    state.currentStreamId = "a";
    expect((commands.get("toggle-maximize-card-stream") as any).checkCallback(false)).toBe(true); expect(handleStreamCommand).toHaveBeenLastCalledWith("a", "maximize");
    app.workspace.getActiveViewOfType.mockReturnValue(null);
    expect(close.checkCallback(false)).toBe(false);
  });

  it("does not register multi-stream commands on mobile", () => {
    const { plugin } = targetHarness(); Object.assign(plugin, { runtimePlatform: { device: "phone" } });
    (plugin as any).registerStreamCommands();
    expect((plugin as any).addCommand).not.toHaveBeenCalled();
  });
});
