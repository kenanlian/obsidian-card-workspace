import { fromRules } from "../query";
import type { QueryGroup } from "../query-types";
import { overlayDeviceSettings, pickDeviceSettings, sharedSettings } from "./device-settings";
import { normalizeNavigationSorting } from "../navigation-sorting";
import { debounce } from "obsidian";

import {
  mergeSettings,
  migrateSettings,
  normalizeSettings,
  SETTINGS_SCHEMA_VERSION,
  type PartialPluginSettings,
  type PluginSettings,
} from "../settings";
import {
  SETTINGS_LAYER_BY_KEY,
  UnknownSettingsKeyError,
  UnsupportedSettingsSchemaError,
} from "../settings-schema";
import type { PropertyFilterClause } from "../property-filter-settings";
import { resolveSettingsUpdateIntent, type ViewUpdateIntent } from "../view/update-intent";

export interface PreferencesSettings {
  iconDefaults: PluginSettings["iconDefaults"];
  emojiSkinTone: PluginSettings["emojiSkinTone"];
  fileVisibility: PluginSettings["fileVisibility"];
  linksSort: PluginSettings["linksSort"];
  backlinkSnippetCount: PluginSettings["backlinkSnippetCount"];
  sort: PluginSettings["sort"];
  group: PluginSettings["group"];
  taskSort: PluginSettings["taskSort"];
  taskGroup: PluginSettings["taskGroup"];
  includeSubfolders: boolean;
  defaultView: PluginSettings["defaultView"];
  enhancedTaskEditing: boolean;
  autoCreatedDate: boolean;
  autoDoneDate: boolean;
  taskDateButtons: PluginSettings["taskDateButtons"];
  taskDateButtonStyle: PluginSettings["taskDateButtonStyle"];
  taskDateHideSource: boolean;
  taskReportWeekEndDay: number;
  taskCopyPreserveOriginal: boolean;
  taskCompletedStyle: PluginSettings["taskCompletedStyle"];
  taskCardShowFile: boolean;
  taskDateColors: PluginSettings["taskDateColors"];
  viewModeColors: PluginSettings["viewModeColors"];
  defaultCardOpenBehavior: PluginSettings["defaultCardOpenBehavior"];
  locateLinkCardOnOpen: boolean;
  dragInsertAction: PluginSettings["dragInsertAction"];
  enableHeadingDragInsert: boolean;
  cardCornerRadius: PluginSettings["cardCornerRadius"];
  uiFontSize: PluginSettings["uiFontSize"];
  uiDensity: PluginSettings["uiDensity"];
  cardStyle: PluginSettings["cardStyle"];
  cardBackgroundColor: PluginSettings["cardBackgroundColor"];
  newNoteTemplate: PluginSettings["newNoteTemplate"];
  boxNewNoteFolderPath: string;
  quickInput: PluginSettings["quickInput"];
  quickInputTemplateId: string | null;
  quickInputVisibility: PluginSettings["quickInputVisibility"];
  quickInputGlobalShortcut: string;
  quickInputWidth: number;
  quickInputHeight: number;
  quickInputColor: PluginSettings["quickInputColor"];
  quickInputCornerRadius: PluginSettings["quickInputCornerRadius"];
  templateStorageFolder: string;
  previewLines: number;
  skipLeadingTags: boolean;
  searchPreviewSnippetCount: number;
  hoverPreviewWidth: number;
  hoverPreviewHeight: number;
  cardImageMode: PluginSettings["cardImageMode"];
  cardImageFit: PluginSettings["cardImageFit"];
  showNavItemCounts: boolean;
  navSectionOrder: PluginSettings["navSectionOrder"];
  hiddenNavSections: PluginSettings["hiddenNavSections"];
  visiblePropertyKeys: string[];
}

export interface WorkspaceSectionCollapsed {
  favorites: boolean;
  folders: boolean;
  tags: boolean;
  properties: boolean;
  boxes: boolean;
  templates: boolean;
  links: boolean;
}

export interface WorkspaceSettings {
  lastFolderPath: string;
  expandedFolderPaths: string[];
  expandedTagPaths: string[];
  expandedPropertyKeys: string[];
  activeBoxId: string | null;
  filterTags: string[];
  filterProperties: PropertyFilterClause[];
  filterTree?: QueryGroup;
  navPaneWidth: number;
  navPaneCollapsed: boolean;
  sectionCollapsed: WorkspaceSectionCollapsed;
}

