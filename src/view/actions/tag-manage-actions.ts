import { getBrowseFilter, setBrowseFilter } from "../stream-browse-state";
import { rewriteTagIconOverrides } from "../../icon-config";
import { closeIconPickersForTarget } from "../../icon-picker/IconPicker";
import { isPathAtOrBelow } from "../../path-references";
import { navigationSortingEqual, rewriteNavigationTagSorting } from "../../navigation-sorting";
import { rewriteHiddenTagsAfterRename } from "../../navigation-visibility";
import { tagPathIsOrUnder } from "../tag-tree";
import type { UiStrings } from "../../i18n";
import type { PartialPluginSettings } from "../../settings";
import { buildVaultTagCandidates } from "../bulk-metadata";
import { RenameTagModal } from "../modals/RenameTagModal";
import {
  batchRemoveTagsFromFiles,
  batchRenameTagInFiles,
  normalizeTagForFrontmatter,
  type BatchTagMutationSummary,
} from "../note-tag-ops";
import {
  countRenameTargetConflicts,
  rewriteTagReferencesForDelete,
  rewriteTagReferencesForRename,
  scanTagManagementTargets,
  type TagReferenceRewrite,
  type TagReferenceSnapshot,
} from "../tag-management";
import type { ViewContext } from "../view-context";

export interface TagManagementActionsDeps {
  context: ViewContext;
  /** Shared destructive-confirmation modal (wired to `MergeActions`). */
  requestDestructiveConfirmation: (options: {
    title: string;
    message: string;
    confirmButtonText: string;
  }) => Promise<boolean>;
}

/**
 * Vault-wide tag management from the navigation tag menu: rename rewrites the
 * tag subtree across every note plus the plugin-side references (favorites,
 * active tag filter, box rule tag clauses); delete removes them. Impact is
 * scanned and confirmed before anything is written, and every file change goes
 * through the standard `processFrontMatter` / `vault.process` flows so
 * Obsidian's per-file undo keeps working.
 */
export class TagManagementActions {
  constructor(private readonly deps: TagManagementActionsDeps) {}

  private get strings(): UiStrings {
    return this.deps.context.getUiStrings();
  }

  /** Entry point for the nav tag menu's "Rename tag…" item. */
  openRenameTagModal(tag: string): void {
    const app = this.deps.context.getApp();
    const from = normalizeTagForFrontmatter(tag);
    const modal = new RenameTagModal(
      app,
      { strings: this.strings.view.tagRename, from, candidates: buildVaultTagCandidates(app) },
      async (nextTag) => this.submitTagRename(from, nextTag),
    );
    modal.open();
  }

  async submitTagRename(from: string, to: string): Promise<boolean> {
    const strings = this.strings.view.tagManage;
    if (to.length === 0) {
      this.deps.context.notify(this.strings.view.tagRename.invalidTag);
      return false;
    }
    if (from === to) {
      return true;
    }

    const scan = scanTagManagementTargets(this.deps.context.getApp(), from, this.readTagReferences());
    if (!this.scanHasImpact(scan) && !this.deps.context.getSettings().hiddenTagPaths.some((path) => tagPathIsOrUnder(path, from))) {
      this.deps.context.notify(strings.tagNotFound(from));
      return true;
    }

    const merging = countRenameTargetConflicts(this.deps.context.getApp(), from, to) > 0;
    const confirmed = await this.deps.requestDestructiveConfirmation({
      title: strings.renameConfirmTitle,
      message: strings.renameConfirmBody({
        from,
        to,
        noteCount: scan.files.length,
        descendantCount: scan.descendantTags.length,
        boxClauseCount: scan.boxRuleClauseCount,
        favoriteCount: scan.favoriteCount,
        filterCount: scan.filterTagCount,
        merging,
      }),
      confirmButtonText: strings.renameConfirm,
    });
    if (!confirmed) {
      return true;
    }

    const summary = await batchRenameTagInFiles(this.deps.context.getApp(), scan.files, from, to);
    const iconOverrides = this.deps.context.getSettings().iconOverrides ?? {};
    const iconChanged = summary.failed.length === 0 || summary.changed.length > 0;
    if (iconChanged) closeIconPickersForTarget(target => target.kind === "tag" && isPathAtOrBelow(target.ref, from));
    const nextIcons = iconChanged ? rewriteTagIconOverrides(iconOverrides, from, to, summary.failed.length > 0) : iconOverrides;
    const hidden = this.deps.context.getSettings().hiddenTagPaths;
    const hiddenTagPaths = summary.failed.length > 0 && summary.changed.length === 0 ? hidden
      : rewriteHiddenTagsAfterRename(hidden, from, to, summary.failed.length > 0);
    const hiddenChanged = hiddenTagPaths.length !== hidden.length || hiddenTagPaths.some((path, index) => path !== hidden[index]);
    const sorting = this.deps.context.getSettings().navigationSorting;
    const navigationSorting = summary.failed.length > 0 && summary.changed.length === 0 ? sorting
      : rewriteNavigationTagSorting(sorting, from, to, summary.failed.length > 0);
    await this.persistTagReferenceRewrite((refs) => rewriteTagReferencesForRename(refs, from, to), {
      ...(nextIcons !== iconOverrides ? { iconOverrides: nextIcons } : {}),
      ...(hiddenChanged ? { hiddenTagPaths } : {}),
      ...(!navigationSortingEqual(sorting, navigationSorting) ? { navigationSorting } : {}),
    });
    this.notifyTagMutationSummary(
      summary,
      (count) => strings.renamed(from, to, count),
      (count, failed) => strings.renamedPartial(from, to, count, failed),
      (failed) => strings.renameFailed(from, to, failed),
    );
    return true;
  }

