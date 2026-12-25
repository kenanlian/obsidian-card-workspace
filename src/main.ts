import { getStreamUiStrings } from "./view/stream-ui-strings";
import type { StreamCommand } from "./view/stream-panel-model";
import { reconcileBoxDrawMembership } from "./view/card-box-membership";
import { closeAllIconPickers, updateIconPickerSettings } from "./icon-picker/IconPicker";
import { IconReconciler } from "./services/IconReconciler";
import { RuntimeActivity } from "./runtime/activity";
import { resolveRuntimeResourceBudget } from "./runtime/resource-budget";
/*
 * Copyright (c) 2026 kenanlian
 * SPDX-License-Identifier: GPL-3.0-only
 * See LICENSE for the GNU General Public License, version 3.
 */

import { hasPrivateDraftReference } from "./quick-input-attachments";
import { QuickInputAttachmentError } from "./services/QuickInputAttachmentWriter";
import { QuickInputSubmissionCoordinator, validateQuickInputBoxes } from "./services/QuickInputSubmissionCoordinator";
import { NoteCreationService, NoteInputError } from "./services/NoteCreationService";
import { TemplateStorageService } from "./services/TemplateStorageService";
import { TemplateActions } from "./view/actions/template-actions";
import { focusTemplateEditor, focusTemplateNote } from "./input/template-editor";
import { TEMPLATE_CURSOR_MARKER, type QuickInputRequest, type TemplateNoteCursor } from "./note-input";
import { TemplateReferenceReconciler } from "./services/TemplateReferenceReconciler";
import { QUICK_INPUT_VIEW, QuickInputView } from "./input/QuickInputView";
import { createRuntimePlatformServices } from "./runtime/platform-services";
import { resolveRuntimeOpenBehavior } from "./runtime/capabilities";
import type { RuntimeActionResult, RuntimeUnavailable } from "./runtime/platform";
import { QuickInputShortcut } from "./input/QuickInputShortcut";
import type { QuickInputWindowManager } from "./input/QuickInputWindowManager";

import {
  addIcon,
  Component,
  MarkdownView,
  Notice,
  Plugin,
  TAbstractFile,
  TFile,
  TFolder,
  WorkspaceLeaf,
  View,
  debounce,
  getFrontMatterInfo,
  getIconIds,
} from "obsidian";
import { isSupportedImagePath } from "./images/image-source";
import { ThumbnailService } from "./images/ThumbnailService";
import { ThumbnailStore } from "./images/ThumbnailStore";
import { ThumbnailWorker } from "./images/ThumbnailWorker";
import { resolveVaultCacheIdentity } from "./runtime/vault-namespace";
import { EditorView, dropCursor } from "@codemirror/view";
import { Prec } from "@codemirror/state";
import { getUiStrings, resolveUiLanguage, type UiLanguage, type UiStrings } from "./i18n";
import { CardWorkspaceSettingTab } from "./CardWorkspaceSettingTab";
import { EditorDropController } from "./services/EditorDropController";
import { NativeFileDragController } from "./services/NativeFileDragController";
import type { CardFileDragStartPayload } from "./view/types";
import { BoxReconciler } from "./services/BoxReconciler";
import { addManualPaths, findCardBox, upsertCardBox } from "./view/card-boxes";
import { FavoriteReconciler } from "./services/FavoriteReconciler";
import { NavigationWorkspaceReconciler } from "./services/NavigationWorkspaceReconciler";
import { NavigationMetadataCatalog } from "./services/NavigationMetadataCatalog";
import { CardBackgroundReconciler } from "./services/CardBackgroundReconciler";
import { PinnedPathReconciler } from "./services/PinnedPathReconciler";
import { SearchCoordinator, type SearchSnapshotListener } from "./services/SearchCoordinator";
import { TaskIndex } from "./services/TaskIndex";
import { TaskWriteService } from "./services/TaskWriteService";
import { registerTaskEditing, type TaskEditingRegistration } from "./tasks/editor/register";
import { SettingsStore, hasPatchValues } from "./services/SettingsStore";
import { VaultEventBus, type VaultEventListener } from "./services/VaultEventBus";
import { MetadataEventBus, type MetadataEventListener } from "./services/MetadataEventBus";
import type { VaultMutationEvent, VaultMutationEventType } from "./services/vault-events";
import { FOLDER_CARD_VIEW, FolderCardView } from "./view/FolderCardView";
import type {
  SearchIndexObservabilitySnapshot,
  SearchService,
  SearchServiceSnapshot,
} from "./search";
import type { OpenDestination, PartialPluginSettings, PluginSettings } from "./settings";
import type { TaskIndexReader } from "./tasks";
import type { FolderSelectionRequest, FolderSelectionSource, SelectionResult } from "./view/types";
import { resolveCardFileKind } from "./view/file-kind";
import { canOpenFileInObsidian } from "./file-visibility";
import { createFolderScope, type CardScope } from "./view/scope";
import { locationExistsInText, type CardOpenLocation, type LinkCardLocation, type LinkReferenceCardLocation, type SearchSnippetCardLocation } from "./view/link-card-location";
import { resolveSearchSnippetLocation } from "./search";
import { findSearchContextLocation } from "./view/context-preview";
import { resolveSettingsUpdateIntent } from "./view/update-intent";
import { CardWorkspaceTargetPicker } from "./view/modals/CardWorkspaceTargetPicker";
import { maxIntent, type ViewUpdateIntent } from "./view/update-intent";
import { activateDeferredView } from "./view/deferred-view-activation";
import { CARD_BACKGROUND_ICONS, BULK_ADD_TO_BOX_ICON, BULK_ADD_TO_BOX_ICON_SVG, BULK_REMOVE_FROM_BOX_ICON, BULK_REMOVE_FROM_BOX_ICON_SVG, CARD_WORKSPACE_ICON, CARD_WORKSPACE_ICON_SVG, NEW_CARD_STREAM_ICON, NEW_CARD_STREAM_ICON_SVG, PLAIN_FOLDER_ICON, PLAIN_FOLDER_ICON_SVG } from "./icons";

function normalizeFolderScopePath(path: string): string { return path === "/" ? "" : path; }

export default class CardWorkspacePlugin extends Plugin {
  private readonly popoutEvents = new Map<Window, Component>();
  private quickInputSubmissions: QuickInputSubmissionCoordinator | null = null;
  private noteCreationService: NoteCreationService | null = null;
  private workspaceSettingTab: CardWorkspaceSettingTab | null = null;
  private readonly templateStorageService = new TemplateStorageService({
    app: this.app, getSettings: () => this.getSettings(), saveSettings: async (patch) => { await this.saveSettings(patch); await this.flushSettings(); },
    flushVaultEvents: () => this.vaultEventBus.flushPendingEvents(),
    assertWritable: async () => {
      await this.settingsReadyPromise;
      if (this.disposed) throw new Error("Plugin unloaded");
      await this.settingsStore.updateFlat({});
    },
  });
  readonly runtimeActivity = new RuntimeActivity();
  private readonly activityWindows = new Map<Window, () => void>();
  readonly runtimePlatform = createRuntimePlatformServices(() => this.app, window);
  readonly resourceBudget = resolveRuntimeResourceBudget(this.runtimePlatform.device);
  private resolvedCacheIdentity: ReturnType<typeof resolveVaultCacheIdentity> | null = null;
  private get vaultCacheIdentity() { return this.resolvedCacheIdentity ??= resolveVaultCacheIdentity(this.app, this.runtimePlatform.device); }
  private get vaultCacheNamespace(): string { return this.vaultCacheIdentity.namespace; }
  readonly quickInputShortcut = new QuickInputShortcut({
    bridge: () => {
      const result = this.runtimePlatform.quickInputDesktop();
      if (result.outcome === "unavailable") throw new Error("Desktop shortcut unavailable");
      return result.value.shortcuts();
    },
    save: async (accelerator) => { await this.saveSettings({ quickInputGlobalShortcut: accelerator }); await this.flushSettings(); },
    open: () => { void this.openQuickInput(); },
  });
  private mobileQuickInput: import("./input/MobileQuickInput").MobileQuickInput | null = null;
  private mobileQuickInputOpening: Promise<RuntimeActionResult> | null = null;
  private quickInputManager: QuickInputWindowManager | null = null;
  private quickInputInitialization: Promise<QuickInputWindowManager | null> | null = null;
  private readonly templateReferenceReconciler = new TemplateReferenceReconciler({
    getSettings: () => this.getSettings(), saveSettings: (patch) => this.saveSettings(patch),
  });
  private readonly templateCursorWarnings = new WeakMap<TFile, { warned: boolean }>();
  private readonly uiLanguage: UiLanguage = resolveUiLanguage();
  // Seeing the old one-time tip did not mean the user opted out.
  private readonly taskTipKey = "card-workspace.task-dates-tip.dismissed.v1";
  private taskTipDismissed?: boolean;

  getTaskEditingTip() {
    const { enhancedTaskEditing, autoCreatedDate, autoDoneDate } = this.getSettings();
    if (enhancedTaskEditing && autoCreatedDate && autoDoneDate) return undefined;
    if (this.taskTipDismissed === undefined) {
      try {
        this.taskTipDismissed = this.app.loadLocalStorage(this.taskTipKey) === true;
      } catch {
        this.taskTipDismissed = false;
      }
    }
    return this.taskTipDismissed ? undefined : {
      editing: !enhancedTaskEditing, created: !autoCreatedDate, done: !autoDoneDate,
    };
  }