export type WorkspaceSettingsPatch = Omit<Partial<WorkspaceSettings>, "sectionCollapsed"> & {
  sectionCollapsed?: Partial<WorkspaceSectionCollapsed>;
};

export interface UserDataSettings {
  iconOverrides: PluginSettings["iconOverrides"];
  recentIcons: PluginSettings["recentIcons"];
  cardBackgroundOverrides: PluginSettings["cardBackgroundOverrides"];
  ignoredTagSourceFolders: string[];
  hiddenFolderPaths: string[];
  hiddenTagPaths: string[];
  folderSiblingOrders: PluginSettings["folderSiblingOrders"];
  folderDescendingNameSorts: string[];
  navigationSorting: PluginSettings["navigationSorting"];
  boxes: PluginSettings["boxes"];
  noteTemplates: PluginSettings["noteTemplates"];
  favorites: PluginSettings["favorites"];
  pinnedPaths: string[];
  searchHistory: string[];
}

export interface SettingsStoreDeps {
  load: () => Promise<unknown>;
  save: (data: unknown) => Promise<void>;
  local?: { load: () => unknown; save: (data: unknown) => void | Promise<void>; onError?: (error: unknown) => void };
}

const WORKSPACE_DEBOUNCE_MS = 300;

/** Whether the persisted settings document can be read and written by this version. */
export type SettingsCompatibilityStatus = "ready" | "unsupported-schema";

/**
 * Classification authority is the exhaustive `SETTINGS_LAYER_BY_KEY` manifest.
 * A defined top-level key no layer owns is a caller bug: refuse it before any
 * memory mutation or persistence instead of guessing a default layer.
 * `undefined` values keep their "not present" semantics and are skipped.
 */
function assertKnownFlatPatch(patch: object): void {
  const manifest = SETTINGS_LAYER_BY_KEY as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    if (manifest[key] === undefined) {
      throw new UnknownSettingsKeyError(key);
    }
  }
}

type PersistWaiter = {
  revision: number;
  destinations?: { shared: number; local: number };
  resolve: () => void;
  reject: (error: unknown) => void;
};

export function hasPatchValues(patch: object): boolean {
  for (const [key, rawValue] of Object.entries(patch)) {
    const value: unknown = rawValue;
    // An explicitly absent tree clears the previous workspace query.
    if (key === "filter" && value && typeof value === "object" && "tree" in value) return true;
    if (value === undefined) {
      continue;
    }
    // These maps are replaced wholesale. Empty maps explicitly reset sorting
    // or clear the last individual card color, rather than omitting a patch.
    if (key === "iconDefaults" || key === "iconOverrides" || key === "folderSiblingOrders" || key === "navigationSorting" || key === "cardBackgroundOverrides") return true;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      if (hasPatchValues(value)) {
        return true;
      }
      continue;
    }
    return true;
  }
  return false;
}