  /** Entry point for the nav tag menu's "Delete tag…" item. */
  async requestDeleteTag(tag: string): Promise<void> {
    const strings = this.strings.view.tagManage;
    const target = normalizeTagForFrontmatter(tag);
    const scan = scanTagManagementTargets(this.deps.context.getApp(), target, this.readTagReferences());
    if (!this.scanHasImpact(scan)) {
      this.deps.context.notify(strings.tagNotFound(target));
      return;
    }

    const confirmed = await this.deps.requestDestructiveConfirmation({
      title: strings.deleteConfirmTitle,
      message: strings.deleteConfirmBody({
        tag: target,
        noteCount: scan.files.length,
        descendantCount: scan.descendantTags.length,
        boxClauseCount: scan.boxRuleClauseCount,
        favoriteCount: scan.favoriteCount,
        filterCount: scan.filterTagCount,
      }),
      confirmButtonText: strings.deleteConfirm,
    });
    if (!confirmed) {
      return;
    }

    const summary = await batchRemoveTagsFromFiles(this.deps.context.getApp(), scan.files, [target]);
    if (summary.failed.length === 0) closeIconPickersForTarget(icon => icon.kind === "tag" && isPathAtOrBelow(icon.ref, target));
    const iconOverrides = this.deps.context.getSettings().iconOverrides ?? {};
    const sorting = this.deps.context.getSettings().navigationSorting;
    const nextIcons = summary.failed.length === 0 ? rewriteTagIconOverrides(iconOverrides, target, null) : iconOverrides;
    const navigationSorting = summary.failed.length > 0 ? sorting : rewriteNavigationTagSorting(sorting, target, null);
    await this.persistTagReferenceRewrite((refs) => rewriteTagReferencesForDelete(refs, target),
      { ...(nextIcons !== iconOverrides ? { iconOverrides: nextIcons } : {}),
        ...(!navigationSortingEqual(sorting, navigationSorting) ? { navigationSorting } : {}) });
    this.notifyTagMutationSummary(
      summary,
      (count) => strings.removed(target, count),
      (count, failed) => strings.removedPartial(target, count, failed),
      (failed) => strings.removeFailed(target, failed),
    );
  }

  private readTagReferences(): TagReferenceSnapshot {
    const settings = this.deps.context.getSettings();
    const filter = getBrowseFilter(this.deps.context);
    return {
      favorites: settings.favorites ?? [],
      filterTags: filter.tags,
      filterTree: filter.tree,
      boxes: settings.boxes ?? [],
    };
  }

  private scanHasImpact(scan: ReturnType<typeof scanTagManagementTargets>): boolean {
    return scan.files.length > 0
      || scan.favoriteCount > 0
      || scan.boxRuleClauseCount > 0
      || scan.filterTagCount > 0;
  }

  /** Applies the favorites/filter/box-rule rewrite as one graded settings patch. */
  private async persistTagReferenceRewrite(
    rewrite: (refs: TagReferenceSnapshot) => TagReferenceRewrite,
    extraPatch: PartialPluginSettings = {},
  ): Promise<void> {
    const result = rewrite(this.readTagReferences());
    const patch: PartialPluginSettings = { ...extraPatch };
    if (result.favoritesChanged) patch.favorites = result.favorites;
    if (result.filterChanged) {
      const filter = { tags: result.filterTags, ...(result.filterTree ? { tree: result.filterTree } : {}) };
      if (this.deps.context.browse) await setBrowseFilter(this.deps.context, filter);
      else patch.filter = filter;
    }
    if (result.boxesChanged) patch.boxes = result.boxes;
    if (Object.keys(patch).length === 0) {
      return;
    }
    await this.deps.context.saveSettings(patch);
  }

  private notifyTagMutationSummary(
    summary: BatchTagMutationSummary,
    successMessage: (count: number) => string,
    partialMessage: (count: number, failed: number) => string,
    failureMessage: (failed: number) => string,
  ): void {
    const changedCount = summary.changed.length;
    const failedCount = summary.failed.length;
    if (failedCount === 0) {
      this.deps.context.notify(successMessage(changedCount));
      return;
    }
    if (changedCount === 0) {
      this.deps.context.notify(failureMessage(failedCount));
      return;
    }
    this.deps.context.notify(partialMessage(changedCount, failedCount));
  }
}