  dismissTaskEditingTip(): void {
    this.taskTipDismissed = true;
    try {
      this.app.saveLocalStorage(this.taskTipKey, true);
    } catch {
      new Notice(this.getUiStrings().mobile.localStorageUnavailable);
    }
    this.withFolderViews(view => {
      this.runDetached(view.applyUpdateIntent("patch", "settings-change"), "Task tip update failed.");
    });
  }

  private readonly settingsStore = new SettingsStore({
    load: () => this.loadData(),
    save: (data) => this.saveData(data),
    local: {
      load: (): unknown => this.app.loadLocalStorage("card-workspace.device-settings.v1"),
      save: (data) => this.app.saveLocalStorage("card-workspace.device-settings.v1", data),
      onError: (error) => { console.warn("[Card Workspace] Device settings unavailable", error); new Notice(this.getUiStrings().mobile.localStorageUnavailable); },
    },
  });
  private thumbnails: { service: ThumbnailService; vault: string } | null = null;
  private readonly scopeHistoryAnchors = new WeakMap<WorkspaceLeaf, Map<string, import("./view/scroll-anchoring").RowAnchor>>();
  getScopeHistoryAnchors(leaf: WorkspaceLeaf) {
    let anchors = this.scopeHistoryAnchors.get(leaf);
    if (!anchors) { anchors = new Map(); this.scopeHistoryAnchors.set(leaf, anchors); }
    return anchors;
  }
  readonly navigationSessionId = `${Date.now()}-${Math.random()}`;
  private selectionRequestSeq = 0;
  private cardOpenSeq = 0;
  private templateOpenDepth = 0;
  private templateNoteFocusAbort: AbortController | null = null;
  private cancelLinkCorrection: (() => void) | null = null;
  private latestHandledRequestId = 0;
  private readonly pendingViewActivations = new Map<Window, Promise<FolderCardView | null>>();
  private readonly targetPickers = new Set<CardWorkspaceTargetPicker>();
  private vaultObserversRegistered = false;
  private metadataObserversRegistered = false;
  private vaultEventListenersRegistered = false;
  private readonly vaultEventBus = new VaultEventBus();
  private readonly metadataEventBus = new MetadataEventBus();
  readonly navigationMetadataCatalog = new NavigationMetadataCatalog({
    getApp: () => this.app, workGate: this.runtimeActivity.background,
  });
  private vaultEventUnsubscribers: Array<() => void> = [];
  private disposed = false; private settingsReadyPromise: Promise<void> = Promise.resolve();
  private layoutReadyTask: Promise<void> = Promise.resolve(); private startupPromise: Promise<void> = Promise.resolve();
  private readonly editorDropController = new EditorDropController({
    app: this.app,
    getSettings: () => this.getSettings(),
    getUiStrings: () => this.getUiStrings(),
  });
  private readonly nativeFileDragController = new NativeFileDragController(() => this.app);
  private readonly searchCoordinator = new SearchCoordinator({
    workGate: this.runtimeActivity.background,
    resourceBudget: this.resourceBudget,
    getVaultNamespace: () => this.vaultCacheNamespace,
    canPersist: () => this.vaultCacheIdentity.persistent,
    getApp: () => this.app,
    getUiStrings: () => this.getUiStrings(),
    getPluginVersion: () => (this.manifest as { version?: string } | undefined)?.version ?? "0.0.0",
  });
  private taskEditing: TaskEditingRegistration | null = null;
  private readonly taskIndex = new TaskIndex(
    this.app,
    this.runtimeActivity.background,
    this.resourceBudget.tasks.readers,
  );
  private readonly taskWriteService = new TaskWriteService(this.app, {
    onLineWritten: (write) => this.taskIndex.applyLineWrite(write),
  });
  private debouncedNavStateRefresh = debounce(
    () => {
      this.withFolderViews((view) => {
        view.refreshNavState();
      });
    },
    250,
    false,
  );
  private readonly boxReconciler = new BoxReconciler({
    getSettings: () => this.getSettings(),
    updateUserData: (patch) => this.settingsStore.updateUserData(patch),
    onUserDataReconciled: () => this.debouncedNavStateRefresh(),
  });
  private readonly favoriteReconciler = new FavoriteReconciler({
    getSettings: () => this.getSettings(),
    updateUserData: (patch) => this.settingsStore.updateUserData(patch),
    onUserDataReconciled: () => this.debouncedNavStateRefresh(),
    getApp: () => this.app,
  });
  private readonly navigationWorkspaceReconciler = new NavigationWorkspaceReconciler({
    workGate: this.runtimeActivity.background,
    getSettings: () => this.getSettings(),
    saveSettings: (patch) => this.saveSettings(patch),
    getApp: () => this.app,
  });
  private readonly iconReconciler = new IconReconciler({ getSettings: () => this.getSettings(), saveSettings: patch => this.saveSettings(patch) });
  private readonly cardBackgroundReconciler = new CardBackgroundReconciler({
    getSettings: () => this.getSettings(),
    saveSettings: patch => this.saveSettings(patch),
  });
  private readonly pinnedPathReconciler = new PinnedPathReconciler({
    getSettings: () => this.getSettings(),
    saveSettings: (patch) => this.saveSettings(patch),
  });

  startCardFileDrag({ event, path }: CardFileDragStartPayload): (() => void) | null {
    return this.runtimePlatform.capabilities.nativeFileDrag ? this.nativeFileDragController.start(event, path) : null;
  }

  /** Bounded on-demand evidence; per-view caches are additive, not process limits. */
  getRuntimeDiagnostics() {
    const views: ReturnType<FolderCardView["getRuntimeDiagnostics"]>[] = [];
    let viewCount = 0, activePreviewReads = 0, previewCacheEntries = 0, diagramBytes = 0, searchSourceBytes = 0, objectUrls = 0;
    this.withFolderViews((view) => {
      const snapshot = view.getRuntimeDiagnostics(); viewCount++;
      activePreviewReads += snapshot.preview.active; previewCacheEntries += snapshot.preview.cacheEntries;
      diagramBytes += snapshot.preview.diagramBytes; searchSourceBytes += snapshot.preview.searchSources.estimatedBytes;
      objectUrls += snapshot.images.objectUrls;
      if (views.length < 16) views.push(snapshot);
    });
    return { device: this.runtimePlatform.device, storage: this.vaultCacheIdentity, settingsStorage: this.settingsStore.getPersistenceDiagnostics(), resourceBudget: this.resourceBudget, activity: this.runtimeActivity.getDiagnostics(),
      search: this.searchCoordinator.getResourceDiagnostics(), thumbnails: this.thumbnails?.service.getDiagnostics() ?? null,
      totals: { viewCount, activePreviewReads, previewCacheEntries, diagramBytes, searchSourceBytes, objectUrls }, views, omittedViews: Math.max(0, viewCount - views.length) };
  }

  getThumbnailService(): { service: ThumbnailService; vault: string } | null {
    if (this.disposed || this.getSettings().cardImageMode === "off") return null;
    if (!this.thumbnails) {
      const vault = this.vaultCacheNamespace;
      const service = new ThumbnailService({
        workGate: this.runtimeActivity.background,
        resourceBudget: this.resourceBudget,
        storage: new ThumbnailStore(vault, this.vaultCacheIdentity.persistent ? undefined : null, this.resourceBudget.thumbnails.diskEntries, this.resourceBudget.thumbnails.diskBytes),
        generator: new ThumbnailWorker(this.resourceBudget.image),
        isCurrent: (fingerprint) => {
          const file = this.app.vault.getAbstractFileByPath(fingerprint.path);
          return file instanceof TFile && file.stat.mtime === fingerprint.mtime && file.stat.size === fingerprint.size;
        },
        read: async (fingerprint) => {
          const file = this.app.vault.getAbstractFileByPath(fingerprint.path);
          if (!(file instanceof TFile) || file.stat.mtime !== fingerprint.mtime || file.stat.size !== fingerprint.size) throw new Error("Image changed");
          return this.app.vault.readBinary(file);
        },
      });
      this.thumbnails = { service, vault };
    }
    return this.thumbnails;
  }