export function splitFlatPatch(patch: PartialPluginSettings): {
  preferences: Partial<PreferencesSettings>;
  workspace: WorkspaceSettingsPatch;
  userData: Partial<UserDataSettings>;
} {
  assertKnownFlatPatch(patch);
  const preferences: Partial<PreferencesSettings> = {};
  const workspace: WorkspaceSettingsPatch = {};
  const userData: Partial<UserDataSettings> = {};
  const sectionCollapsed: Partial<WorkspaceSectionCollapsed> = {};

  if (patch.iconDefaults !== undefined) preferences.iconDefaults = patch.iconDefaults;
  if (patch.iconOverrides !== undefined) userData.iconOverrides = patch.iconOverrides;
  if (patch.recentIcons !== undefined) userData.recentIcons = patch.recentIcons;
  if (patch.emojiSkinTone !== undefined) preferences.emojiSkinTone = patch.emojiSkinTone;
  if (patch.linksSort !== undefined) preferences.linksSort = patch.linksSort;
  if (patch.backlinkSnippetCount !== undefined) preferences.backlinkSnippetCount = patch.backlinkSnippetCount;
  if (patch.sort !== undefined) preferences.sort = patch.sort as PreferencesSettings["sort"];
  if (patch.group !== undefined) preferences.group = patch.group;
  if (patch.taskSort !== undefined) preferences.taskSort = patch.taskSort as PreferencesSettings["taskSort"];
  if (patch.taskGroup !== undefined) preferences.taskGroup = patch.taskGroup;
  if (patch.fileVisibility !== undefined) preferences.fileVisibility = patch.fileVisibility;
  if (patch.includeSubfolders !== undefined) preferences.includeSubfolders = patch.includeSubfolders;
  if (patch.defaultView !== undefined) preferences.defaultView = patch.defaultView;
  if (patch.enhancedTaskEditing !== undefined) preferences.enhancedTaskEditing = patch.enhancedTaskEditing;
  if (patch.autoCreatedDate !== undefined) preferences.autoCreatedDate = patch.autoCreatedDate;
  if (patch.autoDoneDate !== undefined) preferences.autoDoneDate = patch.autoDoneDate;
  if (patch.taskDateButtons !== undefined) preferences.taskDateButtons = patch.taskDateButtons;
  if (patch.taskDateButtonStyle !== undefined) preferences.taskDateButtonStyle = patch.taskDateButtonStyle;
  if (patch.taskDateHideSource !== undefined) preferences.taskDateHideSource = patch.taskDateHideSource;
  if (patch.taskDateColors !== undefined) preferences.taskDateColors = patch.taskDateColors;
  if (patch.viewModeColors !== undefined) preferences.viewModeColors = patch.viewModeColors;
  if (patch.taskReportWeekEndDay !== undefined) preferences.taskReportWeekEndDay = patch.taskReportWeekEndDay;
  if (patch.taskCopyPreserveOriginal !== undefined) preferences.taskCopyPreserveOriginal = patch.taskCopyPreserveOriginal;
  if (patch.taskCompletedStyle !== undefined) preferences.taskCompletedStyle = patch.taskCompletedStyle;
  if (patch.taskCardShowFile !== undefined) preferences.taskCardShowFile = patch.taskCardShowFile;
  if (patch.defaultCardOpenBehavior !== undefined) {
    preferences.defaultCardOpenBehavior = patch.defaultCardOpenBehavior;
  }
  if (patch.locateLinkCardOnOpen !== undefined) preferences.locateLinkCardOnOpen = patch.locateLinkCardOnOpen;
  if (patch.dragInsertAction !== undefined) preferences.dragInsertAction = patch.dragInsertAction;
  if (patch.enableHeadingDragInsert !== undefined) preferences.enableHeadingDragInsert = patch.enableHeadingDragInsert;
  if (patch.cardCornerRadius !== undefined) preferences.cardCornerRadius = patch.cardCornerRadius;
  if (patch.uiFontSize !== undefined) preferences.uiFontSize = patch.uiFontSize;
  if (patch.uiDensity !== undefined) preferences.uiDensity = patch.uiDensity;
  if (patch.cardBackgroundColor !== undefined) preferences.cardBackgroundColor = patch.cardBackgroundColor;
  if (patch.cardBackgroundOverrides !== undefined) userData.cardBackgroundOverrides = patch.cardBackgroundOverrides;
  if (patch.cardStyle !== undefined) preferences.cardStyle = patch.cardStyle;
  if (patch.newNoteTemplate !== undefined) preferences.newNoteTemplate = patch.newNoteTemplate;
  if (patch.boxNewNoteFolderPath !== undefined) preferences.boxNewNoteFolderPath = patch.boxNewNoteFolderPath;
  if (patch.quickInputGlobalShortcut !== undefined) preferences.quickInputGlobalShortcut = patch.quickInputGlobalShortcut;
  if (patch.quickInputVisibility !== undefined) preferences.quickInputVisibility = patch.quickInputVisibility;
  if (patch.quickInputTemplateId !== undefined) preferences.quickInputTemplateId = patch.quickInputTemplateId;
  if (patch.quickInput !== undefined) preferences.quickInput = patch.quickInput;
  if (patch.quickInputWidth !== undefined) preferences.quickInputWidth = patch.quickInputWidth;
  if (patch.quickInputHeight !== undefined) preferences.quickInputHeight = patch.quickInputHeight;
  if (patch.quickInputCornerRadius !== undefined) preferences.quickInputCornerRadius = patch.quickInputCornerRadius;
  if (patch.quickInputColor !== undefined) preferences.quickInputColor = patch.quickInputColor;
  if (patch.templateStorageFolder !== undefined) preferences.templateStorageFolder = patch.templateStorageFolder;
  if (patch.cardImageMode !== undefined) preferences.cardImageMode = patch.cardImageMode;
  if (patch.cardImageFit !== undefined) preferences.cardImageFit = patch.cardImageFit;
  if (patch.previewLines !== undefined) preferences.previewLines = patch.previewLines;
  if (patch.skipLeadingTags !== undefined) preferences.skipLeadingTags = patch.skipLeadingTags;
  if (patch.searchPreviewSnippetCount !== undefined) preferences.searchPreviewSnippetCount = patch.searchPreviewSnippetCount;
  if (patch.hoverPreviewWidth !== undefined) preferences.hoverPreviewWidth = patch.hoverPreviewWidth;
  if (patch.hoverPreviewHeight !== undefined) preferences.hoverPreviewHeight = patch.hoverPreviewHeight;
  if (patch.showNavItemCounts !== undefined) preferences.showNavItemCounts = patch.showNavItemCounts;
  if (patch.hiddenNavSections !== undefined) preferences.hiddenNavSections = patch.hiddenNavSections;
  if (patch.ignoredTagSourceFolders !== undefined) userData.ignoredTagSourceFolders = patch.ignoredTagSourceFolders;
  if (patch.hiddenFolderPaths !== undefined) userData.hiddenFolderPaths = patch.hiddenFolderPaths;
  if (patch.hiddenTagPaths !== undefined) userData.hiddenTagPaths = patch.hiddenTagPaths;
  if (patch.navSectionOrder !== undefined) preferences.navSectionOrder = patch.navSectionOrder;
  if (patch.visiblePropertyKeys !== undefined) preferences.visiblePropertyKeys = patch.visiblePropertyKeys;

  if (patch.lastFolderPath !== undefined) workspace.lastFolderPath = patch.lastFolderPath;
  if (patch.expandedFolderPaths !== undefined) workspace.expandedFolderPaths = patch.expandedFolderPaths;
  if (patch.expandedTagPaths !== undefined) workspace.expandedTagPaths = patch.expandedTagPaths;
  if (patch.expandedPropertyKeys !== undefined) workspace.expandedPropertyKeys = patch.expandedPropertyKeys;
  if (patch.activeBoxId !== undefined) workspace.activeBoxId = patch.activeBoxId;
  if (patch.filter && "tree" in patch.filter) workspace.filterTree = patch.filter.tree;
  if (patch.filter?.tags !== undefined) workspace.filterTags = patch.filter.tags;
  if (patch.filter?.properties !== undefined) workspace.filterProperties = patch.filter.properties;
  if (patch.navPaneWidth !== undefined) workspace.navPaneWidth = patch.navPaneWidth;
  if (patch.navPaneCollapsed !== undefined) workspace.navPaneCollapsed = patch.navPaneCollapsed;
  if (patch.sectionCollapsed) Object.assign(sectionCollapsed, patch.sectionCollapsed);
  if (hasPatchValues(sectionCollapsed)) {
    workspace.sectionCollapsed = sectionCollapsed;
  }

  if (patch.boxes !== undefined) userData.boxes = patch.boxes;
  if (patch.noteTemplates !== undefined) userData.noteTemplates = patch.noteTemplates;
  if (patch.folderSiblingOrders !== undefined) userData.folderSiblingOrders = patch.folderSiblingOrders;
  if (patch.folderDescendingNameSorts !== undefined) userData.folderDescendingNameSorts = patch.folderDescendingNameSorts;
  if (patch.navigationSorting !== undefined) userData.navigationSorting = patch.navigationSorting;
  if (patch.favorites !== undefined) userData.favorites = patch.favorites;
  if (patch.pinnedPaths !== undefined) userData.pinnedPaths = patch.pinnedPaths;
  if (patch.searchHistory !== undefined) userData.searchHistory = patch.searchHistory;

  return { preferences, workspace, userData };
}

