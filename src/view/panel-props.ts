import type { PanelModel } from "./panel-model";
import type { SearchResultSort, ToolbarActionPayload } from "./types";
import type { SearchFieldScope } from "../search";
import type { HydrateViewportRequest } from "./hydration-request";
import type { CardFileDragStarter, CardFileDragStartPayload, SearchHistoryCommand, SearchQueryResetSource, CardHoverLinkPayload, FolderActionPayload, NavContextMenuPayload } from "./types";
import type { ViewModules } from "./view-modules";
import type { NavigationIntent } from "./navigation-model";
import type { CardOpenLocation } from "./link-card-location";
import type { App } from "obsidian";
import { attachSearchHistorySuggest, type SearchHistorySuggestOptions } from "./search-history-suggest";

/** The slice of `FolderCardView` the panel callbacks route through. */
export interface PanelHost {
  app: App;
  registerReadingPosition?: (bridge: import("./scope-history").ReadingPositionBridge | null) => void;
  panelModel: PanelModel;
  modules: ViewModules;
  plugin: {
    dismissTaskEditingTip?: () => void;
    runtimePlatform?: import("../runtime/platform").RuntimePlatformServices;
    openNoteFromCard: (path: string, destination?: never, location?: CardOpenLocation) => Promise<unknown>;
    startCardFileDrag: CardFileDragStarter;
  };
  resolveCardLocation?: (path: string) => CardOpenLocation | null;
  changeSearchSnippets?: (path: string, command: "expand" | "more" | "collapse") => Promise<void>;
  resolveSearchSnippetLocation?: (path: string, snippetId: string) => CardOpenLocation | null;
    handleToolbarAction: (detail: ToolbarActionPayload) => void;
    onIncludeSubfoldersChange: (detail: { value?: unknown }) => Promise<void>;
  onCardHoverLink: (detail: CardHoverLinkPayload) => void;
  selectFolderFromNav: (path: string) => Promise<void>;
  handleFolderActionRequest: (detail: FolderActionPayload) => void;
  openNavContextMenu: (payload: NavContextMenuPayload) => void;
  handleNavigationIntent: (intent: NavigationIntent) => void;
}

type PanelCallbackProps = { panelModel: PanelModel; onCardDragStart: CardFileDragStarter } & Record<string, unknown>;

