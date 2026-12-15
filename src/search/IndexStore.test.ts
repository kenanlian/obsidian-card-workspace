import { describe, expect, it } from "vitest";
import {
  IndexStore,
  type IndexStoreNamespaceMetadata,
  type IndexStoreRecord,
  type IndexStoreRestoreResult,
  type IndexStoreSerializedPayload,
  type IndexStoreStorageAdapter,
} from "./IndexStore";
import { IndexBuildGuard } from "./IndexBuildGuard";
import { isValidRecord } from "./index-record";

class MemoryIndexStoreAdapter implements IndexStoreStorageAdapter {
  private records = new Map<string, unknown>();

  async getRecord(key: string): Promise<IndexStoreRecord | null> {
    return this.records.has(key) ? (this.records.get(key) as IndexStoreRecord) : null;
  }

  async setRecord(key: string, value: IndexStoreRecord): Promise<void> {
    this.records.set(key, value);
  }

  async removeRecord(key: string): Promise<void> {
    this.records.delete(key);
  }

  setRawRecord(key: string, value: unknown): void {
    this.records.set(key, value);
  }

  getRawRecord(key: string): unknown {
    return this.records.get(key);
  }
}

class FailingRemoveMemoryIndexStoreAdapter extends MemoryIndexStoreAdapter {
  override async removeRecord(_key: string): Promise<void> {
    throw new Error("record deletion failed");
  }
}

class ThrowingIndexStoreAdapter implements IndexStoreStorageAdapter {
  constructor(
    private readonly options: {
      getError?: Error;
      setError?: Error;
      removeError?: Error;
    },
  ) {}

  async getRecord(_key: string): Promise<IndexStoreRecord | null> {
    if (this.options.getError) {
      throw this.options.getError;
    }
    return null;
  }

  async setRecord(_key: string, _value: IndexStoreRecord): Promise<void> {
    if (this.options.setError) {
      throw this.options.setError;
    }
  }

  async removeRecord(_key: string): Promise<void> {
    if (this.options.removeError) {
      throw this.options.removeError;
    }
  }
}

