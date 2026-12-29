import { describe, expect, it } from "vitest";

import { DEFAULT_GROUP_SPEC, type GroupDimension, type GroupSpec } from "../card-grouping-settings";
import { DEFAULT_SETTINGS, type PluginSettings } from "../settings";
import { DEFAULT_TASK_GROUP, DEFAULT_TASK_SORT } from "../task-view-settings";
import { deriveRuleId } from "./box-rule-identity";
import type { CardBoxDefinition, Rule } from "./types";
import { createBoxScope, createFolderScope, createLinksScope } from "./scope";
import {
  UPDATE_INTENT_RANK,
  groupTransitionRequiresReload,
  maxIntent,
  resolveBoxesUpdateIntent,
  resolveSettingsUpdateIntent,
  type ViewUpdateIntent,
} from "./update-intent";

function createBox(overrides: Partial<CardBoxDefinition> = {}): CardBoxDefinition {
  return {
    id: "box-1",
    name: "Reading",
    rules: [],
    manualPaths: [],
    excludedPaths: [],
    pinnedPaths: [],
    sort: { field: "mtime", direction: "desc" },
    group: { ...DEFAULT_GROUP_SPEC },
    ...overrides,
  };
}

function createRule(overrides: Partial<Rule> = {}): Rule {
  const content = { folder: "Notes", includeSubfolders: true, tags: [], properties: [], ...overrides };
  return { ...content, id: overrides.id ?? deriveRuleId(content), name: overrides.name ?? "" };
}

function createSettings(): PluginSettings {
  return {
    ...DEFAULT_SETTINGS,
    sort: { ...DEFAULT_SETTINGS.sort },
    group: { ...DEFAULT_SETTINGS.group },
    taskSort: { ...DEFAULT_SETTINGS.taskSort },
    taskGroup: { ...DEFAULT_SETTINGS.taskGroup },
    filter: { tags: [...DEFAULT_SETTINGS.filter.tags], properties: [] },
    pinnedPaths: [...DEFAULT_SETTINGS.pinnedPaths],
    boxes: [createBox()],
    favorites: DEFAULT_SETTINGS.favorites.map((favorite) => ({ ...favorite })),
    sectionCollapsed: { ...DEFAULT_SETTINGS.sectionCollapsed },
    navSectionOrder: [...DEFAULT_SETTINGS.navSectionOrder],
    activeBoxId: "box-1",
  };
}

/**
 * `group` is the one conditional entry: the table records its baseline
 * (`none` -> `folder`), and the task-dimension escalation to `"reload"` is
 * covered by its own case below.
 */
const EXPECTED_INTENTS: Record<keyof PluginSettings, ViewUpdateIntent> = {
  iconDefaults: "patch",
  iconOverrides: "patch",
  recentIcons: "patch",
  emojiSkinTone: "patch",
  fileVisibility: "reload",
  sort: "reproject",
  linksSort: "reproject",
  backlinkSnippetCount: "rehydrate",
  group: "reproject",
  taskSort: "reproject",
  taskGroup: "reproject",
  filter: "reproject",
  pinnedPaths: "reproject",
  searchHistory: "patch",
  includeSubfolders: "reload",
  defaultView: "reproject",
  enhancedTaskEditing: "patch",
  autoCreatedDate: "patch",
  autoDoneDate: "patch",
  taskDateButtons: "patch",
  taskDateButtonStyle: "patch",
  taskDateHideSource: "patch",
  taskReportWeekEndDay: "patch",
  taskCopyPreserveOriginal: "patch",
  taskCompletedStyle: "patch",
  taskCardShowFile: "patch",
  taskDateColors: "patch",
  viewModeColors: "patch",
  defaultCardOpenBehavior: "patch",
  locateLinkCardOnOpen: "patch",
  dragInsertAction: "patch",
  enableHeadingDragInsert: "patch",
  cardCornerRadius: "patch",
  uiFontSize: "patch",
  uiDensity: "patch",
  cardStyle: "patch",
  cardBackgroundColor: "patch",
  cardBackgroundOverrides: "patch",
  newNoteTemplate: "patch",
  boxNewNoteFolderPath: "patch",
  templateStorageFolder: "patch",
  quickInput: "patch",
  quickInputTemplateId: "patch",
  quickInputVisibility: "patch",
  quickInputGlobalShortcut: "patch",
  quickInputWidth: "patch",
  quickInputHeight: "patch",
  quickInputColor: "patch",
  quickInputCornerRadius: "patch",
  noteTemplates: "patch",
  previewLines: "rehydrate",
  skipLeadingTags: "rehydrate",
  searchPreviewSnippetCount: "rehydrate",
  hoverPreviewWidth: "patch",
  hoverPreviewHeight: "patch",
  cardImageMode: "patch",
  cardImageFit: "patch",
  lastFolderPath: "patch",
  folderSiblingOrders: "patch",
  folderDescendingNameSorts: "patch",
  navigationSorting: "patch",
  expandedFolderPaths: "patch",
  expandedTagPaths: "patch",
  visiblePropertyKeys: "patch",
  expandedPropertyKeys: "patch",
  boxes: "reload",
  favorites: "patch",
  activeBoxId: "patch",
  navPaneWidth: "patch",
  navPaneCollapsed: "patch",
  sectionCollapsed: "patch",
  showNavItemCounts: "patch",
  navSectionOrder: "patch",
  ignoredTagSourceFolders: "patch", hiddenFolderPaths: "patch", hiddenTagPaths: "patch", hiddenNavSections: "patch",
};