export interface PersistedSettingsV3 {
  schemaVersion: typeof SETTINGS_SCHEMA_VERSION;
  preferences: PreferencesSettings;
  workspace: WorkspaceSettings;
  userData: Omit<UserDataSettings, "boxes"> & {
    boxes: Array<Omit<PluginSettings["boxes"][number], "rules"> & { query: QueryGroup }>;
  };
}

export function serializeSettings(settings: PluginSettings): PersistedSettingsV3 {
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    preferences: {
      iconDefaults: Object.fromEntries(Object.entries(settings.iconDefaults).map(([key, spec]) => [key, { ...spec }])),
      emojiSkinTone: settings.emojiSkinTone,
      fileVisibility: settings.fileVisibility,
      sort: { ...settings.sort },
      linksSort: { backlinks: { ...settings.linksSort.backlinks }, outgoing: { ...settings.linksSort.outgoing } },
      backlinkSnippetCount: settings.backlinkSnippetCount,
      group: { ...settings.group },
      taskSort: { ...settings.taskSort },
      taskGroup: { ...settings.taskGroup },
      includeSubfolders: settings.includeSubfolders,
      defaultView: settings.defaultView,
      enhancedTaskEditing: settings.enhancedTaskEditing,
      autoCreatedDate: settings.autoCreatedDate,
      autoDoneDate: settings.autoDoneDate,
      taskDateButtons: settings.taskDateButtons,
      taskDateButtonStyle: settings.taskDateButtonStyle,
      taskDateHideSource: settings.taskDateHideSource,
      taskReportWeekEndDay: settings.taskReportWeekEndDay,
      taskCopyPreserveOriginal: settings.taskCopyPreserveOriginal,
      taskCompletedStyle: settings.taskCompletedStyle,
      taskCardShowFile: settings.taskCardShowFile,
      taskDateColors: { ...settings.taskDateColors },
      viewModeColors: { ...settings.viewModeColors },
      defaultCardOpenBehavior: settings.defaultCardOpenBehavior,
      locateLinkCardOnOpen: settings.locateLinkCardOnOpen,
      dragInsertAction: settings.dragInsertAction,
      enableHeadingDragInsert: settings.enableHeadingDragInsert,
      cardCornerRadius: settings.cardCornerRadius,
      uiFontSize: settings.uiFontSize,
      uiDensity: settings.uiDensity,
      cardStyle: settings.cardStyle,
      cardBackgroundColor: settings.cardBackgroundColor,
      newNoteTemplate: settings.newNoteTemplate,
      boxNewNoteFolderPath: settings.boxNewNoteFolderPath,
      quickInput: { ...settings.quickInput },
      quickInputTemplateId: settings.quickInputTemplateId,
      quickInputVisibility: { ...settings.quickInputVisibility },
      quickInputGlobalShortcut: settings.quickInputGlobalShortcut,
      quickInputWidth: settings.quickInputWidth,
      quickInputHeight: settings.quickInputHeight,
      quickInputColor: settings.quickInputColor,
      quickInputCornerRadius: settings.quickInputCornerRadius,
      templateStorageFolder: settings.templateStorageFolder,
      previewLines: settings.previewLines,
      skipLeadingTags: settings.skipLeadingTags,
      searchPreviewSnippetCount: settings.searchPreviewSnippetCount,
      hoverPreviewWidth: settings.hoverPreviewWidth,
      hoverPreviewHeight: settings.hoverPreviewHeight,
      cardImageMode: settings.cardImageMode,
      cardImageFit: settings.cardImageFit,
      showNavItemCounts: settings.showNavItemCounts,
      navSectionOrder: [...settings.navSectionOrder],
      hiddenNavSections: [...settings.hiddenNavSections],
      visiblePropertyKeys: [...settings.visiblePropertyKeys],
    },
    workspace: {
      lastFolderPath: settings.lastFolderPath,
      expandedFolderPaths: [...settings.expandedFolderPaths],
      expandedTagPaths: [...settings.expandedTagPaths],
      expandedPropertyKeys: [...settings.expandedPropertyKeys],
      activeBoxId: settings.activeBoxId,
      filterTags: [...settings.filter.tags],
      ...(settings.filter.tree ? { filterTree: settings.filter.tree } : {}),
      filterProperties: settings.filter.properties.map((clause) => ({
        key: clause.key,
        values: clause.values.map((ref) => ({ ...ref })),
      })),
      navPaneWidth: settings.navPaneWidth,
      navPaneCollapsed: settings.navPaneCollapsed,
      sectionCollapsed: { ...settings.sectionCollapsed },
    },
    userData: {
      iconOverrides: Object.fromEntries(Object.entries(settings.iconOverrides).map(([key, spec]) => [key, { ...spec }])),
      recentIcons: settings.recentIcons.map(spec => ({ ...spec })),
      ignoredTagSourceFolders: [...settings.ignoredTagSourceFolders],
      hiddenFolderPaths: [...settings.hiddenFolderPaths],
      hiddenTagPaths: [...settings.hiddenTagPaths],
      folderSiblingOrders: Object.fromEntries(Object.entries(settings.folderSiblingOrders).map(([parent, paths]) => [parent, [...paths]])),
      folderDescendingNameSorts: [...settings.folderDescendingNameSorts],
      navigationSorting: normalizeNavigationSorting(settings.navigationSorting),
      boxes: settings.boxes.map(({ rules, query, ...box }) => ({ ...box, query: query ?? fromRules(rules) })),
      noteTemplates: settings.noteTemplates.map((template) => ({ ...template })),
      favorites: settings.favorites,
      cardBackgroundOverrides: { ...settings.cardBackgroundOverrides },
      pinnedPaths: [...settings.pinnedPaths],
      searchHistory: [...settings.searchHistory],
    },
  };
}