function createMetadata(overrides: Partial<IndexStoreNamespaceMetadata> = {}): IndexStoreNamespaceMetadata {
  return {
    vaultNamespace: "vault-a",
    schemaVersion: "schema-v1",
    tokenizerVersion: "tokenizer-v1",
    pluginVersion: "plugin-v1",
    documentCount: 4,
    lastIndexedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function createPayload(overrides: Partial<IndexStoreSerializedPayload> = {}): IndexStoreSerializedPayload {
  return {
    serializedIndex: { serializationVersion: 2 },
    documentCount: 4,
    lastIndexedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("IndexStore", () => {
  it("restores when only the diagnostic plugin version differs", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });
    await store.write(createMetadata({ pluginVersion: "plugin-old" }), createPayload());
    const restore = await store.restore(createMetadata({ pluginVersion: "plugin-new" }));
    expect(restore.outcome).toBe("restored");
  });

  it("restores persisted record when metadata versions match", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({
      adapter,
      vaultNamespace: "vault-a",
    });
    const metadata = createMetadata();
    const payload = createPayload({ serializedIndex: { documents: 42 } });

    const write = await store.write(metadata, payload);
    const restore = await store.restore(metadata);

    expect(write).toEqual({ outcome: "written" });
    expect(restore).toEqual({
      outcome: "restored",
      metadata: {
        ...metadata,
        documentCount: payload.documentCount,
        lastIndexedAt: payload.lastIndexedAt,
      },
      payload: {
        ...payload,
        documentCatalog: undefined,
      },
    });
  });

  it("restores a legacy record without a catalog as documentCatalog undefined", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    adapter.setRawRecord("vault-a", {
      metadata: createMetadata(),
      serializedIndex: { serializationVersion: 2 },
    });
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });

    const restore = await store.restore(createMetadata());

    expect(restore.outcome).toBe("restored");
    if (restore.outcome === "restored") {
      expect(restore.payload.documentCatalog).toBeUndefined();
    }
    expect(adapter.getRawRecord("vault-a")).toEqual({
      metadata: createMetadata(),
      serializedIndex: { serializationVersion: 2 },
    });
  });

  it("round-trips a valid documentCatalog through write then restore", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });
    const metadata = createMetadata();
    const documentCatalog = { "a.md": 1_700_000_000_000, "notes/b.md": 1_700_000_000_001 };
    const payload = createPayload({ documentCatalog });

    const write = await store.write(metadata, payload);
    const restore = await store.restore(metadata);

    expect(write).toEqual({ outcome: "written" });
    expect(restore.outcome).toBe("restored");
    if (restore.outcome === "restored") {
      expect(restore.payload.documentCatalog).toEqual(documentCatalog);
    }
    expect(adapter.getRawRecord("vault-a")).toEqual({
      metadata: {
        ...metadata,
        documentCount: payload.documentCount,
        lastIndexedAt: payload.lastIndexedAt,
      },
      serializedIndex: payload.serializedIndex,
      documentCatalog,
    });
  });

  it("omits documentCatalog from a catalog-less write so the record stays two-key", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });

    await store.write(createMetadata(), createPayload());

    expect(Object.keys(adapter.getRawRecord("vault-a") as object).sort()).toEqual(["metadata", "serializedIndex"]);
  });

  it.each([
    ["garbage string", "garbage"],
    ["array", []],
    ["non-finite entry", { "a.md": "x" }],
  ] as const)("degrades a malformed documentCatalog (%s) without clearing the record", async (_label, documentCatalog) => {
    const adapter = new MemoryIndexStoreAdapter();
    const persisted = {
      metadata: createMetadata(),
      serializedIndex: { serializationVersion: 2 },
      documentCatalog,
    };
    adapter.setRawRecord("vault-a", persisted);
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });

    const restore = await store.restore(createMetadata());
    const retry = await store.restore(createMetadata());

    expect(restore.outcome).toBe("restored");
    if (restore.outcome === "restored") {
      expect(restore.payload.documentCatalog).toBeUndefined();
    }
    expect(retry.outcome).toBe("restored");
    if (retry.outcome === "restored") {
      expect(retry.payload.documentCatalog).toBeUndefined();
    }
    expect(adapter.getRawRecord("vault-a")).toBe(persisted);
  });

  it("accepts a catalog-bearing record as valid and still restores when pluginVersion differs", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });
    const documentCatalog = { "a.md": 42 };
    await store.write(createMetadata({ pluginVersion: "plugin-old" }), createPayload({ documentCatalog }));

    expect(isValidRecord(adapter.getRawRecord("vault-a"))).toBe(true);

    const restore = await store.restore(createMetadata({ pluginVersion: "plugin-new" }));

    expect(restore.outcome).toBe("restored");
    if (restore.outcome === "restored") {
      expect(restore.payload.documentCatalog).toEqual(documentCatalog);
    }
  });

  it("returns rebuild-required missing when no record exists", async () => {
    const store = new IndexStore({
      adapter: new MemoryIndexStoreAdapter(),
      vaultNamespace: "vault-a",
    });

    const restore = await store.restore(createMetadata());

    expect(restore).toEqual({
      outcome: "rebuild-required",
      reason: "missing",
      cleared: false,
      detail: null,
    });
  });

  it("returns rebuild-required version-drift and clears stale records", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({
      adapter,
      vaultNamespace: "vault-a",
    });

    await store.write(createMetadata(), createPayload());
    const restore = await store.restore(createMetadata({ schemaVersion: "schema-v2" }));
    const afterClear = await store.restore(createMetadata());

    expect(restore).toEqual({
      outcome: "rebuild-required",
      reason: "version-drift",
      cleared: true,
      detail: "Persisted index metadata version drift detected.",
    });
    expect(afterClear).toEqual({
      outcome: "rebuild-required",
      reason: "missing",
      cleared: false,
      detail: null,
    });
  });

  it("returns rebuild-required version-drift when tokenizer metadata changes", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({
      adapter,
      vaultNamespace: "vault-a",
    });

    await store.write(createMetadata({ tokenizerVersion: "search-text-v2" }), createPayload());
    const restore = await store.restore(createMetadata({ tokenizerVersion: "search-text-v4-han-bigram-capped" }));

    expect(restore).toEqual({
      outcome: "rebuild-required",
      reason: "version-drift",
      cleared: true,
      detail: "Persisted index metadata version drift detected.",
    });
  });

  it("rejects tokenizer-drift payload when best-effort stale-record clearing fails", async () => {
    const adapter = new FailingRemoveMemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });

    await store.write(createMetadata({ tokenizerVersion: "search-text-v2" }), createPayload());
    const currentMetadata = createMetadata({ tokenizerVersion: "search-text-v4-han-bigram-capped" });
    const restore = await store.restore(currentMetadata);
    const retry = await store.restore(currentMetadata);

    expect(restore).toEqual({
      outcome: "rebuild-required",
      reason: "version-drift",
      cleared: false,
      detail: "Persisted index metadata version drift detected.",
    });
    expect(retry).toEqual(restore);
  });

  it("returns rebuild-required corrupt when persisted payload has invalid shape", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    adapter.setRawRecord("vault-a", {
      metadata: createMetadata(),
      serializedIndex: 42,
    });
    const store = new IndexStore({
      adapter,
      vaultNamespace: "vault-a",
    });

    const restore = await store.restore(createMetadata());

    expect(restore).toEqual({
      outcome: "rebuild-required",
      reason: "corrupt",
      cleared: true,
      detail: "Persisted index record has invalid shape.",
    });
  });

  it("returns rebuild-required read-failed when storage read throws", async () => {
    const store = new IndexStore({
      adapter: new ThrowingIndexStoreAdapter({ getError: new Error("boom") }),
      vaultNamespace: "vault-a",
    });

    const restore = await store.restore(createMetadata());

    expect(restore).toEqual({
      outcome: "rebuild-required",
      reason: "read-failed",
      cleared: false,
      detail: "boom",
    });
  });

  it("returns typed write failures for quota errors", async () => {
    const quotaError = new Error("quota exceeded");
    quotaError.name = "QuotaExceededError";

    const store = new IndexStore({
      adapter: new ThrowingIndexStoreAdapter({ setError: quotaError }),
      vaultNamespace: "vault-a",
    });

    const result = await store.write(createMetadata(), createPayload());

    expect(result).toEqual({
      outcome: "failed",
      reason: "quota",
      detail: "quota exceeded",
    });
  });

  it("clears records and returns typed clear outcome", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({
      adapter,
      vaultNamespace: "vault-a",
    });

    await store.write(createMetadata(), createPayload());
    const clearResult = await store.clear();
    const restoreResult = await store.restore(createMetadata());

    expect(clearResult).toEqual({ outcome: "cleared" });
    expect(restoreResult).toEqual({
      outcome: "rebuild-required",
      reason: "missing",
      cleared: false,
      detail: null,
    });
  });

  it("degrades to unavailable outcomes when IndexedDB is not available", async () => {
    const store = new IndexStore({
      indexedDbFactory: null,
      vaultNamespace: "vault-a",
    });

    const restore = await store.restore(createMetadata());
    const write = await store.write(createMetadata(), createPayload());
    const clear = await store.clear();

    expect(restore).toEqual({
      outcome: "rebuild-required",
      reason: "unavailable",
      cleared: false,
      detail: "IndexedDB unavailable.",
    });
    expect(write).toEqual({
      outcome: "failed",
      reason: "unavailable",
      detail: "IndexedDB unavailable.",
    });
    expect(clear).toEqual({
      outcome: "failed",
      reason: "unavailable",
      detail: "IndexedDB unavailable.",
    });
  });

  it("distinguishes an interrupted checkpoint, cancellation and a completed build across launches", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });
    const first = new IndexBuildGuard(store);
    await first.markBuildStarted();
    await first.checkpoint("indexing", 150);
    const second = new IndexBuildGuard(store);
    await second.loadDiagnostics();
    expect(second.getDiagnostics()).toMatchObject({ outcome: "interrupted", attempts: 1, processed: 150 });
    const previous = await second.markBuildStarted();
    await second.markBuildCancelled(previous);
    expect(await store.readBuildDiagnostics()).toMatchObject({ outcome: "cancelled", attempts: 1 });
    await second.markBuildStarted();
    await second.markBuildCompleted();
    expect(await store.readBuildDiagnostics()).toMatchObject({ outcome: "success", attempts: 0, lastSuccessAt: expect.any(Number) });
    expect(await new IndexStore({ adapter, vaultNamespace: "vault-b" }).readBuildDiagnostics()).toBeNull();
  });

  it("round-trips the build attempt counter used to suspend automatic rebuilds", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });

    expect(await store.readBuildAttempts()).toBe(0);
    await store.writeBuildAttempts(2);
    expect(await store.readBuildAttempts()).toBe(2);
    await store.clearBuildAttempts();
    expect(await store.readBuildAttempts()).toBe(0);
  });

  it("keeps the build attempt counter out of the index record slot", async () => {
    const adapter = new MemoryIndexStoreAdapter();
    const store = new IndexStore({ adapter, vaultNamespace: "vault-a" });

    await store.write(createMetadata(), createPayload());
    await store.writeBuildAttempts(1);

    expect((await store.restore(createMetadata())).outcome).toBe("restored");
  });

  it("reports build attempts as zero when storage reads throw", async () => {
    const store = new IndexStore({
      adapter: new ThrowingIndexStoreAdapter({ getError: new Error("boom") }),
      vaultNamespace: "vault-a",
    });

    expect(await store.readBuildAttempts()).toBe(0);
  });

  it("reports availability so callers can skip serializing for a dead destination", () => {
    expect(new IndexStore({ adapter: new MemoryIndexStoreAdapter(), vaultNamespace: "v" }).isAvailable()).toBe(true);
    expect(new IndexStore({ indexedDbFactory: null, vaultNamespace: "v" }).isAvailable()).toBe(false);
  });

  it("keeps restore outcome variants available for missing, drift, and corruption states", () => {
    const outcomes: IndexStoreRestoreResult[] = [
      { outcome: "rebuild-required", reason: "missing", cleared: false, detail: null },
      { outcome: "rebuild-required", reason: "version-drift", cleared: true, detail: "drift" },
      { outcome: "rebuild-required", reason: "corrupt", cleared: true, detail: "corrupt" },
    ];

    const labels = outcomes.map((entry) => {
      if (entry.outcome === "restored") {
        return "restored";
      }
      return `${entry.outcome}:${entry.reason}`;
    });

    expect(labels).toEqual([
      "rebuild-required:missing",
      "rebuild-required:version-drift",
      "rebuild-required:corrupt",
    ]);
  });
});
