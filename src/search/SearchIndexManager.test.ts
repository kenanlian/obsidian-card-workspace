import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MiniSearch from "minisearch";
import { SearchIndexManager, type SearchIndexDocumentSource } from "./SearchIndexManager";
import { createMiniSearchOptions } from "./minisearch-options";
import type {
  IndexStoreClearResult,
  IndexStoreDocumentCatalog,
  IndexStoreNamespaceMetadata,
  IndexStoreRestoreResult,
  IndexStoreSerializedIndex,
  IndexStoreSerializedPayload,
  IndexStoreWriteResult,
} from "./IndexStore";
import { prepareSearchableDocument } from "./document-preparation";
import type { SearchableDocument, SearchVaultMutation } from "./types";

type SearchIndexManagerHealth = ReturnType<InstanceType<typeof SearchIndexManager>["getSnapshot"]>["health"];

function expectHealthSubset(
  actual: SearchIndexManagerHealth,
  expected: Partial<SearchIndexManagerHealth>,
): void {
  expect(actual).toMatchObject(expected);
}

interface FakeStore {
  restore: ReturnType<typeof vi.fn<() => Promise<IndexStoreRestoreResult>>>;
  write: ReturnType<typeof vi.fn<() => Promise<IndexStoreWriteResult>>>;
  clear: ReturnType<typeof vi.fn<() => Promise<IndexStoreClearResult>>>;
  isAvailable: ReturnType<typeof vi.fn<() => boolean>>;
}

function createMetadata(overrides: Partial<IndexStoreNamespaceMetadata> = {}): IndexStoreNamespaceMetadata {
  return {
    vaultNamespace: "vault-a",
    schemaVersion: "schema-v1",
    tokenizerVersion: "tokenizer-v1",
    pluginVersion: "plugin-v1",
    documentCount: 0,
    lastIndexedAt: 0,
    ...overrides,
  };
}

function createDocument(path: string, title = path): SearchableDocument {
  return {
    path,
    title,
    normalizedTitle: title.toLowerCase(),
    content: `content for ${title}`,
    excerpt: `excerpt for ${title}`,
    folderPath: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "",
    mtime: 10,
    ctime: 5,
  };
}

function createSearchableDocument(
  path: string,
  title: string,
  content: string,
  excerpt = content.slice(0, 260),
): SearchableDocument {
  return {
    path,
    title,
    normalizedTitle: title.toLowerCase(),
    content,
    excerpt,
    folderPath: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "",
    mtime: 10,
    ctime: 5,
  };
}

function createStoreMock(
  result: IndexStoreRestoreResult = {
    outcome: "rebuild-required",
    reason: "missing",
    cleared: false,
    detail: null,
  },
): FakeStore {
  return {
    restore: vi.fn(async () => result),
    write: vi.fn(async () => ({ outcome: "written" })),
    clear: vi.fn(async () => ({ outcome: "cleared" })),
    isAvailable: vi.fn(() => true),
  };
}

/** Mirrors `SEARCH_DOCUMENT_BATCH_SIZE` without importing the services layer into a search test. */
const FAKE_STREAM_BATCH_SIZE = 200;

function createDocumentSource(
  initial: SearchableDocument[] = [],
  batchSize: number = FAKE_STREAM_BATCH_SIZE,
): {
  source: SearchIndexDocumentSource;
  byPath: Map<string, SearchableDocument>;
  readAllDocuments: ReturnType<typeof vi.fn<() => Promise<SearchableDocument[]>>>;
  readDocument: ReturnType<typeof vi.fn<(path: string) => Promise<SearchableDocument | null>>>;
  readCatalogSnapshot: ReturnType<typeof vi.fn<() => IndexStoreDocumentCatalog>>;
  streamedBatchSizes: number[];
} {
  const byPath = new Map<string, SearchableDocument>();
  for (const document of initial) {
    byPath.set(document.path, document);
  }

  const readAllDocuments = vi.fn(async () => [...byPath.values()]);
  const readDocument = vi.fn(async (path: string) => byPath.get(path) ?? null);
  const readCatalogSnapshot = vi.fn(() => {
    const catalog: IndexStoreDocumentCatalog = {};
    for (const [path, document] of byPath) {
      catalog[path] = document.mtime;
    }
    return catalog;
  });

  // The real source derives `readAllDocuments` from the stream; the fake inverts
  // that so every existing `readAllDocuments` mock still drives the full build.
  const streamedBatchSizes: number[] = [];
  const streamDocuments = async function* (): AsyncGenerator<SearchableDocument[]> {
    const documents = await readAllDocuments();
    for (let start = 0; start < documents.length; start += batchSize) {
      const batch = documents.slice(start, start + batchSize);
      streamedBatchSizes.push(batch.length);
      yield batch;
    }
  };

  return {
    source: {
      streamDocuments,
      readAllDocuments,
      readDocument,
      readCatalogSnapshot,
    },
    byPath,
    readAllDocuments,
    readDocument,
    readCatalogSnapshot,
    streamedBatchSizes,
  };
}

function indexOf(manager: SearchIndexManager): MiniSearch<SearchableDocument> {
  return (manager as unknown as { index: MiniSearch<SearchableDocument> }).index;
}

function indexedPaths(manager: SearchIndexManager): string[] {
  const idToShortId = (indexOf(manager) as unknown as { _idToShortId: Map<string, number> })._idToShortId;
  return [...idToShortId.keys()].sort();
}

function persistedCatalog(store: FakeStore): IndexStoreDocumentCatalog | undefined {
  const writes = store.write.mock.calls as unknown as Array<[IndexStoreNamespaceMetadata, IndexStoreSerializedPayload]>;
  return writes.at(-1)?.[1].documentCatalog;
}

function isCatalogAvailable(manager: SearchIndexManager): boolean {
  return (manager as unknown as { catalogAvailable: boolean }).catalogAvailable;
}

interface VacuumStubIndex {
  dirtCount: number;
  vacuum: ReturnType<typeof vi.fn<() => Promise<void>>>;
  toJSON: ReturnType<typeof vi.fn<() => IndexStoreSerializedIndex>>;
  calls: string[];
}

/** Stands in for the live MiniSearch so `dirtCount` and call ordering are controllable. */
function createVacuumStubIndex(dirtCount: number, vacuumError?: Error): VacuumStubIndex {
  const calls: string[] = [];
  const stub: VacuumStubIndex = {
    dirtCount,
    vacuum: vi.fn(async () => {
      calls.push("vacuum:start");
      await Promise.resolve();
      if (vacuumError) throw vacuumError;
      calls.push("vacuum:end");
    }),
    toJSON: vi.fn(() => {
      calls.push("toJSON");
      return {} as IndexStoreSerializedIndex;
    }),
    calls,
  };
  return stub;
}

function replaceIndex(manager: SearchIndexManager, stub: VacuumStubIndex): void {
  (manager as unknown as { index: unknown }).index = stub;
}

async function createSerializedIndex(documents: SearchableDocument[]): Promise<IndexStoreSerializedIndex> {
  const index = new MiniSearch<SearchableDocument>(createMiniSearchOptions());

  if (documents.length > 0) {
    await index.addAllAsync(documents);
  }

  return index.toJSON();
}

function createMutation(overrides: Partial<SearchVaultMutation> = {}): SearchVaultMutation {
  return {
    type: "modify",
    path: "notes/a.md",
    oldPath: null,
    isMarkdown: true,
    isFolder: false,
    ...overrides,
  };
}

function createLargeCorpusDocuments(count: number): SearchableDocument[] {
  return Array.from({ length: count }, (_, index) => {
    const segment = String(Math.floor(index / 20)).padStart(3, "0");
    const ordinal = String(index).padStart(4, "0");
    const title = index === 420 ? `Launch Dossier ${ordinal}` : `Vault Note ${ordinal}`;
    const uniqueToken = index === 420 ? "vaultneedle420" : `cluster-token-${index % 23}`;
    const content = [
      `Segment ${segment} planning notes for batch ${ordinal}.`,
      `topic-${index % 11} archive-${index % 7} ${uniqueToken}.`,
      index % 2 === 0 ? "status ready for first indexing." : "status staged for first indexing.",
    ].join(" ");

    return createSearchableDocument(
      `vault/segment-${segment}/note-${ordinal}.md`,
      title,
      content,
      `Preview ${ordinal} ${uniqueToken}`,
    );
  });
}

