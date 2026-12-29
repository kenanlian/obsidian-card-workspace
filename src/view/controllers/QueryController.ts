import { TFolder } from "obsidian";
import { emptyQuery, fromRules, newQueryId, normalizeQuery, queryEffective, queryFolders } from "../../query";
import type { QueryAction, QueryGroup, QueryNode, QueryPanelState } from "../../query-types";
import { queryProperties } from "../../services/query-property-types";
import type { NavigationMetadataSnapshot } from "../../services/NavigationMetadataCatalog";
import type { PluginSettings } from "../../settings";
import type { BoxActions } from "../actions/box-actions";
import { createFolderScope, scopesEqual, type CardScope } from "../scope";
import { getBrowseFilter, getQueryTree, setBrowseFilter } from "../stream-browse-state";
import type { ViewContext } from "../view-context";
import type { ProjectionController } from "./ProjectionController";
import type { ScopeController } from "./ScopeController";

interface Snapshot {
  scope: CardScope;
  filter: PluginSettings["filter"];
  box?: QueryGroup;
}

function copyBranch(tree: QueryGroup): QueryGroup {
  function copy(node: QueryNode): QueryNode {
    const id = newQueryId();
    return node.kind === "group" ? { ...node, id, children: node.children.map(copy) } : { ...node, id };
  }
  return { ...tree, id: newQueryId(), children: tree.children.map(copy) };
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return Object.keys(left).every(key => equal(left[key], right[key]))
    && Object.keys(right).every(key => key in left || right[key] === undefined);
}

/** Edits always start from a complete, committed source. History is invalidated
 * by independent navigation or external edits so undo cannot overwrite them. */
export class QueryController {
  private undo: Snapshot[] = [];
  private redo: Snapshot[] = [];
  private expected?: Snapshot;
  private saveRevision = 0;
  private pendingMerge?: { id: string; before: Snapshot; after: Snapshot };
  private readonly saves = new Map<string, {revision: number; status: QueryPanelState["saving"]}>();
  private folderRevision = -1;
  private folders: string[] = [];
  private catalog: NavigationMetadataSnapshot | null | undefined = null;
  private properties: QueryPanelState["properties"] = [];

  constructor(private readonly context: ViewContext, private readonly boxes: BoxActions,
    private readonly scope: ScopeController, private readonly projection: ProjectionController) {}

  private snapshot(): Snapshot {
    const box = this.boxes.getActiveBox();
    return { scope: this.context.store.getScope(), filter: getBrowseFilter(this.context),
      box: box ? box.query ?? fromRules(box.rules) : undefined };
  }

  private reconcile(current: Snapshot): void {
    if (this.expected && !equal(current, this.expected) && !equal(current, this.pendingMerge?.before)) {
      this.undo = [];
      this.redo = [];
      this.expected = undefined;
      this.pendingMerge = undefined;
    }
  }

  panel(catalog?: NavigationMetadataSnapshot): QueryPanelState {
    const current = this.snapshot();
    if (this.scope.isScopeSettled()) this.reconcile(current);
    const box = this.boxes.getActiveBox();
    const scope = current.scope;
    if (this.folderRevision !== this.context.epochs.vaultContent.value) {
      this.folders = (this.context.getApp().vault.getAllFolders?.(false) ?? []).map(folder => folder.path).sort();
      this.folderRevision = this.context.epochs.vaultContent.value;
    }
    if (this.catalog !== catalog) {
      this.catalog = catalog;
      this.properties = queryProperties(this.context.getApp(), catalog?.properties ?? []);
    }
    return {
      browse: getQueryTree(this.context), box: current.box,
      links: scope.kind === "links" ? { path: scope.notePath, direction: scope.direction } : undefined,
      count: this.projection.queryCount, total: this.context.store.getBaseCards().length,
      manualCount: box?.manualPaths.length ?? 0, folders: this.folders,
      tags: [...new Set([...(catalog?.tags ?? []), ...this.projection.deriveAvailableTags()])],
      properties: this.properties, canUndo: !!this.undo.length, canRedo: !!this.redo.length,
      saving: box ? this.saves.get(box.id)?.status ?? "saved" : "saved",
    };
  }