function workspacePatchToFlat(patch: WorkspaceSettingsPatch): PartialPluginSettings {
  const flat: PartialPluginSettings = {};
  if (patch.lastFolderPath !== undefined) flat.lastFolderPath = patch.lastFolderPath;
  if (patch.expandedFolderPaths !== undefined) flat.expandedFolderPaths = patch.expandedFolderPaths;
  if (patch.expandedTagPaths !== undefined) flat.expandedTagPaths = patch.expandedTagPaths;
  if (patch.expandedPropertyKeys !== undefined) flat.expandedPropertyKeys = patch.expandedPropertyKeys;
  if (patch.activeBoxId !== undefined) flat.activeBoxId = patch.activeBoxId;
  // Map each filter arm independently so a tags-only patch never clears
  // filter.properties and a properties-only patch never clears filter.tags.
  const filter: Partial<PluginSettings["filter"]> = {};
  if ("filterTree" in patch) filter.tree = patch.filterTree;
  if (patch.filterTags !== undefined) filter.tags = patch.filterTags;
  if (patch.filterProperties !== undefined) filter.properties = patch.filterProperties;
  if (Object.keys(filter).length > 0) flat.filter = filter;
  if (patch.navPaneWidth !== undefined) flat.navPaneWidth = patch.navPaneWidth;
  if (patch.navPaneCollapsed !== undefined) flat.navPaneCollapsed = patch.navPaneCollapsed;
  const collapsed = patch.sectionCollapsed;
  if (collapsed) flat.sectionCollapsed = { ...collapsed };
  return flat;
}