function changeSetting(settings: PluginSettings, key: keyof PluginSettings): void {
  switch (key) {
    case "fileVisibility": settings.fileVisibility = "all"; break;
    case "linksSort": settings.linksSort = { ...settings.linksSort, backlinks: { field: "name", direction: "asc" } }; break;
    case "backlinkSnippetCount": settings.backlinkSnippetCount = "all"; break;
    case "sort": settings.sort = { field: "ctime", direction: "asc" }; break;
    case "taskSort": settings.taskSort = { field: "text", direction: "desc" }; break;
    case "group": settings.group = { dimension: "folder", orderBy: "name", orderDirection: "desc" }; break;
    case "taskGroup": settings.taskGroup = { dimension: "status" }; break;
    case "filter": settings.filter = { tags: ["changed"], properties: [{ key: "status", values: [{ kind: "text", value: "open" }] }] }; break;
    case "searchHistory": settings.searchHistory = ["changed"]; break;
    case "pinnedPaths": settings.pinnedPaths = ["notes/pinned.md"]; break;
    case "includeSubfolders": settings.includeSubfolders = !settings.includeSubfolders; break;
    case "iconDefaults": settings.iconDefaults = { folder: { kind: "emoji", value: "📂" } }; break;
    case "iconOverrides": settings.iconOverrides = { '["folder",""]': { kind: "emoji", value: "📂" } }; break;
    case "recentIcons": settings.recentIcons = [{ kind: "emoji", value: "📂" }]; break;
    case "emojiSkinTone": settings.emojiSkinTone = "🏽"; break;
    case "defaultView": settings.defaultView = "tasks"; break;
    case "enhancedTaskEditing": settings.enhancedTaskEditing = !settings.enhancedTaskEditing; break;
    case "autoCreatedDate": settings.autoCreatedDate = !settings.autoCreatedDate; break;
    case "autoDoneDate": settings.autoDoneDate = !settings.autoDoneDate; break;
    case "taskDateButtons": settings.taskDateButtons = "full"; break;
    case "taskDateButtonStyle": settings.taskDateButtonStyle = "dots"; break;
    case "taskDateHideSource": settings.taskDateHideSource = !settings.taskDateHideSource; break;
    case "taskDateColors": settings.taskDateColors = { ...settings.taskDateColors, created: "pink" }; break;
    case "viewModeColors": settings.viewModeColors = { ...settings.viewModeColors, cards: "pink" }; break;
    case "taskReportWeekEndDay": settings.taskReportWeekEndDay = 2; break;
    case "taskCopyPreserveOriginal": settings.taskCopyPreserveOriginal = true; break;
    case "taskCompletedStyle": settings.taskCompletedStyle = "muted"; break;
    case "taskCardShowFile": settings.taskCardShowFile = !settings.taskCardShowFile; break;
    case "defaultCardOpenBehavior": settings.defaultCardOpenBehavior = "new-tab"; break;
    case "locateLinkCardOnOpen": settings.locateLinkCardOnOpen = !settings.locateLinkCardOnOpen; break;
    case "dragInsertAction": settings.dragInsertAction = "wiki"; break;
    case "enableHeadingDragInsert": settings.enableHeadingDragInsert = !settings.enableHeadingDragInsert; break;
    case "cardCornerRadius": settings.cardCornerRadius = "compact"; break;
    case "uiFontSize": settings.uiFontSize = "large"; break;
    case "uiDensity": settings.uiDensity = "compact"; break;
    case "cardBackgroundColor": settings.cardBackgroundColor = "blue"; break;
    case "cardBackgroundOverrides": settings.cardBackgroundOverrides = { "a.md": "red" }; break;
    case "cardStyle": settings.cardStyle = "list"; break;
    case "newNoteTemplate": settings.newNoteTemplate = "tags-frontmatter"; break;
    case "boxNewNoteFolderPath": settings.boxNewNoteFolderPath = "Inbox"; break;
    case "templateStorageFolder": settings.templateStorageFolder = "Templates"; break;
    case "quickInputTemplateId": settings.quickInputTemplateId = "daily"; break;
    case "quickInput": settings.quickInput = { folderPath: "Inbox", insertPosition: "start", duplicateTitle: "number" }; break;
    case "quickInputVisibility": settings.quickInputVisibility = { ...settings.quickInputVisibility, title: !settings.quickInputVisibility.title }; break;
    case "quickInputGlobalShortcut": settings.quickInputGlobalShortcut = "Control+Shift+Q"; break;
    case "quickInputWidth": settings.quickInputWidth += 10; break;
    case "quickInputHeight": settings.quickInputHeight += 10; break;
    case "quickInputCornerRadius": settings.quickInputCornerRadius = "compact"; break;
    case "quickInputColor": settings.quickInputColor = "blue"; break;
    case "noteTemplates": settings.noteTemplates = [{ id: "daily", filePath: "Templates/Daily.md", targetFolderPath: "Daily", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm:ss" }]; break;
    case "cardImageMode": settings.cardImageMode = "off"; break;
    case "cardImageFit": settings.cardImageFit = "contain"; break;
    case "skipLeadingTags": settings.skipLeadingTags = !settings.skipLeadingTags; break;
    case "previewLines": settings.previewLines += 1; break;
    case "searchPreviewSnippetCount": settings.searchPreviewSnippetCount += 1; break;
    case "hoverPreviewWidth": settings.hoverPreviewWidth += 10; break;
    case "hoverPreviewHeight": settings.hoverPreviewHeight += 10; break;
    case "lastFolderPath": settings.lastFolderPath = "changed"; break;
    case "folderSiblingOrders": settings.folderSiblingOrders = { "": ["changed"] }; break;
    case "folderDescendingNameSorts": settings.folderDescendingNameSorts = [""]; break;
    case "navigationSorting": settings.navigationSorting = { tags: {}, propertyKeys: { mode: "desc", order: [] }, propertyValues: {}, links: ["outgoing", "backlinks"] }; break;
    case "expandedFolderPaths": settings.expandedFolderPaths = ["changed"]; break;
    case "expandedTagPaths": settings.expandedTagPaths = ["changed"]; break;
    case "visiblePropertyKeys": settings.visiblePropertyKeys = ["changed"]; break;
    case "expandedPropertyKeys": settings.expandedPropertyKeys = ["changed"]; break;
    case "boxes": settings.boxes = [createBox({ manualPaths: ["notes/member.md"] })]; break;
    case "favorites": settings.favorites = [{ kind: "folder", ref: "changed" }]; break;
    case "activeBoxId": settings.activeBoxId = null; break;
    case "navPaneWidth": settings.navPaneWidth += 1; break;
    case "navPaneCollapsed": settings.navPaneCollapsed = !settings.navPaneCollapsed; break;
    case "sectionCollapsed":
      settings.sectionCollapsed = {
        ...settings.sectionCollapsed,
        folders: !settings.sectionCollapsed.folders,
      };
      break;
    case "showNavItemCounts": settings.showNavItemCounts = !settings.showNavItemCounts; break;
    case "ignoredTagSourceFolders": settings.ignoredTagSourceFolders = ["changed"]; break;
    case "hiddenFolderPaths": settings.hiddenFolderPaths = ["changed"]; break;
    case "hiddenTagPaths": settings.hiddenTagPaths = ["changed"]; break;
    case "hiddenNavSections": settings.hiddenNavSections = ["folders"]; break;
    case "navSectionOrder": settings.navSectionOrder = ["boxes", "favorites", "folders", "tags"]; break;
    default: {
      const exhaustive: never = key;
      throw new Error(`Unhandled settings key: ${String(exhaustive)}`);
    }
  }
}

describe("update intent rank", () => {
  it("orders all four intents and returns the strongest", () => {
    expect(UPDATE_INTENT_RANK).toEqual({ patch: 0, reproject: 1, rehydrate: 2, reload: 3 });
    expect(maxIntent("patch", "reproject")).toBe("reproject");
    expect(maxIntent("rehydrate", "reproject")).toBe("rehydrate");
    expect(maxIntent("reload", "patch")).toBe("reload");
  });
});

describe("resolveSettingsUpdateIntent", () => {
  it("reprojects grain-only changes for global and box grouping", () => {
    const before = createSettings();
    before.group = { dimension: "mtime", timeGranularity: "day", orderBy: "default", orderDirection: "asc" };
    const after = { ...before, group: { ...before.group, timeGranularity: "month" as const } };
    expect(resolveSettingsUpdateIntent(before, after, createFolderScope("", true))).toBe("reproject");
    const oldBox = createBox({ group: before.group });
    const newBox = { ...oldBox, group: after.group };
    expect(resolveBoxesUpdateIntent([oldBox], [newBox], oldBox.id)).toBe("reproject");
  });
  it("returns null for semantically equal settings, including rebuilt arrays", () => {
    const previous = createSettings();
    previous.pinnedPaths = ["notes/a.md"];
    previous.filter.tags = ["tag"];
    previous.favorites = [{ kind: "folder", ref: "notes" }];
    const next = createSettings();
    next.pinnedPaths = ["notes/a.md"];
    next.filter.tags = ["tag"];
    next.favorites = [{ kind: "folder", ref: "notes" }];
    expect(resolveSettingsUpdateIntent(previous, next)).toBeNull();
  });

  it("classifies every actual settings key at its exact intent", () => {
    expect(Object.keys(EXPECTED_INTENTS).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());

    for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof PluginSettings>) {
      const previous = createSettings();
      const next = createSettings();
      changeSetting(next, key);
      expect(resolveSettingsUpdateIntent(previous, next), key).toBe(EXPECTED_INTENTS[key]);
    }
  });

  it("uses the strongest intent for multiple changed keys", () => {
    const previous = createSettings();
    const next = createSettings();
    next.sort = { field: "name", direction: "asc" };
    next.includeSubfolders = !next.includeSubfolders;
    expect(resolveSettingsUpdateIntent(previous, next)).toBe("reload");
  });

  it("resolves box changes against the supplied runtime scope", () => {
    const previous = createSettings();
    previous.boxes = [createBox({ id: "box-x" }), createBox({ id: "box-y" })];
    previous.activeBoxId = "box-y";
    const next = createSettings();
    next.boxes = [
      createBox({ id: "box-x", manualPaths: ["notes/member.md"] }),
      createBox({ id: "box-y" }),
    ];
    next.activeBoxId = "box-y";

    expect(resolveSettingsUpdateIntent(previous, next, createBoxScope("box-x"))).toBe("reload");
    expect(resolveSettingsUpdateIntent(previous, next, createBoxScope("box-y"))).toBe("patch");
    expect(resolveSettingsUpdateIntent(previous, next, createFolderScope("", true))).toBe("patch");
    expect(resolveSettingsUpdateIntent(previous, next, createLinksScope("notes/a.md", "backlinks"))).toBe("patch");
    expect(resolveSettingsUpdateIntent(previous, next, createLinksScope("notes/a.md", "outgoing"))).toBe("patch");
  });

  it("escalates a transition into the task dimension to reload, and out of it to reproject", () => {
    const withDimension = (dimension: GroupDimension): PluginSettings => {
      const settings = createSettings();
      settings.group = { dimension, orderBy: "default", orderDirection: "asc" };
      return settings;
    };

    for (const from of ["none", "folder", "tag", "box-rule"] as const) {
      expect(resolveSettingsUpdateIntent(withDimension(from), withDimension("task")), from)
        .toBe("reload");
      expect(resolveSettingsUpdateIntent(withDimension("task"), withDimension(from)), from)
        .toBe("reproject");
    }

    // Already in the task dimension: only the bucket ordering moved, and the
    // loaded records already carry their summaries.
    const previous = withDimension("task");
    const next = withDimension("task");
    next.group.orderBy = "count";
    expect(resolveSettingsUpdateIntent(previous, next)).toBe("reproject");
  });

  it("resolves active-box sort and pins per runtime box", () => {
    const previous = createSettings();
    previous.boxes = [createBox({ id: "box-x" }), createBox({ id: "box-y" })];
    const next = createSettings();
    next.boxes = [
      createBox({ id: "box-x", sort: { field: "name", direction: "asc" } }),
      createBox({ id: "box-y" }),
    ];

    expect(resolveSettingsUpdateIntent(previous, next, createBoxScope("box-x"))).toBe("reproject");
    expect(resolveSettingsUpdateIntent(previous, next, createBoxScope("box-y"))).toBe("patch");
  });
});

describe("resolveBoxesUpdateIntent", () => {
  it("returns null for identical JSON content", () => {
    expect(resolveBoxesUpdateIntent([createBox()], [createBox()], "box-1")).toBeNull();
  });

  it("returns patch when no box is active", () => {
    expect(resolveBoxesUpdateIntent([createBox()], [createBox({ name: "Renamed" })], null)).toBe("patch");
  });

  it("returns patch when the active box is missing from either side", () => {
    expect(resolveBoxesUpdateIntent([createBox()], [], "box-1")).toBe("patch");
    expect(resolveBoxesUpdateIntent([], [createBox()], "box-1")).toBe("patch");
  });

  it("returns reload when active-box membership changes", () => {
    const next = createBox({ excludedPaths: ["notes/a.md"] });
    expect(resolveBoxesUpdateIntent([createBox()], [next], "box-1")).toBe("reload");
  });

  it("returns reproject when active-box sort or pinned paths change", () => {
    const sorted = createBox({ sort: { field: "name", direction: "asc" } });
    const pinned = createBox({ pinnedPaths: ["notes/a.md"] });
    expect(resolveBoxesUpdateIntent([createBox()], [sorted], "box-1")).toBe("reproject");
    expect(resolveBoxesUpdateIntent([createBox()], [pinned], "box-1")).toBe("reproject");
  });

  it("returns patch for other box-list changes", () => {
    const renamed = createBox({ name: "Renamed" });
    expect(resolveBoxesUpdateIntent([createBox()], [renamed], "box-1")).toBe("patch");
  });

  it("reprojects when the active box's task view mode, sort, or group changes", () => {
    const previous = [createBox()];
    expect(resolveBoxesUpdateIntent(previous, [createBox({ viewMode: "tasks" })], "box-1")).toBe("patch");
    expect(resolveBoxesUpdateIntent(previous, [createBox({ taskSort: { field: "text", direction: "desc" } })], "box-1")).toBe("reproject");
    expect(resolveBoxesUpdateIntent(previous, [createBox({ taskGroup: { dimension: "status" } })], "box-1")).toBe("reproject");
    expect(resolveBoxesUpdateIntent(
      [createBox({ taskGroup: { dimension: "created", timeGranularity: "day" } })],
      [createBox({ taskGroup: { dimension: "created", timeGranularity: "week" } })],
      "box-1",
    )).toBe("reproject");
    expect(resolveBoxesUpdateIntent(previous, [createBox({ viewMode: "tasks" })], "other-box")).toBe("patch");
    expect(resolveSettingsUpdateIntent(
      { ...createSettings(), boxes: previous },
      { ...createSettings(), boxes: [createBox({ viewMode: "tasks" })] },
      createFolderScope("notes", true),
    )).toBe("patch");
    expect(resolveSettingsUpdateIntent(
      { ...createSettings(), boxes: previous },
      { ...createSettings(), boxes: [createBox({ taskSort: { field: "file", direction: "desc" } })] },
      createLinksScope("notes/a.md", "outgoing"),
    )).toBe("patch");
  });

  it("treats an absent box task view config as the resolved default", () => {
    const explicit = createBox({
      viewMode: "cards",
      taskSort: { ...DEFAULT_TASK_SORT },
      taskGroup: { ...DEFAULT_TASK_GROUP },
    });
    expect(resolveBoxesUpdateIntent([createBox()], [explicit], "box-1")).toBe("patch");
  });

  it("reprojects a global task-group granularity change", () => {
    const previous = createSettings();
    previous.taskGroup = { dimension: "created", timeGranularity: "day" };
    const next = createSettings();
    next.taskGroup = { dimension: "created", timeGranularity: "month" };
    expect(resolveSettingsUpdateIntent(previous, next, createFolderScope("notes", true))).toBe("reproject");
    expect(resolveSettingsUpdateIntent(previous, next, createBoxScope("box-1"))).toBe("reproject");
  });

  it("returns reproject when the active box's group changes", () => {
    const grouped = createBox({
      group: { dimension: "box-rule", orderBy: "name", orderDirection: "desc" },
    });
    expect(resolveBoxesUpdateIntent([createBox()], [grouped], "box-1")).toBe("reproject");
    expect(resolveBoxesUpdateIntent([createBox()], [grouped], "other-box")).toBe("patch");
  });

  it("returns reload only when the active box moves into the task dimension", () => {
    const boxWith = (dimension: GroupDimension): CardBoxDefinition =>
      createBox({ group: { dimension, orderBy: "default", orderDirection: "asc" } });

    expect(resolveBoxesUpdateIntent([boxWith("none")], [boxWith("task")], "box-1")).toBe("reload");
    expect(resolveBoxesUpdateIntent([boxWith("tag")], [boxWith("task")], "box-1")).toBe("reload");
    expect(resolveBoxesUpdateIntent([boxWith("task")], [boxWith("none")], "box-1")).toBe("reproject");
    expect(resolveBoxesUpdateIntent([boxWith("none")], [boxWith("task")], "other-box")).toBe("patch");
  });

  it("exposes one shared task-transition predicate for the reload escalation", () => {
    const spec = (dimension: GroupDimension): GroupSpec =>
      ({ dimension, orderBy: "default", orderDirection: "asc" });

    expect(groupTransitionRequiresReload(spec("none"), spec("task"))).toBe(true);
    expect(groupTransitionRequiresReload(spec("task"), spec("task"))).toBe(false);
    expect(groupTransitionRequiresReload(spec("task"), spec("folder"))).toBe(false);
    expect(groupTransitionRequiresReload(spec("none"), spec("folder"))).toBe(false);
  });

  it("returns reproject, not reload, when only a rule's name or id changes", () => {
    const previous = createBox({ rules: [createRule()] });
    const renamed = createBox({ rules: [createRule({ name: "Client work" })] });
    const reidentified = createBox({ rules: [createRule({ id: "custom" })] });

    expect(resolveBoxesUpdateIntent([previous], [renamed], "box-1")).toBe("reproject");
    expect(resolveBoxesUpdateIntent([previous], [reidentified], "box-1")).toBe("reproject");
  });

  it("still returns reload when a rule's folder changes", () => {
    const previous = createBox({ rules: [createRule()] });
    const moved = createBox({ rules: [createRule({ folder: "Archive", name: "Client work" })] });
    expect(resolveBoxesUpdateIntent([previous], [moved], "box-1")).toBe("reload");
  });

  it("returns reload when the active box's rule properties change (C4/V-D)", () => {
    const clause = { key: "status", values: [{ kind: "text" as const, value: "open" }] };
    const previous = createBox({ rules: [createRule({ properties: [clause] })] });
    const changed = createBox({
      rules: [createRule({ properties: [{ key: "status", values: [{ kind: "text", value: "done" }] }] })],
    });
    expect(resolveBoxesUpdateIntent([previous], [changed], "box-1")).toBe("reload");
    expect(resolveBoxesUpdateIntent([previous], [changed], "other-box")).toBe("patch");
  });
});

describe("note input update grades", () => {
  const template = { id: "daily", filePath: "Templates/Daily.md", targetFolderPath: "Daily", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm:ss" };
  it("patches every scope when templates are registered or unregistered", () => {
    const previous = { ...createSettings(), noteTemplates: [] };
    const next = { ...previous, noteTemplates: [template] };
    for (const scope of [createFolderScope("Notes", true), createBoxScope("box-1"), createLinksScope("Notes/A.md", "backlinks")]) {
      expect(resolveSettingsUpdateIntent(previous, next, scope)).toBe("patch");
      expect(resolveSettingsUpdateIntent(next, previous, scope)).toBe("patch");
    }
  });
  it("patches destinations, formats, registration identity and ordering without card reload", () => {
    const previous = { ...createSettings(), noteTemplates: [template, { ...template, id: "second", filePath: "Templates/Second.md" }] };
    const next = { ...previous, noteTemplates: [previous.noteTemplates[1], { ...template, id: "renamed", targetFolderPath: "Inbox", dateFormat: "YYYYMMDD", timeFormat: "HH" }] };
    expect(resolveSettingsUpdateIntent(previous, next)).toBe("patch");
    expect(resolveSettingsUpdateIntent(previous, { ...previous, noteTemplates: previous.noteTemplates.map((entry) => ({ ...entry })) })).toBeNull();
  });
});