  async handle(event: QueryAction): Promise<void> {
    const current = this.snapshot();
    if (current.scope.kind === "links") return;
    if (event.action === "saveAsBox") {
      if (!current.box) this.boxes.openSaveScopeAsBoxModal();
      return;
    }
    if (event.action === "retry") {
      if (current.scope.kind === "box") {
        const id = current.scope.boxId;
        const pending = this.pendingMerge;
        if (await this.save(id, () => this.context.flushSettings?.() ?? Promise.resolve()) && pending?.id === id) {
          await this.finishMerge(pending.after);
        }
      }
      return;
    }
    if (this.scope.isScopeSettled()) this.reconcile(current);
    let next: Snapshot;
    if (event.action === "undo" || event.action === "redo") {
      const undo = event.action === "undo";
      const target = (undo ? this.undo : this.redo).pop();
      if (!target) return;
      (undo ? this.redo : this.undo).push(current);
      next = target;
    } else {
      next = { ...current };
      if (event.action === "merge") {
        const temporary = getQueryTree(this.context);
        if (!current.box || !queryEffective(temporary)) return;
        const branch = copyBranch(temporary);
        next.box = normalizeQuery(queryEffective(current.box)
          ? { ...emptyQuery(), children: [current.box, branch] } : branch);
        if (!next.box) return;
        next.filter = { tags: [], properties: [] };
      } else if (event.action === "edit") {
        const tree = normalizeQuery(event.tree);
        if (!tree) return;
        if (event.section === "box") {
          if (!current.box) return;
          next.box = tree;
        } else {
          next.filter = { tags: [], properties: [], tree };
          if (current.scope.kind === "folder") {
            const bounds = queryFolders(tree);
            const only = bounds?.length === 1 ? bounds[0] : undefined;
            // A missing condition remains editable, even after its folder disappears.
            next.scope = only && (!only.path || this.context.getApp().vault.getAbstractFileByPath(only.path) instanceof TFolder)
              ? createFolderScope(only.path, only.includeSubfolders) : createFolderScope("", true);
          }
        }
      } else return;
      if (equal(next, current)) return;
      this.undo.push(current);
      if (this.undo.length > 50) this.undo.shift();
      this.redo = [];
    }
    this.pendingMerge = undefined;
    this.expected = next;
    const changedBox = next.box && !equal(current.box, next.box);
    const changedFilter = !equal(current.filter, next.filter) || !scopesEqual(current.scope, next.scope);
    if (changedBox && current.scope.kind === "box") {
      const id = current.scope.boxId;
      const query = next.box;
      // A rule write may publish synchronously, before persistence completes.
      // Keep temporary filters until that write has actually succeeded.
      if (changedFilter) this.pendingMerge = { id, before: { ...current, box: query }, after: next };
      const saved = await this.save(id, () => this.boxes.updateActiveBox(box => ({ ...box, query, rules: [] })));
      if (saved && changedFilter) await this.finishMerge(next);
      return;
    }
    if (changedFilter) {
      const filter = { tree: undefined, ...next.filter };
      if (next.scope.kind === "folder" && (!scopesEqual(next.scope, current.scope)
        || !equal(next.filter.tree && queryFolders(next.filter.tree), current.filter.tree && queryFolders(current.filter.tree)))) {
        await this.scope.handleScopeSelection({ ...this.scope.createProgrammaticSelectionRequest(next.scope, false), stagedFilter: filter });
      } else {
        await setBrowseFilter(this.context, filter);
      }
    }
  }

  private async finishMerge(next: Snapshot): Promise<void> {
    if (this.context.workGate?.isClosed || this.pendingMerge?.after !== next || !equal(this.snapshot(), this.pendingMerge.before)) return;
    this.pendingMerge = undefined;
    await setBrowseFilter(this.context, {tree: undefined, ...next.filter});
  }

  private async save(id: string, write: () => Promise<void>): Promise<boolean> {
    const revision = ++this.saveRevision;
    const publish = (status: QueryPanelState["saving"]) => {
      this.saves.set(id, { revision, status });
      if (!this.context.workGate?.isClosed && id === this.boxes.getActiveBox()?.id) this.context.publishGroups("queryEditor");
    };
    this.saves.set(id, { revision, status: "pending" });
    try {
      const pending = write();
      publish("pending");
      await pending;
      if (this.saves.get(id)?.revision === revision) publish("saved");
      return true;
    } catch (error) {
      if (this.saves.get(id)?.revision === revision) publish("error");
      console.warn("Card Workspace: failed to save query", error);
      return false;
    }
  }
}