/**
 * Owns the in-memory settings snapshot and a single serialized write queue.
 * Disk format is v3 three-layer JSON; getFlat() remains the flattened PluginSettings view.
 */
export class SettingsStore {
  private readonly load: () => Promise<unknown>;
  private readonly save: (data: unknown) => Promise<void>;
  private readonly local: SettingsStoreDeps["local"];
  private sharedDocument: PersistedSettingsV3 | null = null;
  private sharedRevision = 0;
  private localRevision = 0;
  private savedSharedRevision = 0;
  private savedLocalRevision = 0;
  private localStorageDegraded = false;
  private memory: PluginSettings = normalizeSettings(undefined);
  private revision = 0;
  private persistedRevision = 0;
  private dirty = false;
  private pending: Promise<void> | null = null;
  private persistWaiters: PersistWaiter[] = [];
  private compatibility: SettingsCompatibilityStatus = "ready";
  private unsupportedSchemaError: UnsupportedSettingsSchemaError | null = null;
  private readonly debouncedWorkspaceWrite: (() => void) & {
    cancel: () => void;
  };

  constructor(deps: SettingsStoreDeps) {
    this.local = deps.local;
    this.load = deps.load;
    this.save = deps.save;
    this.debouncedWorkspaceWrite = debounce(
      () => {
        this.enqueueWrite();
      },
      WORKSPACE_DEBOUNCE_MS,
      false,
    );
  }

  async init(): Promise<SettingsCompatibilityStatus> {
    this.localStorageDegraded = false;
    this.debouncedWorkspaceWrite.cancel();
    const raw = await this.load();
    try {
      this.memory = migrateSettings(raw);
      this.compatibility = "ready";
      this.sharedDocument = serializeSettings(this.memory);
      if (this.local) {
        try {
          const record: unknown = this.local.load();
          if (record && typeof record === "object" && "version" in record && typeof record.version === "number" && record.version > 1) {
            throw new UnsupportedSettingsSchemaError(record.version, 1);
          }
          this.memory = migrateSettings(overlayDeviceSettings(this.sharedDocument, record));
        } catch (error) {
          if (error instanceof UnsupportedSettingsSchemaError) throw error;
          this.localStorageDegraded = true;
          this.local.onError?.(error);
        }
      }
      this.unsupportedSchemaError = null;
    } catch (error) {
      if (!(error instanceof UnsupportedSettingsSchemaError)) {
        throw error;
      }
      // Future-schema document: keep a usable default read view, start no
      // dirty revision, and never write the document back.
      this.compatibility = "unsupported-schema";
      this.unsupportedSchemaError = error;
      this.memory = normalizeSettings(undefined);
    }
    this.sharedRevision = this.localRevision = this.savedSharedRevision = this.savedLocalRevision = 0;
    this.revision = 0;
    this.persistedRevision = 0;
    this.dirty = false;
    return this.compatibility;
  }