  onload(): void {
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") this.trackActivityWindow(window);
    this.registerVaultEventListeners();
    this.registerCustomIcons();
    this.register(() => this.disposeRuntime());
    this.registerView(FOLDER_CARD_VIEW, (leaf) => new FolderCardView(leaf, this));
    this.addRibbonIcon(CARD_WORKSPACE_ICON, this.getUiStrings().app.ribbonTooltip, () => {
      this.runDetached(this.activateAndEnsureScope(true), "View activation failed.");
    });
    this.workspaceSettingTab = new CardWorkspaceSettingTab(this.app, this);
    this.addSettingTab(this.workspaceSettingTab);
    this.registerHoverLinkSource("card-workspace", {
      display: this.getUiStrings().app.hoverSourceDisplay,
      defaultMod: true,
    });

    this.addCommand({
      id: "open-view",
      name: this.getUiStrings().app.openCardWorkspaceViewCommand,
      callback: () => {
        this.runDetached(this.activateAndEnsureScope(true), "View activation failed.");
      },
    });
    this.registerView(QUICK_INPUT_VIEW, (leaf) => new QuickInputView(leaf, {
      getTitle: () => this.getUiStrings().noteInput.quickInput,
      discard: (view) => this.app.workspace.onLayoutReady(() => { view.leaf.detach(); }),
    }));
    const templateActions = new TemplateActions({
      app: this.app, getSettings: () => this.getSettings(),
      saveSettings: async (patch) => { await this.saveSettings(patch); await this.flushSettings(); },
      openNote: (path, selectTitle) => this.openTemplateEditor(path, selectTitle),
      runOperation: (work) => this.runTemplateOperation(work),
      notify: (message) => { if (!this.disposed) new Notice(message); }, getStrings: () => this.getUiStrings(),
    });
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!this.disposed && file instanceof TFile) templateActions.appendFileMenu(menu, file);
    }));
    this.registerEvent(this.app.workspace.on("quit", () => this.disposeRuntime()));
    this.registerEvent(this.app.workspace.on("window-close", (_workspaceWindow, win) => {
      this.popoutEvents.get(win)?.unload(); this.popoutEvents.delete(win);
      this.activityWindows.get(win)?.(); this.activityWindows.delete(win);
    }));
    this.registerDomEvent(window, "unload", () => this.disposeRuntime());
    if (this.runtimePlatform.capabilities.quickInput) this.addCommand({ id: "quick-input", name: this.getUiStrings().noteInput.quickInputCommand,
      callback: () => { void this.openQuickInput(typeof activeWindow !== "undefined" ? activeWindow : window); } });
    for (const command of ["draw", "draw-next"] as const) this.addCommand({
      id: command === "draw" ? "toggle-box-draw" : "next-box-draw",
      name: command === "draw" ? this.getUiStrings().box.drawToggleCommand : this.getUiStrings().box.drawNextCommand,
      checkCallback: checking => {
        const view = this.app.workspace.getActiveViewOfType(FolderCardView);
        const available = view && (this.runtimePlatform.device !== "desktop" || view.hasCurrentStream()) && (command === "draw" ? view.modules.boxDraw.available : view.modules.boxDraw.canNext);
        if (!available) return false;
        if (!checking) view.modules.boxActions.handleBoxCommand({ command });
        return true;
      },
    });
    this.registerSearchCommands();
    this.registerStreamCommands();
    this.taskEditing = registerTaskEditing({
      app: this.app,
      device: this.runtimePlatform.device,
      registerEditorExtension: (extension) => this.registerEditorExtension(extension),
      addCommand: (command) => this.addCommand(command),
      register: (cleanup) => this.register(cleanup),
      getSettings: () => this.settingsStore.getFlat(),
      getStrings: () => this.getUiStrings(),
    });
    this.registerEvent(this.app.workspace.on("layout-change", () => this.runtimeActivity.refresh()));
    if (this.runtimePlatform.capabilities.editorDrop && typeof document !== "undefined") {
      this.registerDomEvent(document, "dragstart", (event) => this.editorDropController.handleDragStart(event));
    }
    this.registerEvent(this.app.workspace.on("window-open", (_workspaceWindow, win) => {
      this.trackActivityWindow(win);
      this.popoutEvents.get(win)?.unload();
      const events = new Component(); events.load();
      if (this.runtimePlatform.capabilities.editorDrop) events.registerDomEvent(win.document, "dragstart", (event) => this.editorDropController.handleDragStart(event));
      this.popoutEvents.set(win, events);
    }));
    if (this.runtimePlatform.capabilities.editorDrop) this.registerEditorExtension([
      dropCursor(),
      Prec.highest(EditorView.domEventHandlers({
        dragover: (event) => this.editorDropController.handleDragOver(event),
        drop: (event, view) => this.editorDropController.handleDomDrop(event, view),
      })),
    ]);
    // Older drafts exported session-only image URLs in their clipboard data.
    // Reject those links before a file-backed editor persists a broken embed.
    this.registerEvent(this.app.workspace.on("editor-paste", (event, _editor, info) => {
      const data = event.clipboardData;
      if (event.defaultPrevented || !info.file || !data) return;
      if (["text/plain", "text/markdown", "text/html"].some(type => hasPrivateDraftReference(data.getData(type)))) {
        event.preventDefault();
        new Notice(this.getUiStrings().noteInput.unresolvedDraftAttachment);
      }
    }));
    this.registerEvent(
      this.app.workspace.on("editor-drop", (event, editor, info) => {
        if (!this.runtimePlatform.capabilities.editorDrop || event.defaultPrevented) return;
        if (this.editorDropController.handleWorkspaceEditorDrop(event, editor, info)) event.preventDefault();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("editor-change", (editor, info) => {
        this.editorDropController.handleEditorChange(editor, info);
      }),
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        this.editorDropController.handleActiveLeafChange(leaf);
        this.withFolderViews(view => { if (view.leaf !== leaf) view.modules?.iconActions?.close(); });
      }),
    );
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        this.editorDropController.handleTargetChange();
        this.syncSelection(file instanceof TFile ? file.path : null);
      }),
    );

    this.settingsReadyPromise = this.loadSettings();
    this.startupPromise = this.settingsReadyPromise.catch((error: unknown) =>
      console.error("[Card Workspace] Plugin load failed.", error));
    this.app.workspace.onLayoutReady(() => {
      this.layoutReadyTask = this.runLayoutReadyStartup().catch((error: unknown) =>
        { if (!this.disposed) console.error("[Card Workspace] Plugin startup failed.", error); });
      this.startupPromise = this.layoutReadyTask;
    });
  }
  private async runLayoutReadyStartup(): Promise<void> {
    await this.settingsReadyPromise;
    if (this.disposed) return;
    // Includes deferred restored views: tokens are runtime-only, never revive drafts.
    for (const leaf of this.app.workspace.getLeavesOfType(QUICK_INPUT_VIEW)) {
      leaf.detach();
    }
    if (this.runtimePlatform.capabilities.globalShortcut) await this.quickInputShortcut.start(this.getSettings().quickInputGlobalShortcut);
    if (this.disposed) return;
    this.app.workspace.iterateAllLeaves?.((leaf) => {
      if (leaf.view.getViewType() !== QUICK_INPUT_VIEW) {
        const win = leaf.view.containerEl?.ownerDocument?.defaultView;
        if (win) this.trackActivityWindow(win);
      }
    });
    this.registerVaultObservers(); this.registerMetadataObservers();
    this.syncSelection(this.app.workspace.getActiveFile()?.path ?? null);
    // Session restore never creates a leaf: it only reloads a view the user left open.
    await this.activateAndEnsureScope(false);
    if (this.disposed) return;
    this.navigationMetadataCatalog.start();
    this.runDetached(this.navigationWorkspaceReconciler.reconcileInitial(),
      "Initial navigation reconciliation failed.");
    await this.searchCoordinator.initialize(); if (this.disposed) return;
    this.searchCoordinator.flushDeferredStartupWork();
  }

  private trackActivityWindow(win: Window): void {
    if (!this.activityWindows.has(win) && typeof win.document?.addEventListener === "function") {
      this.activityWindows.set(win, this.runtimeActivity.trackDocument(win.document));
    }
  }

  private registerCustomIcons(): void {
    addIcon(CARD_WORKSPACE_ICON, CARD_WORKSPACE_ICON_SVG);
    addIcon(PLAIN_FOLDER_ICON, PLAIN_FOLDER_ICON_SVG);
    addIcon(BULK_ADD_TO_BOX_ICON, BULK_ADD_TO_BOX_ICON_SVG);
    addIcon(BULK_REMOVE_FROM_BOX_ICON, BULK_REMOVE_FROM_BOX_ICON_SVG);
    for (const { id, svg } of CARD_BACKGROUND_ICONS) addIcon(id, svg);
    if (this.runtimePlatform.device === "desktop" && !getIconIds().some(id => id === NEW_CARD_STREAM_ICON || id === `lucide-${NEW_CARD_STREAM_ICON}`)) {
      addIcon(NEW_CARD_STREAM_ICON, NEW_CARD_STREAM_ICON_SVG);
    }
  }

  onunload(): void {
    closeAllIconPickers();
    this.disposeRuntime(); this.runDetached(
      this.settingsStore.flushPendingWrites(), "Settings flush failed.");
  }

  private disposeRuntime(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const picker of this.targetPickers) picker.close();
    this.targetPickers.clear();
    this.runtimeActivity.dispose(); this.activityWindows.clear();
    this.popoutEvents.forEach((events) => events.unload()); this.popoutEvents.clear();
    this.quickInputShortcut.dispose();
    this.quickInputManager?.dispose();
    this.app.workspace.getLeavesOfType(QUICK_INPUT_VIEW).forEach((leaf) => leaf.detach());
    this.quickInputManager = null;
    this.quickInputInitialization = null;
    this.noteCreationService = null;
    this.templateNoteFocusAbort?.abort();
    this.templateNoteFocusAbort = null;
    this.workspaceSettingTab = null;
    this.mobileQuickInput?.dispose(); this.mobileQuickInput = null;
    this.editorDropController.dispose();
    this.nativeFileDragController.dispose();
    this.cancelLinkCorrection?.();
    this.cancelLinkCorrection = null;
    this.vaultEventBus.dispose();
    this.metadataEventBus.dispose();
    this.taskIndex.dispose();
    this.navigationMetadataCatalog.dispose();
    const navStateRefresh = this.debouncedNavStateRefresh as (() => void) & {
      cancel?: () => void;
    };
    navStateRefresh.cancel?.();
    this.favoriteReconciler.dispose();
    this.navigationWorkspaceReconciler.dispose();
    for (const unsubscribe of this.vaultEventUnsubscribers) {
      unsubscribe();
    }
    this.vaultEventUnsubscribers = [];
    this.vaultEventListenersRegistered = false;
    this.searchCoordinator.dispose();
    this.thumbnails?.service.dispose();
    this.thumbnails = null;
    this.withFolderViews((view) => {
      view.cleanupLifecycle();
    });
  }
  private runDetached(work: Promise<unknown>, detail: string): void {
    void work.catch((error: unknown) =>
      { if (!this.disposed) console.warn(`[Card Workspace] ${detail}`, error); });
  }

  private getNoteCreationService(): NoteCreationService {
    return this.noteCreationService ??= new NoteCreationService(this.app, (request) => validateQuickInputBoxes(this.getSettings(), request));
  }

  async createNoteInFolder(folderPath: string, tags: string[] = [], properties: Record<string, string | number | boolean> = {}, boxId?: string): Promise<void> {
    if (boxId !== undefined && !findCardBox(this.getSettings().boxes, boxId)) throw new NoteInputError("missing-box");
    const result = await this.getNoteCreationService().createScopeNote({
      folderPath: normalizeFolderScopePath(folderPath), tags: [...tags], properties: { ...properties },
      baseName: this.getUiStrings().app.untitledNoteBaseName,
      emptyTags: this.getSettings().newNoteTemplate === "tags-frontmatter",
    });
    if (this.disposed) return;
    if (boxId !== undefined) {
      const settings = this.getSettings();
      const box = findCardBox(settings.boxes, boxId);
      if (!box) throw new NoteInputError("missing-box");
      await this.saveSettings({ boxes: upsertCardBox(settings.boxes, addManualPaths(box, [result.file.path])) });
    }
    if (!this.disposed) await this.openNoteFromCard(result.file.path, "new-tab");
  }

  async createNoteFromTemplate(id: string): Promise<void> {
    const template = this.getSettings().noteTemplates.find((entry) => entry.id === id);
    if (!template) { new Notice(this.getUiStrings().noteInput.templateNotFound); return; }
    this.templateNoteFocusAbort?.abort();
    const controller = new AbortController();
    this.templateNoteFocusAbort = controller;
    const openSeq = this.cardOpenSeq;
    const doc = this.app.workspace.getActiveViewOfType(View)?.containerEl?.ownerDocument ?? window.document;
    const cancel = () => controller.abort();
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "input"] as const;
    for (const event of events) doc?.addEventListener(event, cancel, true);
    const leafChange = this.app.workspace.on("active-leaf-change", cancel);
    let watchingLeaf = true;
    const stopWatchingLeaf = () => {
      if (watchingLeaf) this.app.workspace.offref?.(leafChange);
      watchingLeaf = false;
    };
    const cleanup = () => {
      stopWatchingLeaf();
      for (const event of events) doc?.removeEventListener(event, cancel, true);
    };
    controller.signal.addEventListener("abort", cleanup, { once: true });
    try {
      const result = await this.getNoteCreationService().createTemplateNote({ ...template }, new Date());
      if (this.disposed || controller.signal.aborted || openSeq !== this.cardOpenSeq) return;
      stopWatchingLeaf(); // Opening our own target is an intentional leaf change.
      await this.openTemplateNoteFile(result.file.path, result.cursor, controller.signal);
    } catch (error) { new Notice(this.getUiStrings().noteInput.createFailed(this.describeNoteInputError(error))); }
    finally {
      controller.abort();
      cleanup();
      if (this.templateNoteFocusAbort === controller) this.templateNoteFocusAbort = null;
    }
  }

  async openTemplateNoteFile(path: string, cursor?: TemplateNoteCursor, signal?: AbortSignal): Promise<void> {
    this.templateOpenDepth += 1;
    try {
      const opening = this.openNoteFromCard(path, "new-tab");
      const openSeq = this.cardOpenSeq;
      await opening;
      if (!cursor || !signal || signal.aborted || this.disposed || openSeq !== this.cardOpenSeq) return;
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      const current = () => !this.disposed && openSeq === this.cardOpenSeq
        && this.app.workspace.getActiveViewOfType(MarkdownView) === view && view?.file?.path === path;
      if (view && current()) await focusTemplateNote(view, cursor, current, signal);
    }
    finally { this.templateOpenDepth -= 1; }
  }

  async openTemplateEditor(path: string, selectTitle = false): Promise<void> {
    await this.openTemplateNoteFile(path);
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || view.file?.path !== path || this.disposed) return;
    await view.leaf.setViewState({ ...view.leaf.getViewState(), state: { ...view.getState(), mode: "source" } });
    if (this.disposed || this.app.workspace.getActiveViewOfType(MarkdownView) !== view || view.file?.path !== path) return;
    focusTemplateEditor(view, selectTitle, () => !this.disposed && this.app.workspace.getActiveViewOfType(MarkdownView) === view && view.file?.path === path);
  }

  runTemplateOperation(work: () => Promise<boolean>): Promise<boolean> { return this.templateStorageService.runExclusive(work); }
  changeTemplateStorageFolder(path: string): Promise<void> { return this.templateStorageService.changeFolder(path); }

  private describeNoteInputError(error: unknown): string {
    const strings = this.getUiStrings().noteInput;
    if (error instanceof QuickInputAttachmentError) return strings.partialAttachmentSave(error.paths, this.describeNoteInputError(error.reason));
    if (error instanceof NoteInputError) {
      switch (error.code) {
        case "missing-template-folder": return strings.targetFolderRequired;
        case "missing-folder": case "invalid-folder": return strings.targetFolderNotFound;
        case "missing-template": case "invalid-template": return strings.templateNotFound;
        case "target-conflict": return strings.targetConflict;
        case "invalid-filename": return strings.invalidFilename;
        case "unedited-template-title": return strings.editTitleRequired;
        case "invalid-config": case "empty-input": return strings.invalidQuickInputConfig;
        case "target-changed": return strings.targetChanged;
        case "unresolved-draft-attachment": return strings.unresolvedDraftAttachment;
        case "pending-save-unavailable": return strings.pendingSaveUnavailable;
        case "moment-unavailable": case "invalid-date": return strings.dateFormatUnavailable;
        case "target-missing": return strings.targetNoteMissing;
        case "target-mode-changed": return strings.targetModeChanged;
        case "missing-box": return strings.missingBox;
      }
    }
    return error instanceof Error ? error.message : String(error);
  }

  appendMobileInsertMenu(menu: import("obsidian").Menu, path: string): void {
    if (this.runtimePlatform.device !== "desktop") this.editorDropController.appendMobileMenu(menu, path);
  }

  private submitQuickInput(request: QuickInputRequest) {
    this.quickInputSubmissions ??= new QuickInputSubmissionCoordinator({
      notes: this.getNoteCreationService(), getSettings: () => this.getSettings(),
      saveSettings: async (patch) => { await this.saveSettings(patch); await this.flushSettings(); },
    });
    return this.quickInputSubmissions.submit(request);
  }

  async openQuickInput(win?: Window): Promise<RuntimeActionResult> {
    if (this.runtimePlatform.quickInputPresentation === "modal") {
      await this.settingsReadyPromise;
      if (this.disposed) return { outcome: "unavailable", reason: "host" };
      if (this.mobileQuickInput?.isDraftOpen()) { this.mobileQuickInput.focusDraft(); return { outcome: "ok", value: undefined }; }
      if (this.mobileQuickInputOpening) return this.mobileQuickInputOpening;
      this.mobileQuickInputOpening = import("./input/MobileQuickInput").then(({ MobileQuickInput }) => {
        if (this.disposed) return { outcome: "unavailable", reason: "host" } as const;
        this.mobileQuickInput = new MobileQuickInput({ app: this.app, phone: this.runtimePlatform.device === "phone",
          getSettings: () => this.getSettings(), getStrings: () => this.getUiStrings(), notify: message => { new Notice(message); },
          describeError: error => this.describeNoteInputError(error),
          submit: request => this.submitQuickInput(request),
          release: id => this.quickInputSubmissions?.release(id),
        });
        this.mobileQuickInput.open(); return { outcome: "ok", value: undefined } as const;
      }).finally(() => { this.mobileQuickInputOpening = null; });
      return this.mobileQuickInputOpening;
    }
    const desktop = this.runtimePlatform.quickInputDesktop();
    if (desktop.outcome === "unavailable") return desktop;
    await this.settingsReadyPromise;
    if (this.disposed || win?.closed) return { outcome: "unavailable", reason: "host" };
    if (!this.quickInputInitialization) {
      this.quickInputInitialization = import("./input/QuickInputWindowManager").then(({ QuickInputWindowManager }) => {
        if (this.disposed) return null;
        this.quickInputManager = new QuickInputWindowManager({
          app: this.app, desktop: desktop.value, getSettings: () => this.getSettings(), getStrings: () => this.getUiStrings().noteInput,
          submit: request => this.submitQuickInput(request),
          release: id => this.quickInputSubmissions?.release(id),
          describeError: (error) => this.describeNoteInputError(error),
          notify: (message) => { new Notice(message); },
        });
        return this.quickInputManager;
      }).catch((error: unknown) => {
        this.quickInputInitialization = null;
        if (!this.disposed) new Notice(this.getUiStrings().noteInput.openQuickInputFailed);
        console.warn("[Card Workspace] Quick input initialization failed.", error);
        return null;
      });
    }
    const manager = await this.quickInputInitialization;
    if (!this.disposed && !win?.closed && manager) {
      return await manager.open(win);
    }
    return { outcome: "unavailable", reason: "host" };
  }

  async openNoteFromCard(path: string, destination?: OpenDestination, location?: CardOpenLocation): Promise<void | RuntimeUnavailable> {
    if (destination === "new-window" && !this.runtimePlatform.capabilities.newWindow) return { outcome: "unavailable", reason: "platform" };
    const drawer = this.app.workspace.leftSplit;
    const fromMobileSidebar = this.runtimePlatform.device !== "desktop"
      && this.app.workspace.getActiveViewOfType(FolderCardView)?.leaf.getRoot() === drawer;
    const openSeq = ++this.cardOpenSeq;
    this.cancelLinkCorrection?.();
    this.cancelLinkCorrection = null;
    const target = this.app.vault.getAbstractFileByPath(path);
    if (!(target instanceof TFile)) {
      return;
    }

    if (!canOpenFileInObsidian(this.app, target)) {
      const result = await this.runtimePlatform.openExternal(target.path, this.getUiStrings().desktopShell);
      if (!result.ok) new Notice(result.error ?? this.getUiStrings().desktopShell.unavailable);
      return;
    }
    const leaf = await this.resolveOpenDestinationLeaf(destination);
    if (!leaf || openSeq !== this.cardOpenSeq) {
      if (!leaf && destination === "new-window") return { outcome: "unavailable", reason: "host" };
      return;
    }

    let requestedJump = location && "kind" in location
      ? location : this.getSettings().locateLinkCardOnOpen ? location : undefined;
    // Observe input across openFile too: file-open can synchronously re-point
    // the originating links view and replace its cards before opening settles.
    let inputDuringOpen = false;
    const markInput = (): void => { inputDuringOpen = true; };
    const inputEvents = ["pointerdown", "keydown", "wheel", "touchstart", "input"] as const;
    const inputTarget = leaf.view?.containerEl?.ownerDocument ?? leaf.view?.containerEl;
    const snippetJump = requestedJump && "kind" in requestedJump ? requestedJump : null;
    const leafChange = snippetJump ? this.app.workspace.on("active-leaf-change", (active) => {
      if (active !== leaf) inputDuringOpen = true;
    }) : null;
    if (snippetJump) {
      for (const event of inputEvents) inputTarget?.addEventListener(event, markInput, { capture: true, passive: true });
      requestedJump = { ...snippetJump, isCurrent: () => !inputDuringOpen && snippetJump.isCurrent?.() !== false };
    }
    try {
      await leaf.openFile(target, { active: true });
      if (openSeq !== this.cardOpenSeq || this.disposed) return;
      const jump = requestedJump && "query" in requestedJump
        ? leaf.view instanceof MarkdownView
          ? findSearchContextLocation(leaf.view.getViewData(), requestedJump.query)
          : null
        : requestedJump;
      if (jump && this.isCardOpenLeafActive(leaf)) {
        const positioned = "kind" in jump && jump.kind === "search-snippet"
          ? await this.positionSearchSnippet(leaf, target, jump, openSeq)
          : "kind" in jump && jump.kind === "link-reference"
            ? this.positionLinkReference(leaf, target, jump) : this.positionLinkCard(leaf, target, jump);
        if (positioned && openSeq === this.cardOpenSeq && !this.disposed) {
          this.scheduleLinkCorrection(leaf, target, jump, openSeq);
        }
      }
      if (openSeq === this.cardOpenSeq && !this.disposed) {
        this.syncSelection(target.path);
        if (fromMobileSidebar && this.isCardOpenLeafActive(leaf)
          && leaf.getRoot() === this.app.workspace.rootSplit && !drawer.collapsed
          && this.app.workspace.getLeavesOfType(FOLDER_CARD_VIEW).some(item => item.getRoot() === drawer)) drawer.collapse();
      }
    } finally {
      if (snippetJump) for (const event of inputEvents) inputTarget?.removeEventListener(event, markInput, { capture: true });
      if (leafChange) this.app.workspace.offref?.(leafChange);
    }
  }

  private positionLinkReference(leaf: WorkspaceLeaf, file: TFile, request: LinkReferenceCardLocation): boolean {
    if (!request.isCurrent()) return false;
    const view = leaf.view;
    const location = request.location;
    if (view instanceof MarkdownView && location.ch !== undefined && location.expectedText
      && !view.getViewData().split(/\r?\n/)[location.line]?.startsWith(location.expectedText, location.ch)) return false;
    return this.positionLinkCard(leaf, file, location);
  }

  private isCardOpenLeafActive(leaf: WorkspaceLeaf): boolean {
    const activeView = this.app.workspace.getActiveViewOfType(View);
    return !activeView || activeView === leaf.view;
  }

  private positionLinkCard(leaf: WorkspaceLeaf, file: TFile, location: LinkCardLocation): boolean {
    const view = leaf.view;
    if (!(view instanceof MarkdownView) || view.file?.path !== file.path
      || !locationExistsInText(view.getViewData(), location)) return false;
    if (view.getMode() === "source") {
      const pos = { line: location.line, ch: location.ch ?? 0 };
      view.editor.setCursor(pos);
      view.editor.scrollIntoView({ from: pos, to: pos }, true);
    } else {
      view.setEphemeralState({ line: location.line });
    }
    return true;
  }

  private async positionSearchSnippet(
    leaf: WorkspaceLeaf, file: TFile, location: SearchSnippetCardLocation, openSeq: number,
  ): Promise<boolean> {
    const view = leaf.view;
    if (!(view instanceof MarkdownView) || view.file?.path !== file.path
      || this.app.vault.getAbstractFileByPath(file.path) !== file || location.isCurrent?.() === false) return false;
    const source = view.getViewData();
    let userInput = false;
    const markInput = (): void => { userInput = true; };
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "input"] as const;
    for (const event of events) view.containerEl?.addEventListener(event, markInput, { capture: true, passive: true });
    const leafChange = this.app.workspace.on("active-leaf-change", (active) => { if (active !== leaf) userInput = true; });
    const isCurrent = (): boolean => !this.disposed && !userInput && openSeq === this.cardOpenSeq
      && location.isCurrent?.() !== false && view.file?.path === file.path && leaf.view === view
      && this.app.vault.getAbstractFileByPath(file.path) === file
      && this.isCardOpenLeafActive(leaf)
      && view.getViewData() === source;
    try {
      const resolved = await resolveSearchSnippetLocation(source, location.snippet, isCurrent);
      if (!resolved || !isCurrent()) return false;
      if (view.getMode() === "source") {
        view.editor.setSelection(resolved.from, resolved.to);
        view.editor.scrollIntoView(resolved, true);
      } else {
        view.setEphemeralState({ line: resolved.from.line });
      }
      return true;
    } finally {
      for (const event of events) view.containerEl?.removeEventListener(event, markInput, { capture: true });
      this.app.workspace.offref?.(leafChange);
    }
  }

  private scheduleLinkCorrection(
    leaf: WorkspaceLeaf, file: TFile, location: LinkCardLocation | SearchSnippetCardLocation | LinkReferenceCardLocation, openSeq: number,
  ): void {
    let userInput = false;
    const target = leaf.view.containerEl;
    const markInput = (): void => { userInput = true; };
    const inputEvents = ["pointerdown", "keydown", "wheel", "touchstart", "input"] as const;
    for (const event of inputEvents) target?.addEventListener(event, markInput, { capture: true, passive: true });
    const leafChange = this.app.workspace.on("active-leaf-change", (active) => {
      if (active !== leaf) userInput = true;
    });
    const timerWindow = target?.ownerDocument?.defaultView ?? window;
    const timer = timerWindow.setTimeout(() => {
      cleanup();
      if (this.disposed || userInput || openSeq !== this.cardOpenSeq
        || (!("kind" in location) && !this.getSettings().locateLinkCardOnOpen)
        || !this.isCardOpenLeafActive(leaf)) return;
      if ("kind" in location && location.kind === "search-snippet") void this.positionSearchSnippet(leaf, file, location, openSeq);
      else if ("kind" in location && location.kind === "link-reference") this.positionLinkReference(leaf, file, location);
      else this.positionLinkCard(leaf, file, location);
    }, 400);
    const cleanup = (): void => {
      timerWindow.clearTimeout(timer);
      for (const event of inputEvents) target?.removeEventListener(event, markInput, { capture: true });
      this.app.workspace.offref?.(leafChange);
      if (this.cancelLinkCorrection === cleanup) this.cancelLinkCorrection = null;
    };
    this.cancelLinkCorrection = cleanup;
  }

  private async resolveOpenDestinationLeaf(destination?: OpenDestination): Promise<WorkspaceLeaf | null> {
    if (destination === undefined) {
      return this.resolveDefaultCardOpenLeaf();
    }

    if (destination === "current-area") {
      return this.resolveTargetLeaf();
    }

    if (destination === "new-tab") {
      return this.app.workspace.getLeaf(true);
    }

    if (destination === "split-right") {
      const existingTargetLeaf = this.findExistingRootEditorLeaf();
      if (existingTargetLeaf) {
        return this.app.workspace.createLeafBySplit(existingTargetLeaf, "vertical");
      }

      return this.app.workspace.getLeaf(true);
    }

    const result = await this.runtimePlatform.openWindow();
    if (result.outcome === "unavailable") {
      new Notice(this.getUiStrings().app.openInNewWindowDesktopOnly);
      return null;
    }
    return result.value;
  }

  private async resolveDefaultCardOpenLeaf(): Promise<WorkspaceLeaf | null> {
    const defaultCardOpenBehavior = resolveRuntimeOpenBehavior(this.getSettings().defaultCardOpenBehavior, this.runtimePlatform.capabilities);
    if (defaultCardOpenBehavior !== "smart") {
      return this.resolveOpenDestinationLeaf(defaultCardOpenBehavior);
    }

    return this.resolveSmartDefaultCardOpenLeaf();
  }

  private resolveSmartDefaultCardOpenLeaf(): WorkspaceLeaf {
    const currentMainEditorLeaf = this.findCurrentMainEditorLeaf();
    if (!currentMainEditorLeaf) {
      return this.app.workspace.getLeaf(true);
    }

    return this.isLeafPinned(currentMainEditorLeaf)
      ? this.app.workspace.getLeaf(true)
      : currentMainEditorLeaf;
  }

  private findCurrentMainEditorLeaf(): WorkspaceLeaf | null {
    const rootSplit = this.app.workspace.rootSplit;
    const recentRootLeaf = this.app.workspace.getMostRecentLeaf(rootSplit);
    if (recentRootLeaf && this.isFileCapableRootLeaf(recentRootLeaf, rootSplit)) {
      return recentRootLeaf;
    }

    const activeRootMarkdownLeaf = this.findActiveRootMarkdownLeaf();
    if (activeRootMarkdownLeaf) {
      return activeRootMarkdownLeaf;
    }

    const existingMarkdown = this.app.workspace.getLeavesOfType("markdown");
    const rootMarkdownLeaf = existingMarkdown.find((leaf) => leaf.getRoot() === rootSplit);
    return rootMarkdownLeaf ?? null;
  }

  private isFileCapableRootLeaf(leaf: WorkspaceLeaf, rootSplit: unknown): boolean {
    const viewType = leaf.getViewState()?.type;
    return leaf.getRoot() === rootSplit && typeof viewType === "string" && viewType !== "empty";
  }

  private findActiveRootMarkdownLeaf(): WorkspaceLeaf | null {
    const rootSplit = this.app.workspace.rootSplit;
    const activeLeaf = this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf;
    if (!activeLeaf || activeLeaf.getRoot() !== rootSplit) {
      return null;
    }

    return activeLeaf;
  }

  private isLeafPinned(leaf: WorkspaceLeaf): boolean {
    const pinnedState = (leaf as WorkspaceLeaf & {
      getViewState?: () => { pinned?: boolean };
      pinned?: boolean;
    }).getViewState?.()?.pinned;
    if (typeof pinnedState === "boolean") {
      return pinnedState;
    }

    return (leaf as WorkspaceLeaf & { pinned?: boolean }).pinned === true;
  }

  async selectFolderByPath(path: string, source: FolderSelectionSource): Promise<void> {
    const originWindow = this.activeWorkspaceWindow();
    await this.settingsReadyPromise;
    if (this.disposed) return;
    const normalizedPath = normalizeFolderScopePath(path);
    const folder = normalizedPath === ""
      ? this.app.vault.getRoot()
      : this.app.vault.getAbstractFileByPath(normalizedPath);
    if (!(folder instanceof TFolder)) {
      return;
    }
    await this.selectFolder(folder, source, originWindow);
  }


  private async selectFolder(
    folder: TFolder,
    source: FolderSelectionSource,
    originWindow: Window,
  ): Promise<void> {
    const request = this.createSelectionRequest(createFolderScope(folder.path, this.getSettings().includeSubfolders), source);
    const primaryView = await this.activateView(true, originWindow);
    if (!primaryView || this.disposed) return;
    if (request.requestId !== this.latestHandledRequestId) {
      return;
    }
    if (this.runtimePlatform.device === "desktop") await this.handleSelectionResult(primaryView, request);
    else await this.dispatchSelectionRequest(request);
  }

  /** Views may be restored synchronously while onload is still installing settings. */
  async waitForSettingsReady(): Promise<void> {
    // A host may construct a registered view before onload assigns the promise.
    await Promise.resolve();
    await this.settingsReadyPromise;
  }

  getSettings(): PluginSettings {
    return this.settingsStore.getFlat();
  }

  getUiLanguage(): UiLanguage {
    return this.uiLanguage;
  }

  getUiStrings(): UiStrings {
    return getUiStrings(this.uiLanguage);
  }

  getSearchService(): SearchService | null {
    return this.searchCoordinator.getService();
  }

  getTaskIndex(): TaskIndexReader {
    return this.taskIndex;
  }

  getTaskWriteService(): TaskWriteService {
    return this.taskWriteService;
  }

  rebuildSearchIndex(): void {
    this.runDetached(this.searchCoordinator.rebuildManually("Manual rebuild requested from the card toolbar."), "Search rebuild failed.");
  }

  getSearchSnapshot(): SearchServiceSnapshot | null {
    return this.searchCoordinator.getSnapshot();
  }

  getSearchIndexObservabilitySnapshot(): SearchIndexObservabilitySnapshot | null {
    return this.searchCoordinator.getObservabilitySnapshot();
  }

  subscribeSearchSnapshots(listener: SearchSnapshotListener): () => void {
    return this.searchCoordinator.subscribe(listener);
  }

  subscribeVaultEvents(listener: VaultEventListener): () => void {
    return this.vaultEventBus.subscribe(listener);
  }

  subscribeMetadataEvents(listener: MetadataEventListener): () => void {
    return this.metadataEventBus.subscribe(listener);
  }

  flushSettings(): Promise<void> {
    return this.settingsStore.flushPendingWrites();
  }

  private externalSettingsReload: Promise<void> | null = null;
  async waitForExternalSettings(): Promise<void> { await this.externalSettingsReload; }
  onExternalSettingsChange(): Promise<void> {
    const reload = async () => {
      const previous = this.getSettings();
      await this.settingsReadyPromise;
      await this.settingsStore.reloadExternal();
      if (this.disposed) return;
      const next = this.getSettings();
      updateIconPickerSettings(next);
      this.workspaceSettingTab?.refreshSettingDefinitions();
      this.withFolderViews(view => {
        const scope = view.getCardScope();
        if (this.runtimePlatform.device !== "desktop" && scope.kind === "box" && !next.boxes.some(box => box.id === scope.boxId)) {
          this.runDetached(view.modules.boxActions.exitBoxScope(), "Deleted external box fallback failed.");
          return;
        }
        const intent = this.resolveLeafSettingsUpdateIntent(view, previous, next);
        if (intent) this.runDetached(view.applyUpdateIntent(intent, "settings-change"), "External settings update failed.");
      });
    };
    const previousReload = this.externalSettingsReload;
    const task = (previousReload ?? Promise.resolve()).then(reload);
    this.externalSettingsReload = task;
    void task.finally(() => { if (this.externalSettingsReload === task) this.externalSettingsReload = null; }).catch(error => console.warn("External settings reload failed", error));
    return task;
  }

  async saveSettings(patch: PartialPluginSettings): Promise<void> {
    if (this.externalSettingsReload) {
      const baseline = this.getSettings().boxes;
      await this.externalSettingsReload;
      if (patch.boxes) {
        const requested = patch.boxes;
        const removed = new Set(baseline.filter(box => !requested.some(entry => entry.id === box.id)).map(box => box.id));
        const live = this.getSettings().boxes.filter(box => !removed.has(box.id));
        patch = { ...patch, boxes: live.map(box => {
          const before = baseline.find(entry => entry.id === box.id);
          const after = requested.find(entry => entry.id === box.id);
          if (!before || !after) return box;
          const result = { ...box };
          for (const key of Object.keys(after) as Array<keyof typeof after>) {
            if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) Object.assign(result, { [key]: after[key] });
          }
          return result;
        }).concat(requested.filter(box => !baseline.some(entry => entry.id === box.id) && !live.some(entry => entry.id === box.id))) };
      }
    }
    if (!hasPatchValues(patch)) {
      return;
    }
    if (this.settingsStore.getCompatibility() === "unsupported-schema") {
      this.showUnsupportedSchemaNotice();
    }
    const previous = this.getSettings();
    patch = this.iconReconciler.reconcileDefinitions(previous, patch);
    if (patch.boxes) patch = { ...patch, boxes: patch.boxes.map(box => reconcileBoxDrawMembership(this.app, box)) };
    const write = this.settingsStore.updateFlat(patch);

    // Render synchronous memory now; the returned promise still waits for persistence.
    const next = this.getSettings();
    if (patch.iconDefaults || patch.iconOverrides || patch.recentIcons || patch.emojiSkinTone !== undefined || patch.boxes || patch.noteTemplates) {
      updateIconPickerSettings(next);
    }
    if (patch.noteTemplates !== undefined || patch.quickInputTemplateId !== undefined) this.workspaceSettingTab?.refreshSettingDefinitions();
    this.taskEditing?.refresh();
    this.withFolderViews((view) => {
      const intent = this.resolveLeafSettingsUpdateIntent(view, previous, next);
      if (intent !== null) {
        this.runDetached(view.applyUpdateIntent(intent, "settings-change"), "Settings view update failed.");
      }
    });

    await write;
  }

  private resolveTargetLeaf(): WorkspaceLeaf {
    const existingTargetLeaf = this.findExistingRootEditorLeaf();
    if (existingTargetLeaf) {
      return existingTargetLeaf;
    }

    return this.app.workspace.getLeaf(true);
  }

  private findExistingRootEditorLeaf(): WorkspaceLeaf | null {
    const rootSplit = this.app.workspace.rootSplit;
    const activeRootMarkdownLeaf = this.findActiveRootMarkdownLeaf();
    if (activeRootMarkdownLeaf) {
      return activeRootMarkdownLeaf;
    }

    const recentRootLeaf = this.app.workspace.getMostRecentLeaf(rootSplit);
    if (recentRootLeaf) {
      return recentRootLeaf;
    }

    const existingMarkdown = this.app.workspace.getLeavesOfType("markdown");
    const rootMarkdownLeaf = existingMarkdown.find((leaf) => leaf.getRoot() === rootSplit);
    return rootMarkdownLeaf ?? null;
  }

  private leafWindow(leaf: WorkspaceLeaf): Window {
    return leaf.view.containerEl?.ownerDocument?.defaultView ?? leaf.getContainer?.()?.win ?? window;
  }

  private activeWorkspaceWindow(): Window {
    const focused = typeof activeWindow !== "undefined" ? activeWindow : window;
    if (this.runtimePlatform.device !== "desktop") return focused;
    const workspace = this.app.workspace;
    const main = workspace.containerEl?.ownerDocument?.defaultView ?? window;
    if (focused === main) return focused;
    let ownsLeaf = false;
    workspace.iterateAllLeaves?.(leaf => { if (this.leafWindow(leaf) === focused) ownsLeaf = true; });
    if (ownsLeaf) return focused;
    // Native settings/modal popouts also become activeWindow, but own no
    // workspace leaves. Keep the source operation in the active view's window.
    return workspace.getActiveViewOfType(View)?.containerEl?.ownerDocument?.defaultView ?? main;
  }

  private async chooseDesktopTarget(win: Window): Promise<WorkspaceLeaf | null> {
    const candidates = this.app.workspace.getLeavesOfType(FOLDER_CARD_VIEW)
      .filter(leaf => this.leafWindow(leaf) === win);
    if (candidates.length < 2) return candidates[0] ?? null;
    return new Promise(resolve => {
      const targets = candidates.map((leaf, index) => ({ leaf, label: `${index + 1}. ${leaf.view instanceof FolderCardView
        ? leaf.view.getSourceSummary() : this.getUiStrings().view.displayName}` }));
      const title = { en: "Choose Card Workspace", zh: "选择卡片工作区", ru: "Выберите рабочее пространство карточек" }[this.uiLanguage];
      const picker = new CardWorkspaceTargetPicker(this.app, targets, title, leaf => {
        this.targetPickers.delete(picker);
        resolve(leaf);
      });
      this.targetPickers.add(picker);
      picker.open();
    });
  }

  private async activateView(allowCreate = true, win = this.activeWorkspaceWindow()): Promise<FolderCardView | null> {
    if (this.runtimePlatform.device === "desktop" && this.pendingViewActivations.has(win)) return this.pendingViewActivations.get(win)!;
    while (this.pendingViewActivations.has(win)) {
      const view = await this.pendingViewActivations.get(win)!;
      if (view || !allowCreate || this.disposed) return view;
    }
    const task = this.activateViewOnce(allowCreate, win);
    this.pendingViewActivations.set(win, task);
    try { return await task; }
    finally { if (this.pendingViewActivations.get(win) === task) this.pendingViewActivations.delete(win); }
  }

  private async activateViewOnce(allowCreate: boolean, win: Window): Promise<FolderCardView | null> {
    try {
      if (this.disposed) return null;
      if (this.runtimePlatform.device !== "desktop") {
        this.editorDropController.captureMenuTargetBeforeActivation();
        return await activateDeferredView(this.app.workspace, FOLDER_CARD_VIEW,
          (value): value is FolderCardView => value instanceof FolderCardView, () => !this.disposed, allowCreate, true,
          async (source, target) => {
            const requestId = this.latestHandledRequestId;
            return await source.transferToSidebar(target, () => !this.disposed && requestId === this.latestHandledRequestId);
          });
      }
      const hadCandidates = this.app.workspace.getLeavesOfType(FOLDER_CARD_VIEW).some(leaf => this.leafWindow(leaf) === win);
      const chosen = await this.chooseDesktopTarget(win);
      if (this.disposed || (!chosen && (hadCandidates || !allowCreate))) return null;
      if (chosen && !this.app.workspace.getLeavesOfType(FOLDER_CARD_VIEW).includes(chosen)) return null;
      const leaf = chosen ?? this.app.workspace.getLeftLeaf(false);
      if (!leaf) return null;
      const created = chosen === null;
      let committed = false;
      try {
        if (created) await leaf.setViewState({ type: FOLDER_CARD_VIEW, active: true });
        if (this.disposed) return null;
        await this.app.workspace.revealLeaf(leaf);
        if (this.disposed) return null;
        await leaf.loadIfDeferred?.();
        if (this.disposed || !(leaf.view instanceof FolderCardView)) return null;
        this.app.workspace.setActiveLeaf(leaf, { focus: false });
        committed = true;
        return leaf.view;
      } finally {
        if (created && !committed) leaf.detach();
      }
    } catch (error) {
      if (!this.disposed) console.warn("[Card Workspace] View activation failed.", error);
      return null;
    }
  }

  /** Creates an independent pane beside a same-window root leaf without opening or focusing it. */
  async createCardStreamLeaf(origin: WorkspaceLeaf): Promise<WorkspaceLeaf> {
    const workspace = this.app.workspace;
    const win = this.leafWindow(origin);
    const rootLeaves: WorkspaceLeaf[] = [];
    const add = (leaf: WorkspaceLeaf | null): void => {
      if (!leaf || rootLeaves.includes(leaf) || this.leafWindow(leaf) !== win) return;
      const root = leaf.getRoot();
      if (root !== workspace.leftSplit && root !== workspace.rightSplit) rootLeaves.push(leaf);
    };
    const originRoot = origin.getRoot();
    const recent = workspace.getMostRecentLeaf(originRoot === workspace.leftSplit || originRoot === workspace.rightSplit
      ? workspace.rootSplit : originRoot);
    add(recent);
    workspace.iterateAllLeaves?.(add);
    for (const leaf of workspace.getLeavesOfType("markdown")) add(leaf);
    add(origin);
    const editor = rootLeaves.find(leaf => leaf.view instanceof MarkdownView || leaf.view.getViewType?.() === "markdown");
    const target = editor ?? rootLeaves[0];
    return target ? workspace.createLeafBySplit(target, "vertical") : workspace.getLeaf(true);
  }

  private resolveLeafSettingsUpdateIntent(view: FolderCardView, previous: PluginSettings, next: PluginSettings): ViewUpdateIntent | null {
    if (this.runtimePlatform.device !== "desktop") return resolveSettingsUpdateIntent(previous, next, view.getCardScope());
    let intent: ViewUpdateIntent | null = null;
    const scopes = view.getCardScopes();
    for (const scope of scopes.length ? scopes : [view.getCardScope()]) {
      let current = resolveSettingsUpdateIntent(previous, next, scope);
      if (scope.kind === "box" && previous.boxes.some(box => box.id === scope.boxId)
        && !next.boxes.some(box => box.id === scope.boxId)) current = "reload";
      if (current !== null) intent = intent === null ? current : maxIntent(intent, current);
    }
    return intent;
  }

  /** Wait only for foreground work the host already started; hidden deferred leaves stay deferred. */
  private async waitForDesktopForeground(): Promise<void> {
    const pending: Promise<void>[] = [];
    this.withFolderViews(view => {
      const el = view.containerEl;
      if (el && typeof el.isShown === "function" && !el.isShown()) return;
      pending.push(view.waitForForeground());
    });
    await Promise.all(pending);
  }

  /**
   * Opening the view and loading its scope are one operation: a view that has
   * never loaded a scope would otherwise render empty on the ribbon and command
   * paths, which no longer piggyback on a startup restore.
   */
  private async activateAndEnsureScope(allowCreate: boolean): Promise<FolderCardView | null> {
    const originWindow = this.activeWorkspaceWindow();
    await this.settingsReadyPromise;
    if (this.disposed) return null;
    if (this.runtimePlatform.device === "desktop" && !allowCreate) {
      await this.waitForDesktopForeground();
      return null;
    }
    const handledBeforeActivation = this.latestHandledRequestId;
    const view = await this.activateView(allowCreate, originWindow);
    if (!view || this.disposed) return null;
    // A selection created while we were activating is newer, so it owns the scope.
    if (view.hasLoadedScope() || this.latestHandledRequestId !== handledBeforeActivation) return view;
    const settings = this.getSettings();
    const lastPath = normalizeFolderScopePath(settings.lastFolderPath);
    const folder = lastPath === "" ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(lastPath);
    if (!(folder instanceof TFolder)) return view;
    const request = this.createSelectionRequest(createFolderScope(folder.path, settings.includeSubfolders), "restore");
    if (this.runtimePlatform.device === "desktop") await this.handleSelectionResult(view, request);
    else await this.dispatchSelectionRequest(request);
    return view;
  }

  private withFolderViews(callback: (view: FolderCardView) => void): void {
    this.app.workspace.getLeavesOfType(FOLDER_CARD_VIEW).forEach((leaf) => {
      if (leaf.view instanceof FolderCardView) {
        callback(leaf.view);
      }
    });
  }

  private syncSelection(path: string | null): void {
    this.withFolderViews((view) => {
      if (this.templateOpenDepth > 0) view.setSelectedFile(path, true);
      else view.setSelectedFile(path);
    });
  }

  private registerStreamCommands(): void {
    if (this.runtimePlatform.device !== "desktop") return;
    const labels = getStreamUiStrings(this.getUiLanguage());
    const entries: Array<{ id: string; label: string; command?: StreamCommand; action?: "create" | "reopen" | "next" | "previous" }> = [
      { id: "new-card-stream", label: labels.create, action: "create" },
      { id: "duplicate-card-stream", label: labels.duplicate, command: "duplicate" },
      { id: "toggle-maximize-card-stream", label: `${labels.maximize} / ${labels.restore}`, command: "maximize" },
      { id: "collapse-card-stream", label: labels.collapse, command: "collapse" },
      { id: "close-card-stream", label: labels.close, command: "close" },
      { id: "reopen-card-stream", label: labels.reopen, action: "reopen" },
      { id: "move-card-stream-to-pane", label: labels.moveToPane, command: "move-to-pane" },
      { id: "copy-card-stream-to-pane", label: labels.copyToPane, command: "copy-to-pane" },
      { id: "next-card-stream", label: { en: "Select next stream", zh: "选择下一个卡片流", ru: "Выбрать следующую ленту" }[this.getUiLanguage()], action: "next" },
      { id: "previous-card-stream", label: { en: "Select previous stream", zh: "选择上一个卡片流", ru: "Выбрать предыдущую ленту" }[this.getUiLanguage()], action: "previous" },
    ];
    for (const entry of entries) this.addCommand({ id: entry.id, name: entry.label, icon: entry.action === "create" ? NEW_CARD_STREAM_ICON : undefined, checkCallback: checking => {
      const view = this.app.workspace.getActiveViewOfType(FolderCardView);
      const state = view?.streams?.getState();
      if (!view || !state || (entry.command && state.currentStreamId === null)
        || (entry.action === "reopen" && state.recentlyClosedCount === 0)
        || ((entry.action === "next" || entry.action === "previous") && (state.streams.length === 0 || state.currentStreamId === null))) return false;
      if (checking) return true;
      if (entry.command && state.currentStreamId) view.handleStreamCommand(state.currentStreamId, entry.command);
      else if (entry.action === "create") void view.createRootStream();
      else if (entry.action === "reopen") view.reopenStream();
      else {
        const index = state.streams.findIndex(stream => stream.id === state.currentStreamId);
        const offset = entry.action === "previous" ? -1 : 1;
        const target = state.streams[index < 0 ? 0 : (index + offset + state.streams.length) % state.streams.length];
        if (target) view.streams.select(target.id);
      }
      return true;
    } });
  }

  private registerSearchCommands(): void {
    const strings = this.getUiStrings().app;
    this.addCommand({
      id: "show-folder-card-search-index-status",
      name: strings.showSearchStatusCommand,
      callback: () => {
        this.searchCoordinator.showStatus();
      },
    });

    this.addCommand({
      id: "recover-folder-card-search-index",
      name: strings.recoverSearchIndexCommand,
      callback: () => {
        this.runDetached(this.searchCoordinator.recover("Manual recover command requested full local search index rebuild."), "Search recovery failed.");
      },
    });

    this.addCommand({
      id: "rebuild-folder-card-search-index",
      name: strings.rebuildSearchIndexCommand,
      callback: () => {
        this.runDetached(this.searchCoordinator.rebuildManually("Manual rebuild command requested local search index rebuild."), "Search rebuild failed.");
      },
    });

    this.addCommand({
      id: "clear-reset-folder-card-search-index",
      name: strings.clearResetSearchIndexCommand,
      callback: () => {
        this.runDetached(this.searchCoordinator.clearAndReset(), "Search reset failed.");
      },
    });
  }

  private registerMetadataObservers(): void {
    if (this.metadataObserversRegistered) {
      return;
    }

    this.metadataObserversRegistered = true;
    const publish = (kind: "changed" | "resolved", path: string) => {
      if (this.disposed) return;
      this.runDetached(this.metadataEventBus.publish({ kind, path }), "Metadata event publication failed.");
    };
    this.registerEvent(this.app.metadataCache.on("changed", (file) => publish("changed", file.path)));
    this.registerEvent(this.app.metadataCache.on("resolved", (file?: TFile) => publish("resolved", file?.path ?? "")));
  }

  private registerVaultObservers(): void {
    if (this.vaultObserversRegistered) {
      return;
    }

    this.vaultObserversRegistered = true;
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        this.dispatchVaultMutation(this.buildVaultMutationEvent("create", file, null));
      }),
    );

    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        this.dispatchVaultMutation(this.buildVaultMutationEvent("modify", file, null));
        if (file instanceof TFile && file.extension.toLowerCase() === "md") {
          this.runDetached(this.checkSavedTemplateCursor(file), "Saved template validation failed.");
        }
      }),
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        this.dispatchVaultMutation(this.buildVaultMutationEvent("delete", file, null));
      }),
    );

    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.dispatchVaultMutation(this.buildVaultMutationEvent("rename", file, oldPath));
      }),
    );
  }

  private async checkSavedTemplateCursor(file: TFile): Promise<void> {
    const path = file.path;
    if (this.disposed || !this.settingsStore.hasTemplateFile(path)) return;

    const check = { warned: this.templateCursorWarnings.get(file)?.warned ?? false };
    this.templateCursorWarnings.set(file, check);
    const content = await this.app.vault.cachedRead(file);
    if (this.disposed || this.templateCursorWarnings.get(file) !== check || file.path !== path
      || this.app.vault.getAbstractFileByPath(path) !== file || !this.settingsStore.hasTemplateFile(path)) return;

    const bodyStart = getFrontMatterInfo(content).contentStart;
    const first = content.indexOf(TEMPLATE_CURSOR_MARKER, bodyStart);
    if (first === -1 || content.indexOf(TEMPLATE_CURSOR_MARKER, first + TEMPLATE_CURSOR_MARKER.length) === -1) {
      this.templateCursorWarnings.delete(file);
    } else if (!check.warned) {
      check.warned = true;
      new Notice(this.getUiStrings().noteInput.templateMultipleCursorMarkers(path));
    }
  }

  private async loadSettings(): Promise<void> {
    const status = await this.settingsStore.init();
    if (!this.vaultCacheIdentity.persistent) new Notice(this.getUiStrings().mobile.cacheUnavailable);
    if (status === "unsupported-schema") {
      this.showUnsupportedSchemaNotice();
    }
    // Card boxes always start collapsed to browse mode on launch.
    this.settingsStore.applyLaunchOverride();
    this.workspaceSettingTab?.refreshSettingDefinitions();
    this.taskEditing?.refresh();
  }

  /** Degrade to defaults read-only mode without aborting plugin startup. */
  private showUnsupportedSchemaNotice(): void {
    try {
      new Notice(this.getUiStrings().app.settingsSchemaUnsupportedNotice);
    } catch (error) {
      console.warn("[Card Workspace] Failed to show the unsupported settings schema notice.", error);
    }
  }

  private createSelectionRequest(scope: CardScope, source: FolderSelectionSource, forceRefresh = false): FolderSelectionRequest {
    this.selectionRequestSeq += 1;
    const request: FolderSelectionRequest = {
      requestId: this.selectionRequestSeq,
      scope,
      source,
      requestedAtMs: Date.now(),
      forceRefresh,
    };

    this.latestHandledRequestId = request.requestId;
    return request;
  }

  /** Returns the first accepted result, the final rejection, or null when no views exist. */
  private async dispatchSelectionRequest(request: FolderSelectionRequest): Promise<SelectionResult | null> {
    const views: FolderCardView[] = [];
    this.withFolderViews((view) => {
      views.push(view);
    });

    let fallback: SelectionResult | null = null;
    let accepted: SelectionResult | null = null;
    for (const view of views) {
      const result = await this.handleSelectionResult(view, request);
      fallback = result;
      if (accepted === null && result.action !== "rejected_invalid") {
        accepted = result;
      }
    }
    return accepted ?? fallback;
  }

  private async handleSelectionResult(
    view: FolderCardView,
    request: FolderSelectionRequest,
  ): Promise<SelectionResult> {
    return view.handleScopeSelection(request);
  }

  private buildVaultMutationEvent(
    eventType: VaultMutationEventType,
    file: TAbstractFile,
    oldPath: string | null,
  ): VaultMutationEvent {
    return {
      eventType,
      path: file.path,
      oldPath,
      isFolder: file instanceof TFolder,
      fileKind: file instanceof TFile ? resolveCardFileKind(file) : null,
    };
  }

  private registerVaultEventListeners(): void {
    if (this.vaultEventListenersRegistered) {
      return;
    }

    this.vaultEventListenersRegistered = true;
    // Plugin order: navigation workspace → global pins → icons → card backgrounds → templates → boxes → favorites/tag prune → task index → search. Views subscribe later.
    this.vaultEventUnsubscribers = [
      this.navigationMetadataCatalog.subscribe(() => this.withFolderViews(view => view.refreshNavigationMetadata())),
      this.metadataEventBus.subscribe(event => this.navigationMetadataCatalog.handleMetadataChange(event)),
      this.metadataEventBus.subscribe(async event => {
        const boxes = this.getSettings().boxes;
        const next = boxes.map(box => reconcileBoxDrawMembership(this.app, box, event.kind === "changed" ? event.path : undefined));
        if (next.some((box, index) => box !== boxes[index])) await this.saveSettings({ boxes: next });
      }),
      this.subscribeVaultEvents(event => this.navigationMetadataCatalog.handleVaultMutation(event)),
      this.subscribeVaultEvents((event) => this.reconcileLastFolderPath(event)),
      this.subscribeVaultEvents((event) => this.pinnedPathReconciler.handleVaultMutation(event)),
      this.subscribeVaultEvents((event) => this.iconReconciler.handleVaultMutation(event)),
      this.subscribeVaultEvents((event) => this.cardBackgroundReconciler.handleVaultMutation(event)),
      this.subscribeVaultEvents((event) => this.templateReferenceReconciler.handleVaultMutation(event)),
      this.subscribeVaultEvents((event) => this.boxReconciler.handleVaultMutation(event)),
      this.subscribeVaultEvents((event) => this.favoriteReconciler.handleVaultMutation(event)),
      this.subscribeVaultEvents((event) => this.editorDropController.handleVaultMutation(event)),
      this.metadataEventBus.subscribe((event) => this.taskIndex.handleMetadataEvent(event)),
      this.subscribeVaultEvents((event) => this.taskIndex.handleVaultMutation(event)),
    ];
    this.searchCoordinator.subscribeTo(this.vaultEventBus);
  }

  private dispatchVaultMutation(event: VaultMutationEvent): void {
    if (this.disposed) return;
    if (event.isFolder || isSupportedImagePath(event.path) || (event.oldPath !== null && isSupportedImagePath(event.oldPath))) {
      this.thumbnails?.service.invalidate([event.path, ...(event.oldPath === null ? [] : [event.oldPath])], event.isFolder);
    }
    this.runDetached(this.vaultEventBus.publish(event), "Vault event publication failed.");
  }

  private reconcileLastFolderPath(event: VaultMutationEvent): Promise<void> {
    return this.navigationWorkspaceReconciler.handleVaultMutation(event);
  }
}
