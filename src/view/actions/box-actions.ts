import { Menu, TFile } from "obsidian";
import { CompatConfirmationModal } from "../modals/compat-modal";
import type { UiStrings } from "../../i18n";
import { normalizeGroupSpec } from "../../card-grouping-settings";
import { fromSimple, queryEffective, queryRelative } from "../../query";
import type { QueryGroup } from "../../query-types";
import { localDrawDate } from "../box-draw";
import {
  addManualPaths,
  addQueryToBox,
  createCardBox,
  deleteCardBox,
  duplicateCardBox,
  findCardBox,
  getBoxMembershipSignature,
  mergeBoxConfiguration,
  removeMemberFromBox,
  removeMembersFromBox,
  renameCardBox,
  restoreExcludedPaths,
  upsertCardBox,
} from "../card-boxes";
import { boxQuery, compileBoxQuery, isBoxMember } from "../card-box-membership";
import { createFileVisibilityPolicy } from "../../file-visibility";
import { pruneFavoriteBoxes } from "../favorites";
import { BoxConfigModal } from "../modals/BoxConfigModal";
import { BoxNameModal } from "../modals/BoxNameModal";
import { createModalGroup } from "../modals/modal-layout";
import type { BoxSummary } from "../panel-model";
import { createBoxScope, isBoxScope, scopeDisplayPath, type CardScope } from "../scope";
import { resolveSourceCapabilities } from "../source-capabilities";
import type { CardBoxDefinition, FolderSelectionRequest, SelectionResult } from "../types";
import type { ViewContext } from "../view-context";
import { getBrowseFilter, getQueryTree, getStreamViewConfig } from "../stream-browse-state";
import {
  deriveDefaultBoxNameFromBrowseScope,
  stripCardFileExtension,
} from "./box-action-helpers";

export interface BoxActionsDeps {
  drawCommand?: (command: string) => Promise<void>;
  resetDraw?: (boxId: string) => Promise<void>;
  context: ViewContext;
  getSelectedPaths: () => Set<string>;
  getOrderedVisiblePaths: () => string[];
  isMouseEventLike: (event: unknown) => event is MouseEvent;
  openBoxQuery?: () => void;
  collectSupportedFiles: (folderPath: string, includeSubfolders: boolean) => TFile[];
  createProgrammaticSelectionRequest: (
    scope: CardScope,
    forceRefresh: boolean,
  ) => FolderSelectionRequest;
  handleScopeSelection: (request: FolderSelectionRequest) => Promise<SelectionResult>;
  moveScopeToFolder: (path: string) => Promise<SelectionResult>;
  returnToCardsViewIfSinglePane: () => void;
}

/** Card box mode: switching, CRUD, membership edits, and bulk box operations. */
export class BoxActions {
  private boxCardCountCache = new Map<string, { signature: string; count: number }>();

  constructor(private readonly deps: BoxActionsDeps) {}

  private get strings(): UiStrings {
    return this.deps.context.getUiStrings();
  }

  /** Owns `boxCardCountCache`; wiring must call this wherever the view called `invalidateNavCounts`. */
  invalidateCache(): void {
    this.boxCardCountCache.clear();
  }

  getActiveBox(): CardBoxDefinition | null {
    const scope = this.deps.context.store.getScope();
    if (!isBoxScope(scope)) return null;

    return findCardBox(this.deps.context.getSettings().boxes ?? [], scope.boxId);
  }

  isBoxMode(): boolean {
    return isBoxScope(this.deps.context.store.getScope());
  }

  /**
   * Enters a box: the runtime scope moves first, and the persisted projection is
   * written only after the load succeeds. A failed write leaves the view correct
   * and merely restores the previous scope on next launch.
   */
  async enterBoxScope(boxId: string): Promise<void> {
    const request = this.deps.createProgrammaticSelectionRequest(createBoxScope(boxId), false);
    const result = await this.deps.handleScopeSelection(request);
    if (result.action === "rejected_invalid") return;
    this.deps.returnToCardsViewIfSinglePane();
  }

  /** Leaves a box back to the last browsed folder, then clears the projection. */
  async exitBoxScope(): Promise<void> {
    const settings = this.deps.context.getSettings();
    const result = await this.deps.moveScopeToFolder(settings.lastFolderPath);
    if (result.action === "rejected_invalid") return;
    this.deps.returnToCardsViewIfSinglePane();
  }