  async reloadExternal(): Promise<SettingsCompatibilityStatus> {
    this.debouncedWorkspaceWrite.cancel();
    this.dirty = false;
    this.rejectUnpersistedWaiters(new Error("Settings superseded by an external update."));
    await this.pending?.catch(() => undefined);
    if (this.local && this.localRevision > this.savedLocalRevision) {
      await this.local.save(pickDeviceSettings(serializeSettings(this.getFlat())));
    }
    return this.init();
  }

  getPersistenceDiagnostics() {
    return { localStorageDegraded: this.localStorageDegraded, sharedPending: this.sharedRevision > this.savedSharedRevision,
      localPending: this.localRevision > this.savedLocalRevision, compatibility: this.compatibility };
  }

  /** Compatibility state of the loaded document: writable, or read-only defaults. */
  getCompatibility(): SettingsCompatibilityStatus {
    return this.compatibility;
  }

  /** C7: collapse boxes to browse mode on launch without persisting. */
  applyLaunchOverride(): void {
    // Temporary box filters cannot become a folder query at the next launch.
    if (this.memory.activeBoxId !== null) {
      this.memory = { ...this.memory, activeBoxId: null, filter: { tags: [], properties: [] } };
    }
  }

  getFlat(): PluginSettings {
    return normalizeSettings(this.memory);
  }

  hasTemplateFile(path: string): boolean {
    return this.memory.noteTemplates.some(template => template.filePath === path);
  }

  updatePreferences(patch: Partial<PreferencesSettings>): Promise<ViewUpdateIntent | null> {
    return this.commitPatch(patch, "immediate");
  }

  updateWorkspace(patch: WorkspaceSettingsPatch): Promise<ViewUpdateIntent | null> {
    return this.commitPatch(workspacePatchToFlat(patch), "workspace");
  }

  updateUserData(patch: Partial<UserDataSettings>): Promise<ViewUpdateIntent | null> {
    return this.commitPatch(patch, "immediate");
  }

