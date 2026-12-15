import { afterEach, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { SearchCoordinator } from "./SearchCoordinator";
import { IndexStore, type IndexStoreRestoreResult } from "../search";
import { resolveRuntimeResourceBudget } from "../runtime/resource-budget";
import { getUiStrings } from "../i18n";
import type { BuildDiagnostics } from "../search/IndexBuildGuard";

const notices = vi.hoisted(() => [] as string[]);
vi.mock("obsidian", () => ({
  TFile: class {},
  Notice: class { constructor(message: string) { notices.push(message); } },
}));
afterEach(() => vi.restoreAllMocks());

it.each(["phone", "tablet", "desktop"] as const)("suspends once and recovers manually on %s", async device => {
  let attempts = 0, fail = false;
  let history: BuildDiagnostics | null = null;
  let saved: IndexStoreRestoreResult = { outcome: "rebuild-required", reason: "missing", cleared: false, detail: null };
  const file = Object.assign(new TFile(), { path: "a.md", basename: "a", extension: "md", stat: { mtime: 1, ctime: 1 } });
  const store = IndexStore.prototype;
  vi.spyOn(store, "isAvailable").mockReturnValue(true);
  vi.spyOn(store, "readBuildAttempts").mockImplementation(async () => attempts);
  vi.spyOn(store, "readBuildDiagnostics").mockImplementation(async () => structuredClone(history));
  vi.spyOn(store, "writeBuildAttempts").mockImplementation(async (count, diagnostics) => {
    attempts = count;
    history = structuredClone(diagnostics ?? null);
  });
  vi.spyOn(store, "restore").mockImplementation(async () => structuredClone(saved));
  const write = vi.spyOn(store, "write").mockImplementation(async (metadata, payload) => {
    if (fail) return { outcome: "failed", reason: "quota", detail: "Simulated quota failure" };
    saved = structuredClone({ outcome: "restored", metadata, payload } as const);
    return { outcome: "written" };
  });
  async function launch() {
    notices.length = 0;
    const coordinator = new SearchCoordinator({
      getApp: () => ({ vault: { getFiles: () => [file], cachedRead: async () => "hello" } } as never),
      getVaultNamespace: () => "test", getUiStrings: () => getUiStrings("zh"),
      getPluginVersion: () => "test", resourceBudget: resolveRuntimeResourceBudget(device),
    });
    await coordinator.initialize();
    coordinator["layoutReady"] = true;
    await coordinator["runDeferredStartupWork"]();
    expect(coordinator["pendingMutationRecoveryRebuild"]).toBeNull();
    return coordinator;
  }
  (await launch()).dispose();
  file.stat.mtime++;
  fail = true;
  for (let n = 1; n <= 2; n++) {
    (await launch()).dispose();
    expect(attempts).toBe(n);
    expect(history).toMatchObject({ outcome: "failed", processed: 1, phase: "persisting", error: "Simulated quota failure" });
  }
  const first = await launch();
  expect(first.getSnapshot()?.health.rebuildReason).toBe("auto-build-suspended");
  expect(notices).toEqual([getUiStrings("zh").app.searchIndexAutoBuildSuspended]);
  first.dispose();
  const next = await launch();
  expect(notices).toEqual([]);
  expect(write).toHaveBeenCalledTimes(3);
  await next.rebuildManually("retry while storage is full");
  expect(next.getSnapshot()?.status).toBe("error");
  expect(next.getSnapshot()?.manualRebuildRevision).toBeUndefined();
  expect(notices).toEqual([]);
  fail = false;
  await next.rebuildManually("retry");
  expect(attempts).toBe(0);
  expect(next.getSnapshot()).toMatchObject({ status: "ready", manualRebuildRevision: 1 });
  expect(notices).toEqual([]);
  next.dispose();
});
