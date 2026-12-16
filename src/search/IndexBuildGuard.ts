/**
 * Consecutive incomplete full builds tolerated before automatic rebuilding is
 * suspended. A build that hard-freezes or crashes the renderer never clears its
 * attempt marker, so without this ceiling every subsequent launch would repeat
 * the same freeze and leave uninstalling as the only escape.
 */
export const MAX_CONSECUTIVE_INCOMPLETE_BUILDS = 2;

export type BuildPhase = "reading" | "indexing" | "persisting";
export interface BuildDiagnostics {
  attempts: number;
  startedAt: number | null;
  lastSuccessAt: number | null;
  phase: BuildPhase;
  processed: number;
  outcome: "running" | "interrupted" | "cancelled" | "failed" | "success";
  error: string | null;
  notified: boolean;
}

export interface IndexBuildGuardStore {
  readBuildDiagnostics?(): Promise<BuildDiagnostics | null>;
  readBuildAttempts(): Promise<number>;
  writeBuildAttempts(attempts: number, diagnostics?: BuildDiagnostics): Promise<void>;
  clearBuildAttempts(): Promise<void>;
}

/**
 * Tracks whether the previous full index builds ran to completion.
 *
 * Automatic replacements consult the guard. An explicit user command always
 * builds: the point of suspension is to stop an unattended loop, not to take
 * the capability away.
 */
export class IndexBuildGuard {
  private readonly store: IndexBuildGuardStore;
  private suspended = false;
  private diagnostics: BuildDiagnostics | null = null;
  private lastCheckpoint = 0;

  constructor(store: IndexBuildGuardStore) {
    this.store = store;
  }

  async loadDiagnostics(): Promise<void> {
    const saved = await this.store.readBuildDiagnostics?.();
    if (saved) this.diagnostics = saved.outcome === "running" ? { ...saved, outcome: "interrupted" } : saved;
  }

  getDiagnostics(): BuildDiagnostics | null {
    return this.diagnostics && { ...this.diagnostics };
  }

  private async save(update: Partial<BuildDiagnostics>): Promise<void> {
    if (!this.diagnostics) return;
    this.diagnostics = { ...this.diagnostics, ...update };
    await this.store.writeBuildAttempts(this.diagnostics.attempts, this.diagnostics);
  }

  async checkpoint(phase: BuildPhase, processed: number): Promise<void> {
    if (this.diagnostics?.outcome !== "running") return;
    const now = Date.now();
    if (phase === this.diagnostics.phase && now - this.lastCheckpoint < 5000) {
      this.diagnostics.processed = processed;
      return;
    }
    this.lastCheckpoint = now;
    await this.save({ phase, processed });
  }

  async markBuildFailed(error: string | null): Promise<void> {
    await this.save({ outcome: "failed", error: error?.slice(0, 512) ?? null });
  }

  async noteSuspension(): Promise<void> {
    await this.save({ notified: true });
  }

  /** Automatic work stops after repeated unfinished builds. */
  async canAutoBuild(): Promise<boolean> {
    const attempts = await this.store.readBuildAttempts();
    const allowed = attempts < MAX_CONSECUTIVE_INCOMPLETE_BUILDS;
    this.suspended = !allowed;
    if (!allowed && !this.diagnostics) {
      this.diagnostics = { attempts, startedAt: null, lastSuccessAt: null, phase: "reading",
        processed: 0, outcome: "interrupted", error: null, notified: false };
    }
    return allowed;
  }

  /** Whether the most recent `canAutoBuild()` withheld permission. */
  isSuspended(): boolean {
    return this.suspended;
  }

  async markBuildStarted(): Promise<number> {
    const attempts = await this.store.readBuildAttempts();
    this.diagnostics = { attempts: attempts + 1, startedAt: Date.now(), phase: "reading",
      lastSuccessAt: this.diagnostics?.lastSuccessAt ?? null, processed: 0, outcome: "running",
      error: null, notified: false };
    await this.save({});
    return attempts;
  }

  /** Called only after cooperative cancellation has released replacement work. */
  async markBuildCancelled(previousAttempts: number): Promise<void> {
    await this.save({ attempts: previousAttempts, outcome: "cancelled" });
  }

  async markBuildCompleted(): Promise<void> {
    this.suspended = false;
    await this.save({ attempts: 0, outcome: "success", lastSuccessAt: Date.now(), error: null });
  }

  /** Clears the ceiling so an explicitly requested build starts from a clean slate. */
  async reset(): Promise<void> {
    this.suspended = false;
    await this.store.clearBuildAttempts();
  }
}