beforeEach(() => {
  vi.useRealTimers();
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SearchIndexManager", () => {
  it("restores asynchronously and transitions snapshot from building to ready", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 1,
        lastIndexedAt: 111,
      },
    });
    const { source } = createDocumentSource();
    const manager = new SearchIndexManager({
      store,
      documentSource: source,
    });
    const seen: string[] = [];
    manager.subscribe((snapshot) => seen.push(snapshot.status));

    const result = await manager.restore(createMetadata());

    expect(result).toEqual({
      status: "ready",
      outcome: "restored",
      detail: "Search index restored from persistent storage.",
    });
    expect(source.readAllDocuments).not.toHaveBeenCalled();
    expect(seen).toEqual(["building", "building", "ready"]);
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "restored",
      readiness: "ready",
      healthy: true,
      rebuilding: false,
      rebuildRequired: false,
      persistence: "healthy",
      documentCount: 1,
      lastIndexedAt: 111,
      rebuildReason: null,
      lastError: null,
      lastSuccessfulRestore: {
        outcome: "restored",
        at: 111,
        documentCount: 1,
        detail: "Search index restored from persistent storage.",
      },
    });
    expect(await manager.search("road", ["notes/a.md"])).toMatchObject({ orderedPaths: ["notes/a.md"] });
  });

  it("does not install a deserialized index or emit ready after disposal", async () => {
    const document = createDocument("notes/a.md", "Roadmap");
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1 }),
      payload: { serializedIndex: { deferred: true }, documentCount: 1, lastIndexedAt: 1 },
    });
    const manager = new SearchIndexManager({ store, documentSource: createDocumentSource().source });
    const initialIndex = (manager as unknown as { index: MiniSearch<SearchableDocument> }).index;
    const loadedIndex = new MiniSearch<SearchableDocument>(createMiniSearchOptions());
    loadedIndex.add(document);
    let resolveLoad!: (index: MiniSearch<SearchableDocument>) => void;
    const loadSpy = vi.spyOn(MiniSearch, "loadJSAsync").mockImplementationOnce(
      () => new Promise((resolve) => { resolveLoad = resolve; }) as never,
    );
    const snapshots: string[] = [];
    manager.subscribe((snapshot) => snapshots.push(snapshot.status));
    const restoring = manager.restore(createMetadata());
    await vi.waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));
    manager.dispose();
    const countAtDispose = snapshots.length;
    resolveLoad(loadedIndex);
    await restoring;
    expect((manager as unknown as { index: MiniSearch<SearchableDocument> }).index).toBe(initialIndex);
    expect(store.clear).not.toHaveBeenCalled();
    expect(snapshots).toHaveLength(countAtDispose);
    loadSpy.mockRestore();
  });

  it("does not start corrupt-index clearing when deserialization fails after disposal", async () => {
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1 }),
      payload: { serializedIndex: { deferredFailure: true }, documentCount: 1, lastIndexedAt: 1 },
    });
    const manager = new SearchIndexManager({ store, documentSource: createDocumentSource().source });
    let rejectLoad!: (error: Error) => void;
    const loadSpy = vi.spyOn(MiniSearch, "loadJSAsync").mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectLoad = reject; }) as never,
    );
    const restoring = manager.restore(createMetadata());
    await vi.waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));
    manager.dispose();
    rejectLoad(new Error("late corrupt payload"));
    await restoring;
    expect(store.clear).not.toHaveBeenCalled();
    expect(manager.getSnapshot().disposed).toBe(true);
    loadSpy.mockRestore();
  });

  it("does not persist or install replacement content when rebuild is cancelled by dispose", async () => {
    const original = createSearchableDocument("notes/original.md", "Original", "oldterm");
    const replacements = [
      createSearchableDocument("notes/replacement.md", "Replacement", "newterm"),
      createSearchableDocument("notes/extra.md", "Extra", "extraterm"),
    ];
    const store = createStoreMock();
    const sourceState = createDocumentSource([original]);
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");
    expect(store.write).toHaveBeenCalledTimes(1);
    const indexAfterFirstBuild = (manager as unknown as { index: MiniSearch<SearchableDocument> }).index;
    const snapshotAfterFirstBuild = manager.getSnapshot();
    expect(snapshotAfterFirstBuild.status).toBe("ready");
    expect(snapshotAfterFirstBuild.health.documentCount).toBe(1);

    sourceState.byPath.clear();
    for (const document of replacements) {
      sourceState.byPath.set(document.path, document);
    }
    let resolveScan!: (documents: SearchableDocument[]) => void;
    sourceState.readAllDocuments.mockImplementationOnce(
      () => new Promise((resolve) => { resolveScan = resolve; }),
    );

    const rebuild = manager.rebuildFromSource("replacement rebuild");
    await vi.waitFor(() => expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(2));
    manager.dispose();
    resolveScan(replacements);
    await rebuild;

    expect(store.write).toHaveBeenCalledTimes(1);
    expect((manager as unknown as { index: MiniSearch<SearchableDocument> }).index).toBe(indexAfterFirstBuild);
    const snapshot = manager.getSnapshot();
    expect(snapshot.disposed).toBe(true);
    expect(snapshot.status).not.toBe("ready");
    expect(snapshot.health.documentCount).toBe(snapshotAfterFirstBuild.health.documentCount);
    expect(snapshot.health.lastIndexedAt).toBe(snapshotAfterFirstBuild.health.lastIndexedAt);
  });

  it("defers document-state reconciliation until explicit sync after healthy restore", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 1,
        lastIndexedAt: 111,
      },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({
      store,
      documentSource: source,
    });

    const restoreResult = await manager.restore(createMetadata());

    expect(restoreResult).toEqual({
      status: "ready",
      outcome: "restored",
      detail: "Search index restored from persistent storage.",
    });
    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(await manager.search("road", ["notes/a.md"])).toMatchObject({ orderedPaths: ["notes/a.md"] });

    await manager.syncDocumentStateFromSource();

    expect(readAllDocuments).toHaveBeenCalledTimes(1);
    expect(await manager.search("road", ["notes/a.md"])).toMatchObject({ orderedPaths: ["notes/a.md"] });
  });

  it("reconciles restored source create, modify, delete, and rename into the index and persisted restore", async () => {
    const oldDocuments = [
      createSearchableDocument("notes/modified.md", "Modified", "oldterm"),
      createSearchableDocument("notes/deleted.md", "Deleted", "deleteterm"),
      createSearchableDocument("notes/old-name.md", "Renamed", "renameterm"),
    ];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 3, lastIndexedAt: 111 }),
      payload: { serializedIndex: await createSerializedIndex(oldDocuments), documentCount: 3, lastIndexedAt: 111 },
    });
    const sourceState = createDocumentSource([
      createSearchableDocument("notes/modified.md", "Modified", "newterm"),
      createSearchableDocument("notes/created.md", "Created", "createterm"),
      createSearchableDocument("notes/new-name.md", "Renamed", "renameterm"),
    ]);
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });
    await manager.restore(createMetadata());
    await manager.syncDocumentStateFromSource();
    const candidates = ["notes/modified.md", "notes/deleted.md", "notes/created.md", "notes/old-name.md", "notes/new-name.md"];
    expect(await manager.search("newterm", candidates)).toMatchObject({ orderedPaths: ["notes/modified.md"] });
    expect(await manager.search("deleteterm", candidates)).toMatchObject({ orderedPaths: [] });
    expect(await manager.search("createterm", candidates)).toMatchObject({ orderedPaths: ["notes/created.md"] });
    expect(await manager.search("renameterm", candidates)).toMatchObject({ orderedPaths: ["notes/new-name.md"] });

    const writes = store.write.mock.calls as unknown as Array<[IndexStoreNamespaceMetadata, IndexStoreSerializedPayload]>;
    const persisted = writes.at(-1)?.[1];
    expect(persisted).toBeDefined();
    const restored = new SearchIndexManager({
      store: createStoreMock({ outcome: "restored", metadata: createMetadata({ documentCount: 3 }), payload: persisted! }),
      documentSource: createDocumentSource().source,
    });
    await restored.restore(createMetadata());
    expect(await restored.search("newterm", candidates)).toMatchObject({ orderedPaths: ["notes/modified.md"] });
    expect(await restored.search("renameterm", candidates)).toMatchObject({ orderedPaths: ["notes/new-name.md"] });
  });

  it("journals scan mutations, drains deferred-write and final-cutover mutations once, and persists them", async () => {
    const original = createSearchableDocument("notes/original.md", "Original", "oldterm");
    const replacement = createSearchableDocument("notes/replacement.md", "Replacement", "replacementterm");
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1 }),
      payload: { serializedIndex: await createSerializedIndex([original]), documentCount: 1, lastIndexedAt: 1 },
    });
    let releaseWrite!: () => void;
    store.write.mockImplementationOnce(() => new Promise((resolve) => {
      releaseWrite = () => resolve({ outcome: "written" });
    }));
    const sourceState = createDocumentSource([replacement]);
    let releaseScan!: () => void;
    sourceState.readAllDocuments.mockImplementationOnce(() => new Promise((resolve) => {
      releaseScan = () => resolve([replacement]);
    }));
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });
    await manager.restore(createMetadata());
    const reconciliation = manager.syncDocumentStateFromSource();
    await vi.waitFor(() => expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(1));

    const duringScan = createSearchableDocument("notes/during-scan.md", "Scan", "scanterm");
    sourceState.byPath.set(duringScan.path, duringScan);
    await manager.applyMutation(createMutation({ type: "create", path: duringScan.path }));
    releaseScan();
    await vi.waitFor(() => expect(store.write).toHaveBeenCalledTimes(1));

    const duringWrite = createSearchableDocument("notes/during-write.md", "Write", "writeterm");
    sourceState.byPath.set(duringWrite.path, duringWrite);
    const writeMutation = manager.applyMutation(createMutation({ type: "create", path: duringWrite.path }));
    releaseWrite();
    const atCutover = createSearchableDocument("notes/at-cutover.md", "Cutover", "cutoverterm");
    sourceState.byPath.set(atCutover.path, atCutover);
    const cutoverMutation = manager.applyMutation(createMutation({ type: "create", path: atCutover.path }));
    await Promise.all([reconciliation, writeMutation, cutoverMutation]);

    expect(store.write).toHaveBeenCalledTimes(2);
    const writes = store.write.mock.calls as unknown as Array<[IndexStoreNamespaceMetadata, IndexStoreSerializedPayload]>;
    const persisted = writes.at(-1)![1];
    expect(persisted.documentCount).toBe(4);
    const restored = new SearchIndexManager({
      store: createStoreMock({ outcome: "restored", metadata: createMetadata({ documentCount: 4 }), payload: persisted }),
      documentSource: createDocumentSource().source,
    });
    await restored.restore(createMetadata());
    const paths = [replacement.path, duringScan.path, duringWrite.path, atCutover.path];
    for (const [term, path] of [["replacementterm", replacement.path], ["scanterm", duringScan.path], ["writeterm", duringWrite.path], ["cutoverterm", atCutover.path]]) {
      expect(await restored.search(term, paths)).toMatchObject({ orderedPaths: [path] });
    }
  });

  it("does not replay a safe folder rename that is already queued behind cutover", async () => {
    const oldDocument = createSearchableDocument("notes/old/a.md", "Old", "folderterm");
    const blocker = createSearchableDocument("notes/blocker.md", "Blocker", "blockerterm");
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2 }),
      payload: { serializedIndex: await createSerializedIndex([oldDocument, blocker]), documentCount: 2, lastIndexedAt: 1 },
    });
    const sourceState = createDocumentSource([oldDocument, blocker]);
    let releaseScan!: () => void;
    sourceState.readAllDocuments.mockImplementationOnce(() => new Promise((resolve) => {
      releaseScan = () => resolve([oldDocument, blocker]);
    }));
    let releaseBlocker!: () => void;
    let shouldBlock = true;
    sourceState.readDocument.mockImplementation(async (path) => {
      if (path === blocker.path && shouldBlock) {
        shouldBlock = false;
        await new Promise<void>((resolve) => { releaseBlocker = resolve; });
      }
      return sourceState.byPath.get(path) ?? null;
    });
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });
    await manager.restore(createMetadata());
    const reconciliation = manager.syncDocumentStateFromSource();
    await vi.waitFor(() => expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(1));

    const blockingMutation = manager.applyMutation(createMutation({ path: blocker.path }));
    await vi.waitFor(() => expect(sourceState.readDocument).toHaveBeenCalledWith(blocker.path));
    releaseScan();
    const gate = (manager as unknown as { mutationGate: { waiters: unknown[] } }).mutationGate;
    await vi.waitFor(() => expect(gate.waiters).toHaveLength(1));
    const renamedDocument = { ...oldDocument, path: "notes/new/a.md", folderPath: "notes/new" };
    sourceState.byPath.delete(oldDocument.path);
    sourceState.byPath.set(renamedDocument.path, renamedDocument);
    const renameMutation = manager.applyMutation(createMutation({
      type: "rename", oldPath: "notes/old", path: "notes/new", isFolder: true, isMarkdown: false,
    }));
    await vi.waitFor(() => expect(gate.waiters).toHaveLength(2));
    releaseBlocker();
    await Promise.all([reconciliation, blockingMutation, renameMutation]);

    expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(1);
    expect(manager.getSnapshot()).toMatchObject({ status: "ready", health: { rebuildRequired: false } });
    expect(await manager.search("folderterm", [oldDocument.path, renamedDocument.path])).toMatchObject({
      orderedPaths: [renamedDocument.path],
    });
  });

  it("keeps the restored live index on deferred replacement failure and re-persists queued mutations", async () => {
    const original = createSearchableDocument("notes/original.md", "Original", "oldterm");
    const replacement = createSearchableDocument("notes/replacement.md", "Replacement", "newterm");
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1 }),
      payload: { serializedIndex: await createSerializedIndex([original]), documentCount: 1, lastIndexedAt: 1 },
    });
    let failWrite!: () => void;
    store.write.mockImplementationOnce(() => new Promise((resolve) => {
      failWrite = () => resolve({ outcome: "failed", reason: "write-failed", detail: "replacement failed" });
    }));
    const sourceState = createDocumentSource([replacement]);
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });
    await manager.restore(createMetadata());
    const reconciliation = manager.syncDocumentStateFromSource();
    await vi.waitFor(() => expect(store.write).toHaveBeenCalledTimes(1));
    const queued = createSearchableDocument("notes/queued.md", "Queued", "queuedterm");
    sourceState.byPath.set(queued.path, queued);
    const mutation = manager.applyMutation(createMutation({ type: "create", path: queued.path }));
    failWrite();
    await Promise.all([reconciliation, mutation]);

    expect(manager.getSnapshot()).toMatchObject({ status: "error", health: { persistence: "write-failed" } });
    expect(store.write).toHaveBeenCalledTimes(2);
    const writes = store.write.mock.calls as unknown as Array<[IndexStoreNamespaceMetadata, IndexStoreSerializedPayload]>;
    const persisted = writes.at(-1)![1];
    const restored = new SearchIndexManager({
      store: createStoreMock({ outcome: "restored", metadata: createMetadata({ documentCount: 2 }), payload: persisted }),
      documentSource: createDocumentSource().source,
    });
    await restored.restore(createMetadata());
    const paths = [original.path, replacement.path, queued.path];
    expect(await restored.search("oldterm", paths)).toMatchObject({ orderedPaths: [original.path] });
    expect(await restored.search("newterm", paths)).toMatchObject({ orderedPaths: [] });
    expect(await restored.search("queuedterm", paths)).toMatchObject({ orderedPaths: [queued.path] });
  });

  it("queues rebuild behind reconciliation without overlapping source scans", async () => {
    const document = createSearchableDocument("notes/a.md", "A", "term");
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1 }),
      payload: { serializedIndex: await createSerializedIndex([document]), documentCount: 1, lastIndexedAt: 1 },
    });
    const sourceState = createDocumentSource([document]);
    let active = 0;
    let peak = 0;
    let releaseFirst!: () => void;
    sourceState.readAllDocuments.mockImplementationOnce(() => new Promise((resolve) => {
      active += 1;
      peak = Math.max(peak, active);
      releaseFirst = () => { active -= 1; resolve([document]); };
    })).mockImplementationOnce(async () => {
      active += 1;
      peak = Math.max(peak, active);
      active -= 1;
      return [document];
    });
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });
    await manager.restore(createMetadata());
    const reconciliation = manager.syncDocumentStateFromSource();
    const rebuild = manager.rebuildFromSource("queued rebuild");
    await vi.waitFor(() => expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(1));
    expect(peak).toBe(1);
    releaseFirst();
    await Promise.all([reconciliation, rebuild]);
    expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
  });

  it("discards restored documents on pre-sync delete without forcing source reconciliation", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 1,
        lastIndexedAt: 111,
      },
    });
    const { source, byPath, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({
      store,
      documentSource: source,
    });

    await manager.restore(createMetadata());

    byPath.delete("notes/a.md");
    await manager.applyMutation(createMutation({ type: "delete", path: "notes/a.md" }));

    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(await manager.search("roadmap", ["notes/a.md"])).toMatchObject({ orderedPaths: [] });
    expectHealthSubset(manager.getSnapshot().health, {
      documentCount: 0,
    });
    await manager.flushPendingPersist();
    expect(store.write).toHaveBeenLastCalledWith(
      expect.objectContaining({ documentCount: 0 }),
      expect.objectContaining({ documentCount: 0 }),
    );
  });

  it("discards old restored path on pre-sync file rename without forcing source reconciliation", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 1,
        lastIndexedAt: 111,
      },
    });
    const { source, byPath, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({
      store,
      documentSource: source,
    });

    await manager.restore(createMetadata());

    byPath.delete("notes/a.md");
    byPath.set("notes/renamed.md", createDocument("notes/renamed.md", "Roadmap"));
    await manager.applyMutation(
      createMutation({
        type: "rename",
        oldPath: "notes/a.md",
        path: "notes/renamed.md",
        isFolder: false,
      }),
    );

    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(await manager.search("roadmap", ["notes/a.md", "notes/renamed.md"])).toMatchObject({ orderedPaths: ["notes/renamed.md"] });
    expectHealthSubset(manager.getSnapshot().health, {
      documentCount: 1,
    });
    await manager.flushPendingPersist();
    expect(store.write).toHaveBeenLastCalledWith(
      expect.objectContaining({ documentCount: 1 }),
      expect.objectContaining({ documentCount: 1 }),
    );
  });

  it("coalesces consecutive incremental mutations into a single index write", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap"), createDocument("notes/b.md", "Backlog")];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 2,
        lastIndexedAt: 111,
      },
    });
    const { source, byPath } = createDocumentSource(docs);
    const manager = new SearchIndexManager({
      store,
      documentSource: source,
    });

    await manager.restore(createMetadata());
    store.write.mockClear();

    byPath.delete("notes/a.md");
    await manager.applyMutation(createMutation({ type: "delete", path: "notes/a.md" }));
    byPath.set("notes/c.md", createDocument("notes/c.md", "Checklist"));
    await manager.applyMutation(createMutation({ type: "create", path: "notes/c.md" }));
    await manager.applyMutation(createMutation({ type: "modify", path: "notes/b.md" }));

    expect(store.write).not.toHaveBeenCalled();
    // The in-memory index stays authoritative while the write is pending.
    expectHealthSubset(manager.getSnapshot().health, { documentCount: 2 });

    await manager.flushPendingPersist();

    expect(store.write).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenLastCalledWith(
      expect.objectContaining({ documentCount: 2 }),
      expect.objectContaining({ documentCount: 2 }),
    );
  });

  it("rewrites restored folder paths before sync without forcing source reconciliation", async () => {
    const docs = [
      createDocument("notes/projects/a.md", "Roadmap"),
      createDocument("notes/projects/sub/b.md", "Checklist"),
    ];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 2,
        lastIndexedAt: 111,
      },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({
      store,
      documentSource: source,
    });

    await manager.restore(createMetadata());

    const result = await manager.applyMutation(
      createMutation({
        type: "rename",
        isFolder: true,
        isMarkdown: false,
        oldPath: "notes/projects",
        path: "notes/initiatives",
        renameClassification: "folder-safe-prefix-rewrite",
      }),
    );

    expect(result).toEqual({ action: "applied", rebuildRequired: false });
    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(await manager.search("roadmap", ["notes/projects/a.md", "notes/initiatives/a.md"])).toMatchObject({ orderedPaths: [
      "notes/initiatives/a.md",
    ] });
    expect(await manager.search("checklist", [
      "notes/projects/sub/b.md",
      "notes/initiatives/sub/b.md",
    ])).toMatchObject({ orderedPaths: ["notes/initiatives/sub/b.md"] });
    expectHealthSubset(manager.getSnapshot().health, {
      documentCount: 2,
    });
  });

  it("marks rebuild-required when restored folder rewrite cannot be safely applied", async () => {
    const docs = [
      createDocument("notes/projects/a.md", "Roadmap"),
      createDocument("notes/initiatives/a.md", "Existing"),
    ];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 2,
        lastIndexedAt: 111,
      },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({
      store,
      documentSource: source,
    });

    await manager.restore(createMetadata());

    const result = await manager.applyMutation(
      createMutation({
        type: "rename",
        isFolder: true,
        isMarkdown: false,
        oldPath: "notes/projects",
        path: "notes/initiatives",
        renameClassification: "folder-safe-prefix-rewrite",
      }),
    );

    expect(result).toEqual({ action: "rebuild-required", rebuildRequired: true });
    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(manager.getSnapshot().status).toBe("building");
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuild-required",
      readiness: "rebuild-required",
      healthy: false,
      rebuilding: true,
      rebuildRequired: true,
      rebuildReason: "folder-rebuild-required",
      detail: "Folder rename could not be safely rewritten from restored index metadata; full rebuild required.",
    });
  });

  it("marks rebuild-required on restore failures with explicit rebuild health", async () => {
    const store = createStoreMock({
      outcome: "rebuild-required",
      reason: "version-drift",
      cleared: true,
      detail: "Persisted index metadata version drift detected.",
    });
    const { source } = createDocumentSource();
    const manager = new SearchIndexManager({ store, documentSource: source });

    const result = await manager.restore(createMetadata());

    expect(result).toEqual({
      status: "building",
      outcome: "rebuild-required",
      detail: "Persisted index metadata version drift detected.",
    });
    const snapshot = manager.getSnapshot();
    expect(snapshot.status).toBe("building");
    expectHealthSubset(snapshot.health, {
      outcome: "rebuild-required",
      readiness: "rebuild-required",
      healthy: false,
      rebuilding: true,
      rebuildRequired: true,
      persistence: "healthy",
      documentCount: null,
      lastIndexedAt: null,
      rebuildReason: "version-drift",
      lastError: null,
    });
  });

  it("clears storage and requests rebuild when persisted payload cannot load", async () => {
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 12 }),
      payload: {
        serializedIndex: { notASerializedIndex: true },
        documentCount: 1,
        lastIndexedAt: 12,
      },
    });
    const { source } = createDocumentSource();
    const manager = new SearchIndexManager({ store, documentSource: source });

    const result = await manager.restore(createMetadata());

    expect(store.clear).toHaveBeenCalledTimes(1);
    expect(result.outcome).toBe("rebuild-required");
    expect(manager.getSnapshot().status).toBe("building");
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuild-required",
      readiness: "rebuild-required",
      rebuildRequired: true,
      persistence: "read-failed",
      rebuildReason: "load-failed",
    });
  });

  it("marks storage-unavailable restore state explicitly when persistent storage is unavailable", async () => {
    const store = createStoreMock({
      outcome: "rebuild-required",
      reason: "unavailable",
      cleared: false,
      detail: "IndexedDB unavailable.",
    });
    const { source } = createDocumentSource();
    const manager = new SearchIndexManager({ store, documentSource: source });

    const result = await manager.restore(createMetadata());

    expect(result).toEqual({
      status: "building",
      outcome: "rebuild-required",
      detail: "IndexedDB unavailable.",
    });
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuild-required",
      readiness: "rebuild-required",
      rebuildRequired: true,
      persistence: "storage-unavailable",
      rebuildReason: "storage-unavailable",
      detail: "IndexedDB unavailable.",
    });
  });

  it("marks read-failed restore state explicitly when storage reads fail", async () => {
    const store = createStoreMock({
      outcome: "rebuild-required",
      reason: "read-failed",
      cleared: false,
      detail: "boom",
    });
    const { source } = createDocumentSource();
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());

    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuild-required",
      readiness: "rebuild-required",
      rebuildRequired: true,
      persistence: "read-failed",
      rebuildReason: "read-failed",
      detail: "boom",
    });
  });

  it("publishes health snapshot fields after clear/reset and blocks queries until rebuild", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    const result = await manager.clearAndReset("Manual clear/reset command requested.");

    expect(result).toEqual({ outcome: "cleared" });
    expect(store.clear).toHaveBeenCalledTimes(1);
    expect(manager.getSnapshot().status).toBe("building");
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuild-required",
      readiness: "rebuild-required",
      healthy: false,
      rebuilding: true,
      rebuildRequired: true,
      persistence: "healthy",
      documentCount: null,
      lastIndexedAt: null,
      rebuildReason: "missing",
      lastError: null,
      detail: "Manual clear/reset command requested.",
    });
    expect(manager.getSnapshot().health.lastSuccessfulBuild).toEqual(
      expect.objectContaining({
        outcome: "rebuilt",
        documentCount: 1,
      }),
    );
    expect(await manager.search("road", ["notes/a.md"])).toMatchObject({ orderedPaths: [] });
  });

  it("publishes health error state when clear/reset cannot clear storage", async () => {
    const store = createStoreMock();
    store.clear.mockResolvedValueOnce({
      outcome: "failed",
      reason: "unavailable",
      detail: "IndexedDB unavailable.",
    });
    const { source } = createDocumentSource([createDocument("notes/a.md", "Roadmap")]);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");
    const result = await manager.clearAndReset("Manual clear/reset command requested.");

    expect(result).toEqual({
      outcome: "failed",
      reason: "unavailable",
      detail: "IndexedDB unavailable.",
    });
    expect(manager.getSnapshot().status).toBe("error");
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "failed",
      readiness: "error",
      healthy: false,
      rebuilding: false,
      rebuildRequired: false,
      persistence: "storage-unavailable",
      rebuildReason: "storage-unavailable",
      lastError: "IndexedDB unavailable.",
      detail: "IndexedDB unavailable.",
    });
  });

  it("builds from canonical documents and persists rebuilt index", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap"), createDocument("notes/b.md", "Checklist")];
    const store = createStoreMock();
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial background build");

    expect(readAllDocuments).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(await manager.search("road", ["notes/a.md", "notes/b.md"])).toMatchObject({ orderedPaths: ["notes/a.md"] });
    expect(manager.getSnapshot().status).toBe("ready");
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuilt",
      readiness: "ready",
      healthy: true,
      rebuilding: false,
      rebuildRequired: false,
      persistence: "healthy",
      documentCount: 2,
      rebuildReason: null,
    });
  });

  it("retrieves contiguous Han text from titles and Markdown content without false AND matches", async () => {
    const docs = [
      createSearchableDocument("notes/title.md", "中华人民共和国", "title fixture"),
      createSearchableDocument("notes/content.md", "Reference", "这里记录中华人民共和国的资料"),
      createSearchableDocument("notes/separated.md", "Distractor", "人民各自出现，随后共和"),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial Han build");

    const candidates = docs.map(({ path }) => path);
    expect(await manager.search("华人民", candidates)).toMatchObject({
      orderedPaths: ["notes/title.md", "notes/content.md"],
    });
    expect(await manager.search("人民共和", candidates)).toMatchObject({
      orderedPaths: ["notes/title.md", "notes/content.md"],
    });
    expect(await manager.search("华", candidates)).toMatchObject({
      orderedPaths: ["notes/title.md", "notes/content.md"],
    });
  });

  it("returns query-local field matches even before restored documents are read", async () => {
    const docs = [
      createSearchableDocument("title.md", "needle", "other body"),
      createSearchableDocument("body.md", "Other", "needle"),
      createSearchableDocument("both.md", "needle", "needle"),
    ];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored", metadata: createMetadata({ documentCount: 3 }),
      payload: { serializedIndex: serialized, documentCount: 3, lastIndexedAt: 111 },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());
    const result = await manager.search("need", docs.map((doc) => doc.path));
    expect(result.matchFieldsByPath?.["title.md"]).toEqual(["title"]);
    expect(result.matchFieldsByPath?.["body.md"]).toEqual(["content"]);
    expect([...(result.matchFieldsByPath?.["both.md"] ?? [])].sort()).toEqual(["content", "title"]);
    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(store.write).not.toHaveBeenCalled();
    await manager.syncDocumentStateFromSource();
    const reconciled = await manager.search("need", docs.map((doc) => doc.path));
    expect(reconciled.orderedPaths).toEqual(result.orderedPaths);
    expect(reconciled.matchFieldsByPath).toEqual(result.matchFieldsByPath);
  });

  it("restores Han postings and keeps them current across incremental mutations and candidate bounds", async () => {
    const original = createSearchableDocument("notes/original.md", "中国资料", "中华人民共和国");
    const serialized = await createSerializedIndex([original]);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: { serializedIndex: serialized, documentCount: 1, lastIndexedAt: 111 },
    });
    const { source, byPath } = createDocumentSource([original]);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.syncDocumentStateFromSource();
    expect(await manager.search("人民共和", [original.path])).toMatchObject({ orderedPaths: [original.path] });
    expect(await manager.search("人民共和", [])).toMatchObject({ orderedPaths: [] });

    const modified = createSearchableDocument(original.path, "更新", "中文搜索已替换旧内容");
    byPath.set(original.path, modified);
    await manager.applyMutation(createMutation({ type: "modify", path: original.path }));
    expect(await manager.search("人民共和", [original.path])).toMatchObject({ orderedPaths: [] });
    expect(await manager.search("中文搜索", [original.path])).toMatchObject({ orderedPaths: [original.path] });

    const created = createSearchableDocument("notes/created.md", "新增中华人民共和国", "created");
    byPath.set(created.path, created);
    await manager.applyMutation(createMutation({ type: "create", path: created.path }));
    expect(await manager.search("人民共和", [original.path, created.path])).toMatchObject({ orderedPaths: [created.path] });

    byPath.delete(created.path);
    byPath.set("notes/renamed.md", { ...created, path: "notes/renamed.md" });
    await manager.applyMutation(createMutation({
      type: "rename",
      oldPath: created.path,
      path: "notes/renamed.md",
    }));
    expect(await manager.search("人民共和", [created.path, "notes/renamed.md"])).toMatchObject({
      orderedPaths: ["notes/renamed.md"],
    });

    byPath.delete("notes/renamed.md");
    await manager.applyMutation(createMutation({ type: "delete", path: "notes/renamed.md" }));
    expect(await manager.search("人民共和", ["notes/renamed.md"])).toMatchObject({ orderedPaths: [] });
  });

  it("combines Han and non-Han query terms while retaining English prefix and case behavior", async () => {
    const docs = [
      createSearchableDocument("notes/mixed.md", "中文 Roadmap", "release plan"),
      createSearchableDocument("notes/han-only.md", "中文", "unrelated"),
      createSearchableDocument("notes/english-only.md", "ROADMAP", "unrelated"),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Mixed query build");

    expect(await manager.search("中文 road", docs.map(({ path }) => path))).toMatchObject({
      orderedPaths: ["notes/mixed.md"],
    });
  });

  it("first-indexes a deterministic large corpus with usable search state", async () => {
    const docs = createLargeCorpusDocuments(640);
    const store = createStoreMock();
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });
    const targetPath = "vault/segment-021/note-0420.md";

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial large-vault build");

    expect(readAllDocuments).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(await manager.search("launch dossier vaultneedle420", docs.map((document) => document.path))).toMatchObject({
      orderedPaths: [targetPath],
      matchCountsByPath: {
        [targetPath]: 3,
      },
    });
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuilt",
      readiness: "ready",
      healthy: true,
      rebuilding: false,
      rebuildRequired: false,
      persistence: "healthy",
      documentCount: 640,
      rebuildReason: null,
    });
    expect(manager.getSnapshot().health.lastSuccessfulBuild).toEqual(expect.objectContaining({
      outcome: "rebuilt",
      documentCount: 640,
      detail: "Initial large-vault build",
    }));
  });

  it("builds an index through batched streaming that is indistinguishable from a single-shot build", async () => {
    const docs = [
      ...createLargeCorpusDocuments(640),
      createSearchableDocument("vault/han/note-a.md", "中华人民共和国 Dossier", "中文搜索 release plan alpha"),
      createSearchableDocument("vault/han/note-b.md", "中文 Roadmap", "这里记录中华人民共和国的资料 beta"),
      createSearchableDocument("vault/han/note-c.md", "Distractor", "人民各自出现，随后共和 gamma"),
    ];
    const candidates = docs.map(({ path }) => path);

    const streamed = createDocumentSource(docs);
    const streamedManager = new SearchIndexManager({
      store: createStoreMock(),
      documentSource: streamed.source,
    });
    await streamedManager.restore(createMetadata());
    await streamedManager.rebuildFromSource("Streamed build");

    // A batch size past the corpus makes the same manager path do exactly one
    // `addAllAsync` over the same ordered corpus, which is the pre-streaming shape.
    const singleShot = createDocumentSource(docs, Number.POSITIVE_INFINITY);
    const singleShotManager = new SearchIndexManager({
      store: createStoreMock(),
      documentSource: singleShot.source,
    });
    await singleShotManager.restore(createMetadata());
    await singleShotManager.rebuildFromSource("Single-shot build");

    expect(streamed.streamedBatchSizes).toEqual([200, 200, 200, 43]);
    expect(streamed.streamedBatchSizes.length).toBeGreaterThan(1);
    expect(singleShot.streamedBatchSizes).toEqual([docs.length]);

    const streamedJson = indexOf(streamedManager).toJSON();
    const singleShotJson = indexOf(singleShotManager).toJSON();
    expect(streamedJson).toEqual(singleShotJson);
    expect(streamedJson).toEqual(await createSerializedIndex(docs));
    expect(streamedJson.documentCount).toBe(docs.length);
    expect(streamedJson.nextId).toBe(singleShotJson.nextId);
    expect(streamedJson.documentIds).toEqual(singleShotJson.documentIds);
    expect(indexedPaths(streamedManager)).toEqual(indexedPaths(singleShotManager));

    for (const query of [
      "launch dossier vaultneedle420",
      "cluster-token-7",
      "status ready",
      "人民共和",
      "中文搜索",
      "中文 road",
      "中华人民共和国 dossier",
    ]) {
      const streamedResult = await streamedManager.search(query, candidates);
      expect(streamedResult.orderedPaths.length).toBeGreaterThan(0);
      expect(streamedResult).toEqual(await singleShotManager.search(query, candidates));
    }
  });

  it("recovers from a queued large-vault folder rename during first indexing", async () => {
    const docs = createLargeCorpusDocuments(640);
    const store = createStoreMock();
    const { source, byPath, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });
    const oldPrefix = "vault/segment-021";
    const newPrefix = "vault/archive/segment-021";
    const oldTargetPath = "vault/segment-021/note-0420.md";
    const newTargetPath = "vault/archive/segment-021/note-0420.md";

    await manager.restore(createMetadata());

    let releaseBuild: () => void = () => undefined;
    readAllDocuments.mockImplementationOnce(
      () =>
        new Promise<SearchableDocument[]>((resolve) => {
          releaseBuild = () => resolve([...byPath.values()]);
        }),
    );

    const buildPromise = manager.rebuildFromSource("Initial large-vault build");

    for (const document of docs.filter(({ path }) => path.startsWith(`${oldPrefix}/`))) {
      byPath.delete(document.path);
      const rewrittenPath = document.path.replace(oldPrefix, newPrefix);
      byPath.set(rewrittenPath, {
        ...document,
        path: rewrittenPath,
        folderPath: rewrittenPath.slice(0, rewrittenPath.lastIndexOf("/")),
      });
    }

    expect(
      await manager.applyMutation(
        createMutation({
          type: "rename",
          oldPath: oldPrefix,
          path: newPrefix,
          isFolder: true,
          isMarkdown: false,
          renameClassification: "folder-rebuild-required",
        }),
      ),
    ).toEqual({ action: "ignored", rebuildRequired: false });

    releaseBuild();
    await buildPromise;

    expect(readAllDocuments).toHaveBeenCalledTimes(2);
    expect(store.write).toHaveBeenCalledTimes(2);
    expect(await manager.search("launch dossier vaultneedle420", [oldTargetPath, newTargetPath])).toMatchObject({
      orderedPaths: [newTargetPath],
      matchCountsByPath: {
        [newTargetPath]: 3,
      },
    });
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuilt",
      readiness: "ready",
      healthy: true,
      rebuilding: false,
      rebuildRequired: false,
      persistence: "healthy",
      documentCount: 640,
      rebuildReason: null,
    });
    expect(manager.getSnapshot().health.lastSuccessfulBuild).toEqual(expect.objectContaining({
      outcome: "rebuilt",
      documentCount: 640,
      detail: "Rebuild requested after queued mutations.",
    }));
  });

  it("indexes non-Markdown documents by title only without matching path folder tokens", async () => {
    const docs = [
      createSearchableDocument("Assets/Project Brief.pdf", "Project Brief", ""),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("project brief", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [
      "Assets/Project Brief.pdf",
    ] });
    expect(await manager.search("assets", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [] });
  });

  it("indexes markdown content independently of title and path text", async () => {
    const docs = [
      createSearchableDocument("notes/Status Update.md", "Status Update", "A uniquely-indexed shimmerword appears here."),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("shimmerword", ["notes/Status Update.md"])).toMatchObject({ orderedPaths: [
      "notes/Status Update.md",
    ] });
  });

  it("indexes fenced flow report and report_summary markdown content without path tokens", async () => {
    const docs = [
      prepareSearchableDocument({
        path: "notes/Fenced Report.md",
        title: "Code Fence Alpha",
        markdown: "```sh\nflow report\n```",
        mtime: 10,
        ctime: 5,
      }),
      prepareSearchableDocument({
        path: "notes/Report Summary.md",
        title: "Code Fence Beta",
        markdown: "```sh\n./report_summary\n```",
        mtime: 10,
        ctime: 5,
      }),
      prepareSearchableDocument({
        path: "notes/Control.md",
        title: "Control",
        markdown: "Nothing relevant here.",
        mtime: 10,
        ctime: 5,
      }),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("report", [
      "notes/Fenced Report.md",
      "notes/Report Summary.md",
      "notes/Control.md",
    ])).toMatchObject({ orderedPaths: [
      "notes/Report Summary.md",
      "notes/Fenced Report.md",
    ] });
    expect(await manager.search("summary", [
      "notes/Fenced Report.md",
      "notes/Report Summary.md",
      "notes/Control.md",
    ])).toMatchObject({ orderedPaths: [
      "notes/Report Summary.md",
    ] });
    expect(await manager.search("notes", [
      "notes/Fenced Report.md",
      "notes/Report Summary.md",
      "notes/Control.md",
    ])).toMatchObject({ orderedPaths: [] });
  });

  it("preserves current MiniSearch ranking for candidate-bounded meeting queries", async () => {
    const docs = [
      createSearchableDocument("Notes/Meeting.md", "Meeting", "weekly meeting agenda"),
      createSearchableDocument("Notes/Meeting Followup.md", "Meeting Followup", "meeting decisions and followup"),
      createSearchableDocument("Notes/Other.md", "Other", "meeting notes reference"),
      createSearchableDocument("Archive/Global Meeting Index.md", "Meeting Index", "meeting archive index"),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("meeting", [
      "Notes/Meeting.md",
      "Notes/Meeting Followup.md",
      "Notes/Other.md",
    ])).toMatchObject({ orderedPaths: [
      "Notes/Meeting.md",
      "Notes/Meeting Followup.md",
      "Notes/Other.md",
    ] });
  });

  it("matches and counts only titles in title search, including before restored documents are read", async () => {
    const docs = [
      createSearchableDocument("notes/a.md", "Meeting Notes", "meeting meeting notes"),
      createSearchableDocument("notes/b.md", "Meeting", "notes"),
      createSearchableDocument("notes/c.md", "Other", "meeting notes"),
    ];
    const paths = docs.map(({ path }) => path);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: docs.length }),
      payload: { serializedIndex: await createSerializedIndex(docs), documentCount: docs.length, lastIndexedAt: 111 },
    });
    const manager = new SearchIndexManager({ store, documentSource: createDocumentSource(docs).source });
    await manager.restore(createMetadata());

    expect(await manager.search("meeting notes", paths, "title")).toEqual({
      orderedPaths: ["notes/a.md"],
      matchCountsByPath: { "notes/a.md": 2 },
      matchFieldsByPath: { "notes/a.md": ["title"] },
    });
    expect((await manager.search("meeting notes", paths)).orderedPaths).toHaveLength(3);
  });

  it("preserves current MiniSearch tie ordering when identical documents score equally", async () => {
    const docs = [
      createSearchableDocument("Notes/A.md", "Equal", "shared token"),
      createSearchableDocument("Notes/B.md", "Equal", "shared token"),
      createSearchableDocument("Notes/C.md", "Other", "shared token"),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("equal", ["Notes/A.md", "Notes/B.md", "Notes/C.md"])).toMatchObject({ orderedPaths: [
      "Notes/A.md",
      "Notes/B.md",
    ] });
    expect(await manager.search("shared token", ["Notes/A.md", "Notes/B.md", "Notes/C.md"])).toMatchObject({ orderedPaths: [
      "Notes/A.md",
      "Notes/B.md",
      "Notes/C.md",
    ] });
  });

  it("returns match count metadata for unique query tokens across title and content", async () => {
    const docs = [
      createSearchableDocument(
        "notes/alpha.md",
        "Alpha",
        "alpha alpha beta",
      ),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("alpha beta alpha", ["notes/alpha.md"])).toMatchObject({
      orderedPaths: ["notes/alpha.md"],
      matchCountsByPath: {
        "notes/alpha.md": 4,
      },
    });

    expect(await manager.search("alpha", ["notes/alpha.md"])).toMatchObject({
      orderedPaths: ["notes/alpha.md"],
      matchCountsByPath: {
        "notes/alpha.md": 3,
      },
    });
  });

  it("returns match count metadata with non-overlapping literal occurrences", async () => {
    const docs = [
      createSearchableDocument("notes/aa.md", "Marker", "aaa"),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("aa", ["notes/aa.md"])).toMatchObject({
      orderedPaths: ["notes/aa.md"],
      matchCountsByPath: {
        "notes/aa.md": 1,
      },
    });
  });

  it("counts display literals rather than Han postings, including mixed and supplementary Han terms", async () => {
    const supplementaryHan = "𠀀";
    const docs = [
      createSearchableDocument(
        "notes/han-counts.md",
        "中文搜索",
        `中文搜索中文搜索 华华 ${supplementaryHan}${supplementaryHan} search SEARCH`,
      ),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Han count build");

    expect(await manager.search("中文搜索", [docs[0].path])).toMatchObject({
      orderedPaths: [docs[0].path],
      matchCountsByPath: { [docs[0].path]: 3 },
    });
    expect(await manager.search("华", [docs[0].path])).toMatchObject({
      orderedPaths: [docs[0].path],
      matchCountsByPath: { [docs[0].path]: 2 },
    });
    expect(await manager.search(supplementaryHan, [docs[0].path])).toMatchObject({
      orderedPaths: [docs[0].path],
      matchCountsByPath: { [docs[0].path]: 2 },
    });
    expect(await manager.search("中文-search", [docs[0].path])).toMatchObject({
      orderedPaths: [docs[0].path],
      matchCountsByPath: { [docs[0].path]: 5 },
    });
  });

  it("builds case-insensitive match count metadata only for candidate-bounded results", async () => {
    const docs = [
      createSearchableDocument(
        "notes/alpha.md",
        "Alpha",
        "ALPHA alpha beta",
      ),
      createSearchableDocument(
        "notes/outside.md",
        "Alpha Outside",
        "alpha beta alpha beta",
      ),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("  ALPHA beta alpha  ", ["notes/alpha.md"])).toMatchObject({
      orderedPaths: ["notes/alpha.md"],
      matchCountsByPath: {
        "notes/alpha.md": 4,
      },
    });
  });

  it("omits match count metadata for empty queries while preserving candidate ordering", async () => {
    const docs = [
      createSearchableDocument("notes/a.md", "Alpha", "beta gamma"),
      createSearchableDocument("notes/b.md", "Beta", "alpha gamma"),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("   ", ["notes/b.md", "notes/a.md"])).toMatchObject({ orderedPaths: ["notes/b.md", "notes/a.md"] });
  });

  it("matches markdown title and markdown content without using path-only tokens", async () => {
    const docs = [
      createSearchableDocument("notes/Status Update.md", "Status Update", "A uniquely-indexed shimmerword appears here."),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("status update", ["notes/Status Update.md"])).toMatchObject({ orderedPaths: [
      "notes/Status Update.md",
    ] });
    expect(await manager.search("shimmerword", ["notes/Status Update.md"])).toMatchObject({ orderedPaths: [
      "notes/Status Update.md",
    ] });
    expect(await manager.search("notes", ["notes/Status Update.md"])).toMatchObject({ orderedPaths: [] });
  });

  it("keeps non-markdown search title-only with no path-token or content-like matches", async () => {
    const docs = [
      createSearchableDocument("Assets/Project Brief.pdf", "Project Brief", ""),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    expect(await manager.search("project brief", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [
      "Assets/Project Brief.pdf",
    ] });
    expect(await manager.search("brief", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [
      "Assets/Project Brief.pdf",
    ] });
    expect(await manager.search("assets", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [] });
    expect(await manager.search("body", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [] });
  });

  it("keeps error state when rebuild persistence write fails", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    store.write.mockResolvedValueOnce({
      outcome: "failed",
      reason: "write-failed",
      detail: "disk full",
    });
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });
    const seen: string[] = [];
    manager.subscribe((snapshot) => seen.push(snapshot.status));

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("rebuild for failure path");

    const snapshot = manager.getSnapshot();
    expect(snapshot.status).toBe("error");
    expectHealthSubset(snapshot.health, {
      outcome: "failed",
      readiness: "error",
      healthy: false,
      rebuilding: false,
      rebuildRequired: false,
      persistence: "write-failed",
      lastError: "disk full",
    });
    expect(snapshot.lastError).toBe("disk full");
    expect(seen.at(-1)).toBe("error");
  });

  it("does not publish ready from markRebuilt when persistence write fails", async () => {
    const store = createStoreMock();
    const { source } = createDocumentSource();
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    store.write.mockResolvedValueOnce({
      outcome: "failed",
      reason: "quota",
      detail: "quota exceeded",
    });

    await manager.markRebuilt(3, 123);

    const snapshot = manager.getSnapshot();
    expect(snapshot.status).toBe("error");
    expectHealthSubset(snapshot.health, {
      outcome: "failed",
      readiness: "error",
      healthy: false,
      rebuilding: false,
      rebuildRequired: false,
      persistence: "write-failed",
      lastError: "quota exceeded",
    });
    expect(snapshot.lastError).toBe("quota exceeded");
  });

  it("applies create/modify/delete/file-rename mutations incrementally", async () => {
    const initial = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    const { source, byPath } = createDocumentSource(initial);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource();

    byPath.set("notes/new.md", createDocument("notes/new.md", "Migration Plan"));
    await manager.applyMutation(createMutation({ type: "create", path: "notes/new.md" }));
    expect(await manager.search("migration", ["notes/new.md", "notes/a.md"])).toMatchObject({ orderedPaths: ["notes/new.md"] });

    byPath.set("notes/new.md", createDocument("notes/new.md", "Migration Updated"));
    await manager.applyMutation(createMutation({ type: "modify", path: "notes/new.md" }));
    expect(await manager.search("updated", ["notes/new.md"])).toMatchObject({ orderedPaths: ["notes/new.md"] });

    await manager.applyMutation(createMutation({ type: "delete", path: "notes/new.md" }));
    expect(await manager.search("updated", ["notes/new.md"])).toMatchObject({ orderedPaths: [] });

    byPath.delete("notes/a.md");
    byPath.set("notes/renamed.md", createDocument("notes/renamed.md", "Roadmap"));
    await manager.applyMutation(
      createMutation({
        type: "rename",
        oldPath: "notes/a.md",
        path: "notes/renamed.md",
        isFolder: false,
      }),
    );
    expect(await manager.search("roadmap", ["notes/a.md", "notes/renamed.md"])).toMatchObject({ orderedPaths: ["notes/renamed.md"] });
  });

  it("applies non-Markdown create/modify/delete/rename mutations through applyMutation title-only paths", async () => {
    const store = createStoreMock();
    const { source, byPath } = createDocumentSource();
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource();

    byPath.set(
      "Assets/Project Brief.pdf",
      createSearchableDocument("Assets/Project Brief.pdf", "Project Brief", ""),
    );
    await manager.applyMutation(
      createMutation({
        type: "create",
        path: "Assets/Project Brief.pdf",
        isMarkdown: false,
      }),
    );
    expect(await manager.search("project brief", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [
      "Assets/Project Brief.pdf",
    ] });

    byPath.set(
      "Assets/Project Brief.pdf",
      createSearchableDocument("Assets/Project Brief.pdf", "Project Brief v2", ""),
    );
    await manager.applyMutation(
      createMutation({
        type: "modify",
        path: "Assets/Project Brief.pdf",
        isMarkdown: false,
      }),
    );
    expect(await manager.search("project brief v2", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [
      "Assets/Project Brief.pdf",
    ] });

    byPath.delete("Assets/Project Brief.pdf");
    await manager.applyMutation(
      createMutation({
        type: "delete",
        path: "Assets/Project Brief.pdf",
        isMarkdown: false,
      }),
    );
    expect(await manager.search("project brief v2", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [] });

    byPath.set(
      "Assets/Archive.pdf",
      createSearchableDocument("Assets/Archive.pdf", "Project Brief", ""),
    );
    await manager.applyMutation(
      createMutation({
        type: "rename",
        oldPath: "Assets/Project Brief.pdf",
        path: "Assets/Archive.pdf",
        isFolder: false,
        isMarkdown: false,
      }),
    );
    expect(await manager.search("project brief", ["Assets/Archive.pdf"])).toMatchObject({ orderedPaths: [
      "Assets/Archive.pdf",
    ] });
    expect(await manager.search("project brief", ["Assets/Project Brief.pdf"])).toMatchObject({ orderedPaths: [] });
    expect(await manager.search("archive", ["Assets/Archive.pdf"])).toMatchObject({ orderedPaths: [] });
  });

  it("removes indexed markdown document when rename target is no longer markdown-indexable", async () => {
    const initial = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    const { source, byPath } = createDocumentSource(initial);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource();

    byPath.delete("notes/a.md");
    await manager.applyMutation(
      createMutation({
        type: "rename",
        oldPath: "notes/a.md",
        path: "notes/a.canvas",
        isFolder: false,
        isMarkdown: true,
      }),
    );

    expect(await manager.search("roadmap", ["notes/a.md", "notes/a.canvas"])).toMatchObject({ orderedPaths: [] });
  });

  it("rewrites folder paths for safe folder renames", async () => {
    const initial = [
      createDocument("notes/projects/a.md", "Roadmap"),
      createDocument("notes/projects/sub/b.md", "Checklist"),
    ];
    const store = createStoreMock();
    const { source } = createDocumentSource(initial);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource();

    const result = await manager.applyMutation(
      createMutation({
        type: "rename",
        isFolder: true,
        isMarkdown: false,
        oldPath: "notes/projects",
        path: "notes/initiatives",
        renameClassification: "folder-safe-prefix-rewrite",
      }),
    );

    expect(result).toEqual({ action: "applied", rebuildRequired: false });
    expect(await manager.search("roadmap", ["notes/initiatives/a.md"])).toMatchObject({ orderedPaths: ["notes/initiatives/a.md"] });
    expect(await manager.search("checklist", ["notes/initiatives/sub/b.md"])).toMatchObject({ orderedPaths: ["notes/initiatives/sub/b.md"] });
  });

  it("escalates unsafe folder rename to rebuild-required with explicit rebuild reason", async () => {
    const initial = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    const { source } = createDocumentSource(initial);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource();

    const result = await manager.applyMutation(
      createMutation({
        type: "rename",
        isFolder: true,
        isMarkdown: false,
        oldPath: "notes",
        path: "notes/archive",
        renameClassification: "folder-rebuild-required",
      }),
    );

    expect(result).toEqual({ action: "rebuild-required", rebuildRequired: true });
    expect(manager.getSnapshot().status).toBe("building");
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuild-required",
      readiness: "rebuild-required",
      rebuildRequired: true,
      rebuildReason: "folder-rebuild-required",
      healthy: false,
      rebuilding: true,
    });
  });

  it("queues/coalesces mutations during active full build", async () => {
    const initial = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    const { source, byPath, readAllDocuments } = createDocumentSource(initial);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());

    let releaseBuild: () => void = () => undefined;
    readAllDocuments.mockImplementationOnce(
      () =>
        new Promise<SearchableDocument[]>((resolve) => {
          releaseBuild = () => resolve([...byPath.values()]);
        }),
    );

    const buildPromise = manager.rebuildFromSource("long build");

    byPath.set("notes/new.md", createDocument("notes/new.md", "Queue Mutation"));
    const queued = await manager.applyMutation(createMutation({ type: "create", path: "notes/new.md" }));
    expect(queued).toEqual({ action: "ignored", rebuildRequired: false });

    releaseBuild();
    await buildPromise;
    expect(await manager.search("queue", ["notes/new.md"])).toMatchObject({ orderedPaths: ["notes/new.md"] });
    expectHealthSubset(manager.getSnapshot().health, {
      outcome: "rebuilt",
      readiness: "ready",
      healthy: true,
      rebuildRequired: false,
      documentCount: 2,
    });
  });

  it("advances indexGeneration only on successful whole-index restore or replacement", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex(docs),
        documentCount: 1, lastIndexedAt: 111,
        documentCatalog: { "notes/a.md": 10 },
      },
    });
    const { source, byPath } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });
    const seen: number[] = [];
    manager.subscribe((snapshot) => seen.push(snapshot.indexGeneration));
    expect(manager.getSnapshot().indexGeneration).toBe(0);
    await manager.restore(createMetadata());
    expect(manager.getSnapshot().indexGeneration).toBe(1);
    expect(seen.at(-1)).toBe(1);
    await manager.syncDocumentStateFromSource();
    expect(manager.getSnapshot().indexGeneration).toBe(1);
    byPath.set("notes/a.md", createDocument("notes/a.md", "Roadmap updated"));
    await manager.applyMutation(createMutation({ type: "modify", path: "notes/a.md" }));
    await manager.flushPendingPersist();
    expect(manager.getSnapshot().contentRevision).toBe(1);
    expect(manager.getSnapshot().indexGeneration).toBe(1);
    await manager.rebuildFromSource();
    expect(manager.getSnapshot().indexGeneration).toBe(2);
    expect(seen.at(-1)).toBe(2);
    await manager.clearAndReset();
    expect(manager.getSnapshot().indexGeneration).toBe(2);
    store.write.mockResolvedValue({ outcome: "failed", reason: "write-failed", detail: "disk full" });
    expect((await manager.rebuildFromSource()).outcome).toBe("failed");
    expect(manager.getSnapshot().indexGeneration).toBe(2);
    manager.markInitializationFailure("health only");
    manager.dispose();
    expect(manager.getSnapshot().indexGeneration).toBe(2);
  });

  it("keeps indexGeneration unchanged after unsuccessful restore or cancelled replacement", async () => {
    const store = createStoreMock();
    const { source, readAllDocuments } = createDocumentSource([createDocument("notes/a.md")]);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());
    expect(manager.getSnapshot().indexGeneration).toBe(0);
    let release!: (documents: SearchableDocument[]) => void;
    readAllDocuments.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const pending = manager.rebuildFromSource();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    manager.dispose();
    release([createDocument("notes/a.md")]);
    expect((await pending).outcome).toBe("cancelled");
    expect(manager.getSnapshot().indexGeneration).toBe(0);
  });

  it("increments contentRevision on a same-count modify and emits the snapshot", async () => {
    const docs = [
      createDocument("notes/a.md", "Roadmap"),
      createDocument("notes/b.md", "Checklist"),
    ];
    const store = createStoreMock();
    const { source, byPath } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });
    const seenRevisions: number[] = [];
    manager.subscribe((snapshot) => {
      seenRevisions.push(snapshot.contentRevision);
    });
    await manager.restore(createMetadata());
    expect(manager.getSnapshot().contentRevision).toBe(0);

    byPath.set("notes/a.md", createDocument("notes/a.md", "Roadmap updated"));
    const result = await manager.applyMutation(createMutation({ type: "modify", path: "notes/a.md" }));

    expect(result).toEqual({ action: "applied", rebuildRequired: false });
    // Same document count, new content: the revision still moves and the
    // manager emits the snapshot after the applied mutation.
    expect(manager.getSnapshot().contentRevision).toBe(1);
    expect(seenRevisions.at(-1)).toBe(1);
    expect(seenRevisions).toContain(1);

    await manager.flushPendingPersist();
    expect(manager.getSnapshot().contentRevision).toBe(1);
  });

  it("does not increment contentRevision for an ignored mutation", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());
    expect(manager.getSnapshot().contentRevision).toBe(0);

    // Folder modify events are classified "ignored": they cannot change any
    // indexed document's content or path.
    const result = await manager.applyMutation(
      createMutation({ type: "modify", isFolder: true, path: "notes", isMarkdown: false }),
    );

    expect(result).toEqual({ action: "ignored", rebuildRequired: false });
    expect(manager.getSnapshot().contentRevision).toBe(0);
  });

  it("does not increment contentRevision for a rebuild-required mutation until the cutover", async () => {
    // Both the old and the new subtree exist in the restored index, so the
    // prefix rewrite collides and the manager must demand a full rebuild.
    const docs = [
      createDocument("notes/projects/a.md", "Roadmap"),
      createDocument("notes/initiatives/a.md", "Existing"),
    ];
    const serialized = await createSerializedIndex(docs);
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: serialized,
        documentCount: 2,
        lastIndexedAt: 111,
      },
    });
    const { source, byPath, readAllDocuments } = createDocumentSource([
      createDocument("notes/initiatives/a.md", "Roadmap"),
    ]);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());
    expect(manager.getSnapshot().contentRevision).toBe(0);

    readAllDocuments.mockImplementation(async () => [...byPath.values()]);
    const result = await manager.applyMutation(
      createMutation({
        type: "rename",
        isFolder: true,
        isMarkdown: false,
        oldPath: "notes/projects",
        path: "notes/initiatives",
        renameClassification: "folder-safe-prefix-rewrite",
      }),
    );

    expect(result).toEqual({ action: "rebuild-required", rebuildRequired: true });
    expect(manager.getSnapshot().contentRevision).toBe(0);

    // The later replacement cutover lands the effect and moves the revision.
    await manager.rebuildFromSource("folder rebuild");
    expect(manager.getSnapshot().contentRevision).toBe(1);
    expect(
      await manager.search("roadmap", ["notes/initiatives/a.md"]),
    ).toMatchObject({ orderedPaths: ["notes/initiatives/a.md"] });
  });

  it("persists a document catalog whose keys match the rebuilt index paths", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap"), createDocument("notes/b.md", "Checklist")];
    const store = createStoreMock();
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    const catalog = persistedCatalog(store);
    expect(catalog).toBeDefined();
    expect(Object.keys(catalog!).sort()).toEqual(indexedPaths(manager));
    expect(catalog).toEqual({ "notes/a.md": 10, "notes/b.md": 10 });
    expect(isCatalogAvailable(manager)).toBe(true);
  });

  it("keeps the persisted catalog aligned with indexed paths across incremental mutations", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap"), createDocument("notes/b.md", "Checklist")];
    const store = createStoreMock();
    const { source, byPath } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("Initial build");

    byPath.set("notes/created.md", { ...createDocument("notes/created.md", "Created"), mtime: 21 });
    await manager.applyMutation(createMutation({ type: "create", path: "notes/created.md" }));
    await manager.flushPendingPersist();
    expect(Object.keys(persistedCatalog(store)!).sort()).toEqual(indexedPaths(manager));
    expect(persistedCatalog(store)!["notes/created.md"]).toBe(21);

    byPath.delete("notes/b.md");
    await manager.applyMutation(createMutation({ type: "delete", path: "notes/b.md" }));
    await manager.flushPendingPersist();
    expect(Object.keys(persistedCatalog(store)!).sort()).toEqual(indexedPaths(manager));
    expect(persistedCatalog(store)).not.toHaveProperty("notes/b.md");

    byPath.delete("notes/a.md");
    byPath.set("notes/renamed.md", { ...createDocument("notes/renamed.md", "Roadmap"), mtime: 33 });
    await manager.applyMutation(createMutation({
      type: "rename",
      oldPath: "notes/a.md",
      path: "notes/renamed.md",
      isFolder: false,
    }));
    await manager.flushPendingPersist();
    expect(Object.keys(persistedCatalog(store)!).sort()).toEqual(indexedPaths(manager));
    expect(persistedCatalog(store)!["notes/renamed.md"]).toBe(33);
    expect(persistedCatalog(store)).not.toHaveProperty("notes/a.md");
  });

  it("renames catalog entries for a safe folder rename even when no document is hydrated", async () => {
    const docs = [
      createDocument("notes/projects/a.md", "Roadmap"),
      createDocument("notes/projects/sub/b.md", "Checklist"),
    ];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex(docs),
        documentCount: 2,
        lastIndexedAt: 111,
        documentCatalog: { "notes/projects/a.md": 10, "notes/projects/sub/b.md": 10 },
      },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    // A restore never hydrates documentsByPath, so the catalog is the only
    // path state the rename can carry forward.
    expect((manager as unknown as { documentsByPath: Map<string, unknown> }).documentsByPath.size).toBe(0);

    const result = await manager.applyMutation(createMutation({
      type: "rename",
      isFolder: true,
      isMarkdown: false,
      oldPath: "notes/projects",
      path: "notes/initiatives",
      renameClassification: "folder-safe-prefix-rewrite",
    }));
    await manager.flushPendingPersist();

    expect(result).toEqual({ action: "applied", rebuildRequired: false });
    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(Object.keys(persistedCatalog(store)!).sort()).toEqual(indexedPaths(manager));
    expect(persistedCatalog(store)).toEqual({
      "notes/initiatives/a.md": 10,
      "notes/initiatives/sub/b.md": 10,
    });
  });

  it("marks the catalog available on restore from a record that carries one", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex(docs),
        documentCount: 1,
        lastIndexedAt: 111,
        documentCatalog: { "notes/a.md": 10 },
      },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());

    expect(isCatalogAvailable(manager)).toBe(true);
    expect(readAllDocuments).not.toHaveBeenCalled();
    expect(
      (manager as unknown as { documentCatalog: { toSerializable(): IndexStoreDocumentCatalog } }).documentCatalog.toSerializable(),
    ).toEqual({ "notes/a.md": 10 });
  });

  it("leaves the catalog unavailable when a legacy record carries none", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: { serializedIndex: await createSerializedIndex(docs), documentCount: 1, lastIndexedAt: 111 },
    });
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());

    expect(isCatalogAvailable(manager)).toBe(false);
    expect(
      (manager as unknown as { documentCatalog: { size: number } }).documentCatalog.size,
    ).toBe(0);
  });

  it("does not mark the catalog available when the persisting write fails", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock();
    store.write.mockResolvedValueOnce({ outcome: "failed", reason: "write-failed", detail: "disk full" });
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    await manager.rebuildFromSource("rebuild for failure path");

    expect(isCatalogAvailable(manager)).toBe(false);
    expect(manager.getSnapshot().health.persistence).toBe("write-failed");
  });

  it("skips the replacement index, serialization, and write when the catalog proves the vault unchanged", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap"), createDocument("notes/b.md", "Checklist")];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex(docs),
        documentCount: 2,
        lastIndexedAt: 111,
        documentCatalog: { "notes/a.md": 10, "notes/b.md": 10 },
      },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    const indexBeforeReconcile = indexOf(manager);
    const snapshots = vi.fn();
    manager.subscribe(snapshots);
    await manager.syncDocumentStateFromSource();

    // The read pass stays: match counts are computed from documentsByPath,
    // which a restore never populates.
    expect(readAllDocuments).toHaveBeenCalledTimes(1);
    expect(store.write).not.toHaveBeenCalled();
    expect(indexOf(manager)).toBe(indexBeforeReconcile);
    expect(manager.getSnapshot().status).toBe("ready");
    expect(manager.getSnapshot().health.lastIndexedAt).toBe(111);
    expect(manager.getSnapshot().contentRevision).toBe(0);
    expect(snapshots).toHaveBeenLastCalledWith(expect.objectContaining({ matchCountRevision: 1 }));
  });

  it("returns the same match counts after a fast-path reconcile as after a full reconcile", async () => {
    const docs = [
      createSearchableDocument("notes/a.md", "Alpha", "alpha alpha beta"),
      createSearchableDocument("notes/b.md", "Beta", "alpha gamma"),
    ];
    const paths = docs.map(({ path }) => path);
    const fastStore = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex(docs),
        documentCount: 2,
        lastIndexedAt: 111,
        documentCatalog: { "notes/a.md": 10, "notes/b.md": 10 },
      },
    });
    const fast = new SearchIndexManager({ store: fastStore, documentSource: createDocumentSource(docs).source });
    // The same corpus restored without a catalog, so this one runs the full
    // replacement and is the reference for the badge counts.
    const fullStore = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: { serializedIndex: await createSerializedIndex(docs), documentCount: 2, lastIndexedAt: 111 },
    });
    const full = new SearchIndexManager({ store: fullStore, documentSource: createDocumentSource(docs).source });

    await fast.restore(createMetadata());
    await fast.syncDocumentStateFromSource();
    await full.restore(createMetadata());
    await full.syncDocumentStateFromSource();

    expect(fastStore.write).not.toHaveBeenCalled();
    expect(fullStore.write).toHaveBeenCalledTimes(1);
    const fastResult = await fast.search("alpha", paths);
    expect(fastResult).toEqual(await full.search("alpha", paths));
    expect(fastResult.matchCountsByPath).toEqual({ "notes/a.md": 3, "notes/b.md": 1 });
  });

  it("patches small restored deltas in place and hydrates unchanged hit counts on demand", async () => {
    const docs = Array.from({ length: 40 }, (_, i) => createSearchableDocument(`notes/${i}.md`, "Note", "oldterm oldterm"));
    const store = createStoreMock({
      outcome: "restored", metadata: createMetadata({ documentCount: docs.length }),
      payload: { serializedIndex: await createSerializedIndex(docs), documentCount: docs.length, lastIndexedAt: 1,
        documentCatalog: Object.fromEntries(docs.map(doc => [doc.path, doc.mtime])) },
    });
    const source = createDocumentSource(docs);
    source.byPath.delete(docs[0].path);
    source.byPath.set(docs[1].path, { ...createSearchableDocument(docs[1].path, "Note", "updatedterm"), mtime: 22 });
    source.byPath.set("new.md", createSearchableDocument("new.md", "Note", "newterm"));
    const manager = new SearchIndexManager({ store, documentSource: source.source });
    await manager.restore(createMetadata());
    const original = indexOf(manager);
    const generation = manager.getSnapshot().indexGeneration;
    await manager.syncDocumentStateFromSource();
    expect(indexOf(manager)).toBe(original);
    expect(manager.getSnapshot().indexGeneration).toBe(generation);
    expect(source.readAllDocuments).not.toHaveBeenCalled();
    expect(source.readDocument.mock.calls.flat()).toEqual([docs[1].path, "new.md"]);
    expect(persistedCatalog(store)).toEqual(source.readCatalogSnapshot());
    expect((await manager.search("oldterm", [docs[0].path, docs[1].path])).orderedPaths).toEqual([]);
    expect((await manager.search("updatedterm", [docs[1].path])).orderedPaths).toEqual([docs[1].path]);
    expect((await manager.search("newterm", ["new.md"])).orderedPaths).toEqual(["new.md"]);
    await manager.search("oldterm", [docs[2].path]);
    await vi.waitFor(() => expect(manager.getSnapshot().matchCountRevision).toBe(1));
    expect((await manager.search("oldterm", [docs[2].path])).matchCountsByPath).toEqual({ [docs[2].path]: 2 });
    manager.dispose();
  });

  it("abandons an incremental plan if the vault changes during its read", async () => {
    const docs = Array.from({ length: 12 }, (_, i) => createDocument(`${i}.md`, "Before"));
    const store = createStoreMock({
      outcome: "restored", metadata: createMetadata({ documentCount: docs.length }),
      payload: { serializedIndex: await createSerializedIndex(docs), documentCount: docs.length, lastIndexedAt: 1,
        documentCatalog: Object.fromEntries(docs.map(doc => [doc.path, doc.mtime])) },
    });
    const source = createDocumentSource(docs);
    const staged = { ...docs[0], mtime: 21 };
    source.byPath.set(staged.path, staged);
    source.readDocument.mockImplementationOnce(async () => {
      source.byPath.set(staged.path, { ...createDocument(staged.path, "Newest"), mtime: 22 });
      return staged;
    });
    const manager = new SearchIndexManager({ store, documentSource: source.source });
    await manager.restore(createMetadata());
    await manager.syncDocumentStateFromSource();
    expect(source.readAllDocuments).toHaveBeenCalledOnce();
    expect(persistedCatalog(store)?.[staged.path]).toBe(22);
    manager.dispose();
  });

  it("takes the full path when a catalog entry carries a stale mtime", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex(docs),
        documentCount: 1,
        lastIndexedAt: 111,
        documentCatalog: { "notes/a.md": 9 },
      },
    });
    const { source } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    const indexBeforeReconcile = indexOf(manager);
    await manager.syncDocumentStateFromSource();

    expect(store.write).toHaveBeenCalledTimes(1);
    expect(indexOf(manager)).not.toBe(indexBeforeReconcile);
    expect(persistedCatalog(store)).toEqual({ "notes/a.md": 10 });
  });

  it("takes the full path when the catalog path set differs from the vault in either direction", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap"), createDocument("notes/b.md", "Checklist")];
    const serializedIndex = await createSerializedIndex(docs);
    const restoredPayload = (documentCatalog: IndexStoreDocumentCatalog): IndexStoreRestoreResult => ({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: { serializedIndex, documentCount: 2, lastIndexedAt: 111, documentCatalog },
    });

    const missingStore = createStoreMock(restoredPayload({ "notes/a.md": 10 }));
    const missing = new SearchIndexManager({ store: missingStore, documentSource: createDocumentSource(docs).source });
    await missing.restore(createMetadata());
    const indexBeforeMissing = indexOf(missing);
    await missing.syncDocumentStateFromSource();

    const extraStore = createStoreMock(
      restoredPayload({ "notes/a.md": 10, "notes/b.md": 10, "notes/gone.md": 10 }),
    );
    const extra = new SearchIndexManager({ store: extraStore, documentSource: createDocumentSource(docs).source });
    await extra.restore(createMetadata());
    const indexBeforeExtra = indexOf(extra);
    await extra.syncDocumentStateFromSource();

    expect(missingStore.write).toHaveBeenCalledTimes(1);
    expect(indexOf(missing)).not.toBe(indexBeforeMissing);
    expect(extraStore.write).toHaveBeenCalledTimes(1);
    expect(indexOf(extra)).not.toBe(indexBeforeExtra);
    expect(persistedCatalog(extraStore)).toEqual({ "notes/a.md": 10, "notes/b.md": 10 });
  });

  it("takes the full path for a legacy record with no catalog and writes a catalog afterwards", async () => {
    const docs = [createDocument("notes/a.md", "Roadmap")];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: { serializedIndex: await createSerializedIndex(docs), documentCount: 1, lastIndexedAt: 111 },
    });
    const { source, readAllDocuments } = createDocumentSource(docs);
    const manager = new SearchIndexManager({ store, documentSource: source });

    await manager.restore(createMetadata());
    const indexBeforeReconcile = indexOf(manager);
    await manager.syncDocumentStateFromSource();

    expect(readAllDocuments).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(indexOf(manager)).not.toBe(indexBeforeReconcile);
    expect(persistedCatalog(store)).toEqual({ "notes/a.md": 10 });
    expect(isCatalogAvailable(manager)).toBe(true);
  });

  it("keeps a mid-pass modify instead of the staler document the fast-path read returned", async () => {
    const stale = createSearchableDocument("notes/a.md", "Roadmap", "oldterm");
    const other = createSearchableDocument("notes/b.md", "Checklist", "otherterm");
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 2, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex([stale, other]),
        documentCount: 2,
        lastIndexedAt: 111,
        documentCatalog: { "notes/a.md": 10, "notes/b.md": 10 },
      },
    });
    const sourceState = createDocumentSource([stale, other]);
    let releaseScan!: () => void;
    // Resolves with the pre-mutation documents, so the pass holds stale content
    // for a path the live index has already moved past.
    sourceState.readAllDocuments.mockImplementationOnce(() => new Promise((resolve) => {
      releaseScan = () => resolve([stale, other]);
    }));
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });
    await manager.restore(createMetadata());

    const reconciliation = manager.syncDocumentStateFromSource();
    await vi.waitFor(() => expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(1));
    const fresh = { ...createSearchableDocument("notes/a.md", "Roadmap", "newterm"), mtime: 55 };
    sourceState.byPath.set(fresh.path, fresh);
    await manager.applyMutation(createMutation({ type: "modify", path: fresh.path }));
    releaseScan();
    await reconciliation;

    expect(store.write).not.toHaveBeenCalled();
    expect(await manager.search("newterm", ["notes/a.md", "notes/b.md"])).toMatchObject({
      orderedPaths: ["notes/a.md"],
      matchCountsByPath: { "notes/a.md": 1 },
    });
    expect(await manager.search("oldterm", ["notes/a.md"])).toMatchObject({ orderedPaths: [] });

    // The fast path deliberately leaves the mutation's own debounced write
    // pending: there is no replacement persist to supersede it.
    await manager.flushPendingPersist();
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(persistedCatalog(store)).toEqual({ "notes/a.md": 55, "notes/b.md": 10 });
  });

  it("escalates to a queued rebuild when the vault changes during the fast-path read pass", async () => {
    const docs = [createSearchableDocument("notes/a.md", "Roadmap", "oldterm")];
    const store = createStoreMock({
      outcome: "restored",
      metadata: createMetadata({ documentCount: 1, lastIndexedAt: 111 }),
      payload: {
        serializedIndex: await createSerializedIndex(docs),
        documentCount: 1,
        lastIndexedAt: 111,
        documentCatalog: { "notes/a.md": 10 },
      },
    });
    const sourceState = createDocumentSource(docs);
    let releaseScan!: () => void;
    sourceState.readAllDocuments.mockImplementationOnce(() => new Promise((resolve) => {
      releaseScan = () => resolve([...docs]);
    }));
    const manager = new SearchIndexManager({ store, documentSource: sourceState.source });
    await manager.restore(createMetadata());
    const indexBeforeReconcile = indexOf(manager);

    const reconciliation = manager.syncDocumentStateFromSource();
    await vi.waitFor(() => expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(1));
    // A file appears without a mutation event, so the catalog premise is no
    // longer true by the time the pass ends.
    const appeared = createSearchableDocument("notes/appeared.md", "Appeared", "appearedterm");
    sourceState.byPath.set(appeared.path, appeared);
    releaseScan();
    await reconciliation;

    expect(sourceState.readAllDocuments).toHaveBeenCalledTimes(2);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(indexOf(manager)).not.toBe(indexBeforeReconcile);
    expect(manager.getSnapshot().health.detail).toBe("Vault changed during reconciliation; full rebuild required.");
    expect(await manager.search("appearedterm", [appeared.path])).toMatchObject({ orderedPaths: [appeared.path] });
  });

  it("does not vacuum before serializing when dirt is below the threshold", async () => {
    const store = createStoreMock();
    const { source } = createDocumentSource([createDocument("notes/a.md", "Roadmap")]);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());

    const stub = createVacuumStubIndex(999);
    replaceIndex(manager, stub);
    await manager.markRebuilt(1, 500);

    expect(stub.vacuum).not.toHaveBeenCalled();
    expect(stub.toJSON).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalled();
  });

  it("awaits the vacuum before serializing once dirt reaches the threshold", async () => {
    const store = createStoreMock();
    const { source } = createDocumentSource([createDocument("notes/a.md", "Roadmap")]);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());

    const stub = createVacuumStubIndex(1000);
    replaceIndex(manager, stub);
    await manager.markRebuilt(1, 500);

    expect(stub.vacuum).toHaveBeenCalledTimes(1);
    // Ordering is the contract: serializing a still-dirty index would defeat
    // the vacuum entirely.
    expect(stub.calls).toEqual(["vacuum:start", "vacuum:end", "toJSON"]);
    expect(store.write).toHaveBeenCalled();
  });

  it("still persists when the vacuum rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = createStoreMock();
    const { source } = createDocumentSource([createDocument("notes/a.md", "Roadmap")]);
    const manager = new SearchIndexManager({ store, documentSource: source });
    await manager.restore(createMetadata());

    const stub = createVacuumStubIndex(1000, new Error("vacuum exploded"));
    replaceIndex(manager, stub);
    await manager.markRebuilt(1, 500);

    expect(stub.toJSON).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalled();
    expect(manager.getSnapshot().status).toBe("ready");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