  /**
   * Atomic flat-patch entry point used by `main.saveSettings()`: the complete
   * patch is normalized once, revision increments once, and one whole v3
   * document is serialized. A patch carrying any preference/userData value
   * persists immediately; a workspace-only patch retains the 300 ms debounce.
   * A cross-layer chooser commit therefore never starts a partial first save.
   * A patch naming an unknown top-level key rejects before any mutation, and a
   * patch that normalizes to the current values is a semantic no-op that never
   * revises, schedules, or writes.
   */
  updateFlat(patch: PartialPluginSettings): Promise<ViewUpdateIntent | null> {
    try {
      const { preferences, userData } = splitFlatPatch(patch);
      const persist = hasPatchValues(preferences) || hasPatchValues(userData)
        ? "immediate"
        : "workspace";
      return this.commitPatch(patch, persist);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async flushPendingWrites(): Promise<void> {
    if (this.compatibility === "unsupported-schema") {
      // Never create or overwrite a future-schema document on flush.
      this.debouncedWorkspaceWrite.cancel();
      return;
    }
    const target = this.revision;
    this.debouncedWorkspaceWrite.cancel();
    if (this.persistedRevision >= target) {
      return;
    }
    const wait = this.waitForPersisted(target);
    this.enqueueWrite();
    await wait;
  }

  private commitPatch(
    flatPatch: PartialPluginSettings,
    persist: "immediate" | "workspace",
  ): Promise<ViewUpdateIntent | null> {
    if (this.compatibility === "unsupported-schema") {
      // Defensive fallback: the blocked state always carries the typed error.
      return Promise.reject(
        this.unsupportedSchemaError
          ?? new UnsupportedSettingsSchemaError(SETTINGS_SCHEMA_VERSION + 1, SETTINGS_SCHEMA_VERSION),
      );
    }
    try {
      assertKnownFlatPatch(flatPatch);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    if (!hasPatchValues(flatPatch)) {
      return Promise.resolve(null);
    }

    // Normalize/merge once and compare semantically before touching state: a
    // no-op patch must not change memory identity, revision, debounce state,
    // waiters, or issue a write.
    const previous = this.getFlat();
    const next = mergeSettings(this.memory, flatPatch);
    const intent = resolveSettingsUpdateIntent(previous, next);
    if (intent === null) {
      return Promise.resolve(null);
    }

    const priorDocument = serializeSettings(previous), nextDocument = serializeSettings(next);
    this.memory = next;
    this.revision += 1;
    if (this.local && this.sharedDocument) {
      if (JSON.stringify(pickDeviceSettings(priorDocument)) !== JSON.stringify(pickDeviceSettings(nextDocument))) this.localRevision = this.revision;
      const shared = sharedSettings(nextDocument, this.sharedDocument);
      if (JSON.stringify(shared) !== JSON.stringify(this.sharedDocument)) {
        this.sharedDocument = shared;
        this.sharedRevision = this.revision;
      }
    } else this.sharedRevision = this.revision;
    const myRevision = this.revision;
    const wait = this.waitForPersisted(myRevision, this.local ? { shared: this.sharedRevision === myRevision ? myRevision : 0, local: this.localRevision === myRevision ? myRevision : 0 } : undefined);
    if (persist === "workspace") {
      this.debouncedWorkspaceWrite();
    } else {
      this.enqueueWrite();
    }
    return wait.then(() => intent);
  }

  private waitForPersisted(revision: number, destinations = this.local ? { shared: this.sharedRevision, local: this.localRevision } : undefined): Promise<void> {
    if (destinations ? this.savedSharedRevision >= destinations.shared && this.savedLocalRevision >= destinations.local : this.persistedRevision >= revision) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      this.persistWaiters.push({ revision, destinations, resolve, reject });
    });
  }

  private resolveWaiters(upTo: number): void {
    const remaining: PersistWaiter[] = [];
    for (const waiter of this.persistWaiters) {
      if (waiter.destinations ? this.savedSharedRevision >= waiter.destinations.shared && this.savedLocalRevision >= waiter.destinations.local : waiter.revision <= upTo) {
        waiter.resolve();
      } else {
        remaining.push(waiter);
      }
    }
    this.persistWaiters = remaining;
  }

  private rejectUnpersistedWaiters(error: unknown, destination?: "shared" | "local"): void {
    const remaining: PersistWaiter[] = [];
    for (const waiter of this.persistWaiters) {
      if (waiter.destinations && destination ? waiter.destinations[destination] > (destination === "shared" ? this.savedSharedRevision : this.savedLocalRevision) : waiter.revision > this.persistedRevision) {
        waiter.reject(error);
      } else {
        remaining.push(waiter);
      }
    }
    this.persistWaiters = remaining;
  }

  private enqueueWrite(): void {
    this.dirty = true;
    if (this.pending !== null) {
      return;
    }
    this.pending = this.drain().then(
      () => {
        this.pending = null;
        if (this.dirty) {
          this.enqueueWrite();
        }
      },
      () => {
        this.pending = null;
      },
    );
  }

  private async drain(): Promise<void> {
    while (this.dirty) {
      this.dirty = false;
      if (this.persistedRevision === this.revision) {
        this.resolveWaiters(this.persistedRevision);
        return;
      }
      const revisionAtStart = this.revision;
      const failures: unknown[] = [];
      if (this.savedSharedRevision < this.sharedRevision) {
        const sharedRevision = this.sharedRevision;
        try {
          await this.save(this.local && this.sharedDocument ? this.sharedDocument : serializeSettings(this.getFlat()));
          this.savedSharedRevision = sharedRevision;
          this.resolveWaiters(this.persistedRevision);
        } catch (error) {
          failures.push(error); this.rejectUnpersistedWaiters(error, "shared");
        }
      }
      if (this.local && this.savedLocalRevision < this.localRevision) {
        const localRevision = this.localRevision;
        try {
          await this.local.save(pickDeviceSettings(serializeSettings(this.getFlat())));
          this.savedLocalRevision = localRevision; this.localStorageDegraded = false;
          this.resolveWaiters(this.persistedRevision);
        } catch (error) {
          this.localStorageDegraded = true; this.local.onError?.(error);
          failures.push(error); this.rejectUnpersistedWaiters(error, "local");
        }
      }
      if (failures.length) { this.dirty = true; throw failures[0]; }
      this.persistedRevision = revisionAtStart;
      this.resolveWaiters(revisionAtStart);
      if (this.revision === this.persistedRevision) {
        this.dirty = false;
      }
    }
  }
}