  /**
   * Member count for a box, cached per membership signature.
   *
   * Counting scans every rule's folder scope, so the cache keeps nav publishes
   * cheap; it is cleared on vault mutations and on box persistence.
   */
  countBoxCards(box: CardBoxDefinition): number {
    const signature = getBoxMembershipSignature(box) + createFileVisibilityPolicy(
      this.deps.context.getApp(), this.deps.context.getSettings().fileVisibility).key
      + (box.query && queryRelative(box.query) ? localDrawDate(new Date()) : "");
    const cached = this.boxCardCountCache.get(box.id);
    if (cached && cached.signature === signature) {
      return cached.count;
    }

    const count = this.collectBoxFiles(box).length;
    this.boxCardCountCache.set(box.id, { signature, count });
    return count;
  }

  /** Use positive folder bounds when possible. Unbounded expressions
   * need a vault scan, while an empty box only visits manual members. */
  collectBoxFiles(box: CardBoxDefinition): TFile[] {
    return this.collectQueryFiles(boxQuery(box), box.manualPaths, box.excludedPaths);
  }

  private collectQueryFiles(tree: QueryGroup, manualPaths: string[] = [], excludedPaths: string[] = []): TFile[] {
    const app = this.deps.context.getApp();
    const policy = createFileVisibilityPolicy(app, this.deps.context.getSettings().fileVisibility);
    const query = compileBoxQuery(app, tree);
    const manual = new Set(manualPaths);
    const excluded = new Set(excludedPaths);
    const seen = new Set<string>();
    const files: TFile[] = [];
    function collect(file: TFile): void {
      if (seen.has(file.path)) return;
      seen.add(file.path);
      if (policy.accepts(file) && (manual.has(file.path) || (!excluded.has(file.path) && query.matches(file)))) {
        files.push(file);
      }
    }
    for (const folder of query.folders) {
      for (const file of this.deps.collectSupportedFiles(folder.path, folder.includeSubfolders)) collect(file);
    }
    for (const path of manual) {
      if (seen.has(path)) continue;
      const file = app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) collect(file);
    }
    return files;
  }

  private async persistBoxes(boxes: CardBoxDefinition[]): Promise<void> {
    const favorites = pruneFavoriteBoxes(
      this.deps.context.getSettings().favorites ?? [],
      boxes.map((box) => box.id),
    );
    await this.deps.context.saveSettings({ boxes, favorites });
  }
  /** Box-scope resolution for the loader, which only knows the box id. */
  collectBoxFilesById(boxId: string): TFile[] {
    const box = findCardBox(this.deps.context.getSettings().boxes ?? [], boxId);
    return box ? this.collectBoxFiles(box) : [];
  }

  isPathInBox(path: string, boxId: string): boolean {
    const box = findCardBox(this.deps.context.getSettings().boxes ?? [], boxId);
    return box ? isBoxMember(this.deps.context.getApp(), path, box) : false;
  }

  async updateActiveBox(
    mutate: (box: CardBoxDefinition) => CardBoxDefinition,
  ): Promise<void> {
    const settings = this.deps.context.getSettings();
    const box = this.getActiveBox();
    if (box === null) {
      return;
    }
    const nextBox = mutate(box);
    if (nextBox === box) {
      return;
    }
    await this.persistBoxes(upsertCardBox(settings.boxes, nextBox));
  }
  /** Counting walks each box's rule scopes, so only the nav group pays for this. */
  buildBoxSummaries(): BoxSummary[] {
    return (this.deps.context.getSettings().boxes ?? []).map((entry) => ({
      id: entry.id,
      name: entry.name,
      cardCount: this.countBoxCards(entry),
    }));
  }

  private currentQuery(): QueryGroup {
    const tree = getQueryTree(this.deps.context);
    // Empty browse means the whole vault. An empty box is manual-only.
    return queryEffective(tree) ? structuredClone(tree)
      : fromSimple({ tags: [], properties: [] }, { path: "", includeSubfolders: true });
  }

  private async editBoxQuery(boxId: string): Promise<void> {
    if (this.getActiveBox()?.id !== boxId) await this.enterBoxScope(boxId);
    else this.deps.returnToCardsViewIfSinglePane();
    if (this.getActiveBox()?.id === boxId) this.deps.openBoxQuery?.();
  }

  handleBoxCommand(detail: { command?: unknown; boxId?: unknown }): void {
    const command = typeof detail.command === "string" ? detail.command : "";
    const boxId = typeof detail.boxId === "string" ? detail.boxId : null;

    switch (command) {
      case "draw-retry":
      case "draw-enter":
      case "draw":
      case "draw-next":
      case "draw-exit":
        void (async () => {
          if (boxId && this.getActiveBox()?.id !== boxId) await this.enterBoxScope(boxId);
          if (!boxId || this.getActiveBox()?.id === boxId) await this.deps.drawCommand?.(command);
        })().catch(error => console.warn("Card Workspace: draw command failed", error));
        return;
      case "switch":
        if (boxId && this.getActiveBox()?.id !== boxId) {
          void this.enterBoxScope(boxId);
        }
        return;
      case "exit":
        void this.exitBoxScope();
        return;
      case "create":
        this.openCreateBoxModal();
        return;
      case "rename":
        this.openRenameBoxModal(boxId ?? this.getActiveBox()?.id ?? null);
        return;
      case "duplicate":
        this.duplicateBoxById(boxId ?? this.getActiveBox()?.id ?? null);
        return;
      case "delete":
        this.openDeleteBoxConfirm(boxId ?? this.getActiveBox()?.id ?? null);
        return;
      case "save-scope-as-box":
        this.openSaveScopeAsBoxModal();
        return;
      case "add-scope-to-box":
        this.addScopeToBox(boxId);
        return;
      case "edit-query":
        if (boxId) void this.editBoxQuery(boxId);
        return;
      case "configure":
        this.openBoxConfig(boxId ?? this.getActiveBox()?.id ?? null);
        return;
      default:
        return;
    }
  }

  openCreateBoxModal(): void {
    const strings = this.strings.box;
    new BoxNameModal(this.deps.context.getApp(), {
      strings: this.strings,
      title: strings.nameModalCreateTitle,
      initialName: "",
      submitLabel: strings.create,
      onSubmit: async (name) => {
        const settings = this.deps.context.getSettings();
        const box = createCardBox(name, settings.boxes);
        await this.persistBoxes(upsertCardBox(settings.boxes, box));
        await this.enterBoxScope(box.id);
      },
    }).open();
  }

  private openRenameBoxModal(boxId: string | null): void {
    const settings = this.deps.context.getSettings();
    const box = findCardBox(settings.boxes, boxId);
    if (box === null) return;
    const strings = this.strings.box;
    new BoxNameModal(this.deps.context.getApp(), {
      strings: this.strings,
      title: strings.nameModalRenameTitle,
      initialName: box.name,
      submitLabel: strings.save,
      onSubmit: async (name) => {
        const current = this.deps.context.getSettings();
        await this.persistBoxes(renameCardBox(current.boxes, box.id, name));
      },
    }).open();
  }

  private duplicateBoxById(boxId: string | null): void {
    if (boxId === null) return;
    const settings = this.deps.context.getSettings();
    void this.persistBoxes(duplicateCardBox(settings.boxes, boxId));
  }

  private openDeleteBoxConfirm(boxId: string | null): void {
    const settings = this.deps.context.getSettings();
    const box = findCardBox(settings.boxes, boxId);
    if (box === null) {
      return;
    }
    const strings = this.strings.box;
    const modal = new CompatConfirmationModal(this.deps.context.getApp());
    modal.setTitle(strings.deleteConfirmTitle);
    modal.setContent(strings.deleteConfirmBody(box.name));
    modal.addButton((button) => {
      button
        .setWarning()
        .setButtonText(strings.deleteConfirm)
        .onClick(async () => {
          const current = this.deps.context.getSettings();
          const scope = this.deps.context.store.getScope();
          if (!this.deps.context.browse && isBoxScope(scope) && scope.boxId === box.id) {
            const result = await this.deps.moveScopeToFolder(current.lastFolderPath);
            if (result.action === "rejected_invalid") {
              // Truthy keeps the dialog open.
              return true;
            }
          }
          const nextBoxes = deleteCardBox(current.boxes, box.id);
          await this.persistBoxes(nextBoxes);
        });
    });
    modal.addCancelButton(strings.cancel);
    modal.open();
  }

  openSaveScopeAsBoxModal(): void {
    const strings = this.strings.box;
    const query = this.currentQuery();
    const group = normalizeGroupSpec(getStreamViewConfig(this.deps.context).group);
    const hitCount = this.collectQueryFiles(query).length;
    new BoxNameModal(this.deps.context.getApp(), {
      strings: this.strings,
      title: strings.saveScopeTitle,
      initialName: this.deriveDefaultBoxNameFromScope(),
      submitLabel: strings.create,
      previewText: strings.hitCountPreview(hitCount),
      onSubmit: async (name) => {
        const settings = this.deps.context.getSettings();
        const box = createCardBox(name, settings.boxes, { query, group });
        await this.persistBoxes(upsertCardBox(settings.boxes, box));
        await this.enterBoxScope(box.id);
      },
    }).open();
  }

  private deriveDefaultBoxNameFromScope(): string {
    const context = this.deps.context;
    return deriveDefaultBoxNameFromBrowseScope({
      folder: scopeDisplayPath(context.store.getScope()),
      tags: getBrowseFilter(context).tags,
    });
  }

  canAddScopeToBox(): boolean {
    return resolveSourceCapabilities(this.deps.context.store.getScope()).supportsBoxRuleSeeding
      && this.deps.context.getSettings().boxes.length > 0;
  }

  appendScopeTargetBoxItems(menu: Menu): void {
    for (const box of this.deps.context.getSettings().boxes) {
      menu.addItem((item) => {
        item
          .setTitle(box.name)
          .setIcon("box")
          .onClick(() => {
            this.addScopeToBox(box.id);
          });
      });
    }
  }

  /** Flat target picker for entry points that cannot host a submenu. */
  openAddScopeToBoxPicker(mouseEvent: unknown): void {
    if (!this.canAddScopeToBox() || !this.deps.isMouseEventLike(mouseEvent)) {
      return;
    }

    const menu = new Menu().setUseNativeMenu(false);
    this.appendScopeTargetBoxItems(menu);
    menu.showAtMouseEvent(mouseEvent);
  }

  appendAddScopeToBoxMenu(menu: Menu): void {
    if (!this.canAddScopeToBox()) {
      return;
    }

    menu.addItem((item) => {
      item.setTitle(this.strings.box.addScopeToBox).setIcon("package-check");
      const submenu = (item as unknown as { setSubmenu?: () => Menu }).setSubmenu?.();
      if (submenu && typeof submenu.addItem === "function") {
        submenu.setUseNativeMenu(false);
        this.appendScopeTargetBoxItems(submenu);
        return;
      }

      item.onClick((event) => {
        this.openAddScopeToBoxPicker(event);
      });
    });
  }

  private addScopeToBox(boxId: string | null): void {
    const settings = this.deps.context.getSettings();
    const box = findCardBox(settings.boxes, boxId);
    if (box === null) {
      return;
    }
    const query = this.currentQuery();
    void this.persistBoxes(upsertCardBox(settings.boxes, addQueryToBox(box, query)));
  }

  openBoxConfig(boxId: string | null): void {
    const settings = this.deps.context.getSettings();
    const box = findCardBox(settings.boxes, boxId);
    if (box === null) {
      return;
    }
    new BoxConfigModal(this.deps.context.getApp(), {
      box,
      visiblePropertyKeys: settings.visiblePropertyKeys,
      strings: this.strings,
      describeMemberPath: (path) => stripCardFileExtension(path.slice(path.lastIndexOf("/") + 1)),
      onResetDraw: () => this.deps.resetDraw?.(box.id) ?? Promise.resolve(),
      getDrawStatus: () => {
        const latest = findCardBox(this.deps.context.getSettings().boxes, box.id);
        const pool = new Set(latest ? this.collectBoxFiles(latest).map(file => file.path) : []);
        return { round: latest?.drawProgress?.round ?? 1, drawn: latest?.drawProgress?.drawnPaths.filter(path => pool.has(path)).length ?? 0, total: pool.size };
      },
      onConfirm: async (nextBox) => {
        const current = this.deps.context.getSettings();
        const live = findCardBox(current.boxes, nextBox.id);
        if (!live) return;
        const updated = mergeBoxConfiguration(box, nextBox, live);
        await this.persistBoxes(upsertCardBox(current.boxes, updated));
      },
    }).open();
  }

  /** Add one or more cards to a box (via context menu / bulk). */
  async addPathsToBox(boxId: string, paths: string[]): Promise<void> {
    const settings = this.deps.context.getSettings();
    const box = findCardBox(settings.boxes, boxId);
    if (box === null || paths.length === 0) {
      return;
    }
    const nextBox = addManualPaths(box, paths);
    await this.persistBoxes(upsertCardBox(settings.boxes, nextBox));
    this.deps.context.notify(this.strings.box.addedToBox(paths.length, box.name));
  }

  openCreateBoxModalWithPaths(paths: string[]): void {
    const strings = this.strings.box;
    new BoxNameModal(this.deps.context.getApp(), {
      strings: this.strings,
      title: strings.nameModalCreateTitle,
      initialName: "",
      submitLabel: strings.create,
      onSubmit: async (name) => {
        const settings = this.deps.context.getSettings();
        const box = createCardBox(name, settings.boxes, { manualPaths: paths });
        await this.persistBoxes(upsertCardBox(settings.boxes, box));
        this.deps.context.notify(strings.addedToBox(paths.length, box.name));
      },
    }).open();
  }

  /** Remove a single card entirely from the active box (manual delete or exclude). */
  async removeMemberFromActiveBox(path: string): Promise<void> {
    const settings = this.deps.context.getSettings();
    const box = this.getActiveBox();
    if (box === null) {
      return;
    }
    const nextBox = removeMemberFromBox(this.deps.context.getApp(), box, path);
    await this.persistBoxes(upsertCardBox(settings.boxes, nextBox));
    this.deps.context.notify(this.strings.box.removedFromBox(box.name));
  }

  appendAddToBoxMenu(menu: Menu, paths: string[]): void {
    if (paths.length === 0) {
      return;
    }
    const strings = this.strings.box;
    const settings = this.deps.context.getSettings();
    menu.addItem((item) => {
      item.setTitle(strings.addToBox).setIcon("box");
      const boxes = settings.boxes ?? [];
      const submenu = (item as unknown as { setSubmenu?: () => Menu }).setSubmenu?.();
      if (submenu && typeof submenu.addItem === "function") {
        submenu.setUseNativeMenu(false);
        for (const summary of boxes) {
          submenu.addItem((sub) => {
            sub.setTitle(summary.name).setIcon("box").onClick(() => {
              void this.addPathsToBox(summary.id, paths);
            });
          });
        }
        if (boxes.length > 0) {
          submenu.addSeparator();
        }
        submenu.addItem((sub) => {
          sub.setTitle(strings.addToNewBox).setIcon("plus").onClick(() => {
            this.openCreateBoxModalWithPaths(paths);
          });
        });
        return;
      }

      // Fallback when submenus are unavailable: create a new box directly.
      item.onClick(() => {
        this.openCreateBoxModalWithPaths(paths);
      });
    });
  }

  getBoxExcludedCount(boxId: string): number {
    return findCardBox(this.deps.context.getSettings().boxes, boxId)?.excludedPaths.length ?? 0;
  }

  async restoreBoxExcluded(boxId: string): Promise<void> {
    const settings = this.deps.context.getSettings();
    const box = findCardBox(settings.boxes, boxId);
    if (box === null) {
      return;
    }

    await this.persistBoxes(upsertCardBox(settings.boxes, restoreExcludedPaths(box)));
  }

  bulkAddToBox(): void {
    const selectedPaths = this.deps
      .getOrderedVisiblePaths()
      .filter((path) => this.deps.getSelectedPaths().has(path));
    if (selectedPaths.length === 0) {
      return;
    }

    const settings = this.deps.context.getSettings();
    if (settings.boxes.length === 0) {
      this.openCreateBoxModalWithPaths(selectedPaths);
      return;
    }

    const strings = this.strings.box;
    const modal = new CompatConfirmationModal(this.deps.context.getApp());
    modal.addClass("mod-scrollable-content");
    modal.setTitle(strings.bulkAddToBoxTitle);
    const group = createModalGroup(modal.contentEl, { compact: true });
    for (const box of settings.boxes) {
      group.addSetting((setting) => {
        setting.setName(box.name).addButton((button) => {
          button.setButtonText(strings.addToBox).onClick(() => {
            void this.addPathsToBox(box.id, selectedPaths);
            modal.close();
          });
        });
      });
    }
    modal.addButton((button) => {
      button
        .setCta()
        .setButtonText(strings.addToNewBox)
        .onClick(() => {
          modal.close();
          this.openCreateBoxModalWithPaths(selectedPaths);
          return true;
        });
    });
    modal.addCancelButton(strings.cancel);
    modal.open();
  }

  async bulkRemoveFromBox(): Promise<void> {
    const settings = this.deps.context.getSettings();
    const box = this.getActiveBox();
    if (box === null) {
      return;
    }

    const selectedPaths = this.deps
      .getOrderedVisiblePaths()
      .filter((path) => this.deps.getSelectedPaths().has(path));
    if (selectedPaths.length === 0) {
      return;
    }

    const nextBox = removeMembersFromBox(this.deps.context.getApp(), box, selectedPaths);
    if (nextBox === box) {
      return;
    }

    await this.persistBoxes(upsertCardBox(settings.boxes, nextBox));
    this.deps.context.notify(this.strings.box.removedFromBoxCount(selectedPaths.length, box.name));
  }
}