/** Builds the props the Svelte panel is mounted with. */
export function buildPanelProps(view: PanelHost): PanelCallbackProps {
  return {
    onReadingPosition: (bridge: import("./scope-history").ReadingPositionBridge | null) => view.registerReadingPosition?.(bridge),
    onDismissTaskEditingTip: () => view.plugin.dismissTaskEditingTip?.(),
    runtimeDevice: view.plugin.runtimePlatform?.device ?? "desktop",
    panelModel: view.panelModel,
    resolveCardDragPaths: (path: string) => view.modules.cardDropActions.resolvePaths(path),
    onBeginCardDrag: (paths: string[]) => view.modules.cardDropActions.begin(paths),
    onDropCards: (target: import("./card-drop").CardDropTarget, paths: string[]) => { void view.modules.cardDropActions.drop(target, paths); },
    onCardDragStart: (detail: CardFileDragStartPayload) => view.plugin.startCardFileDrag(detail),
    attachSearchHistorySuggest: (input: HTMLInputElement, options: SearchHistorySuggestOptions) =>
      attachSearchHistorySuggest(view.app, input, options),
    onOpenNote: (detail: { path?: unknown; snippetId?: unknown; referenceId?: unknown; referenceTarget?: unknown }) => {
      if (view.modules.bulk.isBulkMode() || typeof detail.path !== "string") {
        return;
      }
      if (detail.referenceId !== undefined) {
        if (typeof detail.referenceId !== "string" || (detail.referenceTarget !== undefined && typeof detail.referenceTarget !== "boolean")) return;
        const resolved = view.modules.hydration.resolveReferenceLocation(detail.path, detail.referenceId, detail.referenceTarget === true);
        if (resolved) void view.plugin.openNoteFromCard(resolved.path, undefined, resolved.location);
        return;
      }
      if (detail.snippetId !== undefined && typeof detail.snippetId !== "string") return;
      const location = typeof detail.snippetId === "string"
        ? view.resolveSearchSnippetLocation?.(detail.path, detail.snippetId)
        : view.resolveCardLocation?.(detail.path);
      if (detail.snippetId !== undefined && !location) return;
      if (location) void view.plugin.openNoteFromCard(detail.path, undefined, location);
      else void view.plugin.openNoteFromCard(detail.path);
    },
    onSearchSnippetsCommand: (detail: { path?: unknown; command?: unknown }) => {
      const command = detail.command;
      if (typeof detail.path !== "string" || (command !== "expand" && command !== "more" && command !== "collapse") || view.modules.bulk.isBulkMode()) return;
      void view.changeSearchSnippets?.(detail.path, command).catch((error: unknown) => console.warn("Card Workspace search preview failed", error));
    },
    onToggleReferences: (detail: { path?: unknown }) => {
      if (typeof detail.path === "string" && !view.modules.bulk.isBulkMode()) void view.modules.hydration.toggleReferences(detail.path).catch((error: unknown) => console.warn("Card Workspace reference preview failed", error));
    },
    onBulkSelectCard: (detail: { path?: unknown; shiftKey?: unknown }) => {
      view.modules.bulk.onBulkSelectCard(detail);
    },
    onCardIcon: (detail: { path: string; anchor: HTMLElement }) => view.modules.iconActions.open({ kind: "file", ref: detail.path }, detail.anchor),
    onCardContextMenu: (detail: {
      path?: unknown;
      mouseEvent?: unknown;
      trigger?: unknown;
      position?: unknown;
    }) => {
      view.modules.cardMenu.open({
        notePath: detail.path,
        trigger: detail.trigger,
        mouseEvent: detail.mouseEvent,
        position: detail.position,
      });
    },
    onHydrateViewport: (detail: unknown) => {
      if (typeof detail !== "object" || detail === null) return;
      const request = detail as Partial<Record<keyof HydrateViewportRequest, unknown>>;
      if (
        typeof request.generation !== "number"
        || typeof request.hydrationRevision !== "number"
        || typeof request.start !== "number"
        || typeof request.end !== "number"
        || !Array.isArray(request.paths)
        || !request.paths.every((path) => typeof path === "string")
      ) {
        return;
      }
      void view.modules.hydration.hydrateViewport({
        generation: request.generation,
        hydrationRevision: request.hydrationRevision,
        start: request.start,
        end: request.end,
        paths: request.paths,
        ...(typeof request.visibleStart === "number" ? { visibleStart: request.visibleStart } : {}),
        ...(typeof request.visibleEnd === "number" ? { visibleEnd: request.visibleEnd } : {}),
      });
    },
    onImageViewport: (detail: unknown) => {
      if (typeof detail !== "object" || detail === null) return;
      const request = detail as import("./image-request").ImageViewportRequest;
      if (!Number.isInteger(request.generation) || !Number.isInteger(request.sequenceRevision)
        || !Number.isInteger(request.requestVersion) || !Number.isInteger(request.start) || !Number.isInteger(request.end) || !Array.isArray(request.paths)
        || !request.paths.every((path: unknown) => typeof path === "string")) return;
      view.modules.images.requestViewport(request);
    },
    resolveImagePlaceholder: (path: string, generation: number) =>
      view.modules.images.resolvePlaceholder(path, generation),
    onImageReveal: (detail: import("./image-request").CardImageRevealRequest) =>
      view.modules.images.handleImageReveal(detail),
    onToolbarAction: (detail: ToolbarActionPayload) => {
      view.handleToolbarAction(detail);
    },
    onSortChange: (detail: { field?: unknown; direction?: unknown }) => {
      void view.modules.arrangementActions.onSortChange(detail);
    },
    onGroupChange: (detail: { dimension?: unknown; timeGranularity?: unknown; propertyKey?: unknown; orderBy?: unknown; orderDirection?: unknown }) => {
      void view.modules.arrangementActions.onGroupChange(detail);
    },
    onGroupCollapseCommand: (detail: { command?: unknown; key?: unknown }) => {
      view.modules.arrangementActions.onGroupCollapseCommand(detail);
    },
    onQueryAction: (event: import("../query-types").QueryAction) => {
      void view.modules.queryEditor.handle(event).catch((error: unknown) => console.warn("Card Workspace query edit failed", error));
    },
    onViewModeChange: (detail: { mode?: unknown }) => {
      void view.modules.arrangementActions.onViewModeChange(detail);
    },
    onTaskSortChange: (detail: { field?: unknown; direction?: unknown }) => {
      void view.modules.arrangementActions.onTaskSortChange(detail);
    },
    onTaskGroupChange: (detail: { dimension?: unknown; timeGranularity?: unknown }) => {
      void view.modules.arrangementActions.onTaskGroupChange(detail);
    },
    onTaskToggle: (detail: { filePath?: unknown; line?: unknown; lineText?: unknown; completed?: unknown }) => {
      void view.modules.taskActions.toggle(detail);
    },
    onTaskDate: (detail: { filePath?: unknown; line?: unknown; lineText?: unknown; kind?: unknown; value?: unknown; anchor?: unknown }) => {
      view.modules.taskActions.openDatePicker(detail);
    },
    onTaskOpen: (detail: { filePath?: unknown; line?: unknown; lineText?: unknown; destination?: unknown }) => {
      view.modules.taskActions.open(detail);
    },
    onTaskContextMenu: (detail: { filePath?: unknown; line?: unknown; lineText?: unknown; text?: unknown; mouseEvent?: unknown; position?: unknown }) => {
      view.modules.taskActions.openContextMenu(detail);
    },
    onFilterChange: (detail: { tags?: unknown }) => {
      void view.modules.tagActions.onFilterChange(detail);
    },
    onPropertyCommand: (detail: { command?: unknown }) => {
      if (detail.command === "choose-visible") {
        view.modules.propertyActions.chooseVisibleProperties();
      } else if (detail.command === "clear-filters") {
        void view.modules.propertyActions.clearPropertyFilters();
      }
    },
    onIncludeSubfoldersChange: (detail: { value?: unknown }) => {
      void view.onIncludeSubfoldersChange(detail);
    },
    onSearchQueryChange: (detail: { query?: unknown }) => {
      view.modules.search.onQueryChange(detail);
    },
    onSearchQueryReset: (detail: { source: SearchQueryResetSource }) => {
      view.modules.search.resetQuery(detail.source);
    },
    onSearchFieldScopeChange: (fieldScope: SearchFieldScope) => {
      view.modules.search.onFieldScopeChange(fieldScope);
    },
    onSearchSortChange: (sort: SearchResultSort) => {
      view.modules.search.onSortChange(sort);
    },
    onSearchHistoryCommand: (detail: SearchHistoryCommand) => {
      view.modules.search.onHistoryCommand(detail);
    },
    onPinToggle: (detail: { path?: unknown; pinned?: unknown }) => {
      void view.modules.arrangementActions.onPinToggle(detail);
    },
    onCardHoverLink: (detail: CardHoverLinkPayload) => {
      view.onCardHoverLink(detail);
    },
    onSelectFolder: (detail: { path?: unknown }) => {
      if (typeof detail.path !== "string") {
        return;
      }
      void view.selectFolderFromNav(detail.path);
    },
    onFolderAction: (detail: FolderActionPayload) => {
      view.handleFolderActionRequest(detail);
    },
    onBoxCommand: (detail: { command?: unknown; boxId?: unknown }) => {
      view.modules.boxActions.handleBoxCommand(detail);
    },
    onNavContextMenu: (detail: NavContextMenuPayload) => {
      view.openNavContextMenu(detail);
    },
    onNavigationIntent: (detail: NavigationIntent) => {
      view.handleNavigationIntent(detail);
    },
    onFavoriteActivate: (detail: { favorite?: unknown }) => {
      view.modules.favoriteActions.handleFavoriteActivate(detail);
    },
    onNavPaneResize: (width: number) => {
      void view.modules.navLayout.onNavPaneResize(width);
    },
    onShellResize: (width: number) => {
      view.modules.navLayout.onShellResize(width);
    },
    onToggleNavPane: () => {
      void view.modules.navLayout.onToggleNavPane();
    },
    onToggleNavSection: (section: unknown) => {
      void view.modules.navLayout.onToggleNavSection(section);
    },
  };
}
