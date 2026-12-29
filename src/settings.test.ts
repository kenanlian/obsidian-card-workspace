import { fromRules } from "./query";
import { describe, it, expect } from "vitest";
import {
  normalizeSettings,
  mergeSettings,
  migrateSettings,
  DEFAULT_SETTINGS,
  SETTINGS_SCHEMA_VERSION,
  CARD_STYLES,
  UI_DENSITIES,
  UI_FONT_SIZES,
  type PartialPluginSettings,
  type PluginSettings,
} from "./settings";
import {
  SETTINGS_LAYER_BY_KEY,
  SETTINGS_SCHEMA_VERSION as SCHEMA_MODULE_VERSION,
  UnsupportedSettingsSchemaError,
} from "./settings-schema";
import { DEFAULT_GROUP_SPEC } from "./card-grouping-settings";
import { DEFAULT_TASK_GROUP, DEFAULT_TASK_SORT } from "./task-view-settings";
import { serializeSettings, type PersistedSettingsV3 } from "./services/SettingsStore";

// ---------------------------------------------------------------------------
// normalizeSettings — pinnedPaths handling
// ---------------------------------------------------------------------------
describe("hover preview dimensions", () => {
  it.each([undefined, null, "800", NaN, Infinity, -Infinity])("defaults invalid dimensions (%s)", (value) => {
    expect(normalizeSettings({ hoverPreviewWidth: value, hoverPreviewHeight: value }))
      .toMatchObject({ hoverPreviewWidth: 600, hoverPreviewHeight: 400 });
  });

  it("bounds dimensions and rounds finite pixels", () => {
    expect(normalizeSettings({ hoverPreviewWidth: -1, hoverPreviewHeight: 9000 }))
      .toMatchObject({ hoverPreviewWidth: 320, hoverPreviewHeight: 1200 });
    expect(normalizeSettings({ hoverPreviewWidth: 9000, hoverPreviewHeight: 0 }))
      .toMatchObject({ hoverPreviewWidth: 1600, hoverPreviewHeight: 200 });
    expect(normalizeSettings({ hoverPreviewWidth: 780.4, hoverPreviewHeight: 560.6 }))
      .toMatchObject({ hoverPreviewWidth: 780, hoverPreviewHeight: 561 });
  });
});

describe("quick input appearance", () => {
  it("defaults to a 480x400 random-tint window", () => {
    expect(normalizeSettings({})).toMatchObject({ quickInputWidth: 480, quickInputHeight: 400, quickInputColor: "random" });
  });

  it("bounds dimensions and rejects unknown colors", () => {
    expect(normalizeSettings({ quickInputWidth: 100, quickInputHeight: 9000, quickInputColor: "teal" }))
      .toMatchObject({ quickInputWidth: 320, quickInputHeight: 800, quickInputColor: "random" });
    expect(normalizeSettings({ quickInputWidth: 5000, quickInputHeight: "300", quickInputColor: "accent" }))
      .toMatchObject({ quickInputWidth: 1200, quickInputHeight: 400, quickInputColor: "accent" });
    expect(normalizeSettings({ quickInputWidth: 500.6, quickInputHeight: 240.2, quickInputColor: "cyan" }))
      .toMatchObject({ quickInputWidth: 501, quickInputHeight: 240, quickInputColor: "cyan" });
  });
});

describe("normalizeSettings — pinnedPaths", () => {
  it("normalizes invalid pinnedPaths (non-array) to empty array", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: "not-an-array",
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual([]);
  });

  it("normalizes null pinnedPaths to empty array", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: null,
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual([]);
  });

  it("normalizes undefined pinnedPaths to empty array", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: undefined,
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual([]);
  });

  it("preserves valid string-array pinnedPaths", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["folder1", "folder2"],
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual(["folder1", "folder2"]);
  });

  it("preserves empty string-array pinnedPaths", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: [],
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual([]);
  });

  it("preserves duplicate pinnedPaths entries (no dedupe in normalization)", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["folder1/note.md", "folder1/note.md", "folder2/note.md"],
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual([
      "folder1/note.md",
      "folder1/note.md",
      "folder2/note.md",
    ]);
  });

  it("filters out non-string elements from pinnedPaths array", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["folder1", 42, "folder2", null, "folder3"],
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual(["folder1", "folder2", "folder3"]);
  });

  it("filters out empty strings from pinnedPaths array", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["folder1", "", "folder2", "   ", "folder3"],
    } as unknown;

    const result = normalizeSettings(raw);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual(["folder1", "folder2", "folder3"]);
  });
});

describe("normalizeSettings — includeSubfolders and view mode", () => {
  it("defaults includeSubfolders to true when the raw value is not boolean", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      includeSubfolders: "nope",
    } as unknown;

    expect(normalizeSettings(raw).includeSubfolders).toBe(true);
  });

  it("preserves explicit includeSubfolders false", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      includeSubfolders: false,
    } as unknown;

    expect(normalizeSettings(raw).includeSubfolders).toBe(false);
  });

  it("defaults newNoteTemplate to blank when the raw value is missing or invalid", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, newNoteTemplate: undefined } as unknown).newNoteTemplate).toBe("blank");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, newNoteTemplate: "template" } as unknown).newNoteTemplate).toBe("blank");
  });

  it("preserves an explicitly configured tags-frontmatter template", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, newNoteTemplate: "tags-frontmatter" } as unknown).newNoteTemplate).toBe("tags-frontmatter");
  });

  it("drops the removed enableFileExplorerFolderClicks setting", () => {
    const normalized = normalizeSettings({
      ...DEFAULT_SETTINGS,
      enableFileExplorerFolderClicks: true,
    } as unknown) as unknown as Record<string, unknown>;

    expect(normalized.enableFileExplorerFolderClicks).toBeUndefined();
  });

  it("normalizes root lastFolderPath forms to the internal empty-string path", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, lastFolderPath: "/" }).lastFolderPath).toBe("");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, lastViewMode: "all-notes" }).lastFolderPath).toBe("");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, lastViewMode: "unexpected" }).lastFolderPath).toBe("");
  });

  it("defaults defaultCardOpenBehavior to smart when the raw value is missing or invalid", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, defaultCardOpenBehavior: undefined } as unknown).defaultCardOpenBehavior).toBe("smart");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, defaultCardOpenBehavior: "current-area" } as unknown).defaultCardOpenBehavior).toBe("smart");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, defaultCardOpenBehavior: "unexpected" } as unknown).defaultCardOpenBehavior).toBe("smart");
  });

  it("preserves each supported defaultCardOpenBehavior value", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, defaultCardOpenBehavior: "smart" } as unknown).defaultCardOpenBehavior).toBe("smart");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, defaultCardOpenBehavior: "new-tab" } as unknown).defaultCardOpenBehavior).toBe("new-tab");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, defaultCardOpenBehavior: "split-right" } as unknown).defaultCardOpenBehavior).toBe("split-right");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, defaultCardOpenBehavior: "new-window" } as unknown).defaultCardOpenBehavior).toBe("new-window");
  });

  it("defaults dragInsertAction to ask when the raw value is missing or invalid", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: undefined } as unknown).dragInsertAction).toBe("ask");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: "current-area" } as unknown).dragInsertAction).toBe("ask");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: "unexpected" } as unknown).dragInsertAction).toBe("ask");
  });

  it("preserves each supported dragInsertAction value", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: "ask" } as unknown).dragInsertAction).toBe("ask");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: "wiki" } as unknown).dragInsertAction).toBe("wiki");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: "embed" } as unknown).dragInsertAction).toBe("embed");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: "content" } as unknown).dragInsertAction).toBe("content");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, dragInsertAction: "title-content" } as unknown).dragInsertAction).toBe("title-content");
  });

  it("defaults section drag insertion off and accepts only boolean values in old and v2 settings", () => {
    expect(DEFAULT_SETTINGS.enableHeadingDragInsert).toBe(false);
    for (const value of [undefined, null, "true", 1, {}, []]) {
      expect(migrateSettings({ enableHeadingDragInsert: value }).enableHeadingDragInsert).toBe(false);
      expect(migrateSettings({ schemaVersion: 2, preferences: { enableHeadingDragInsert: value } })
        .enableHeadingDragInsert).toBe(false);
    }
    const settings = migrateSettings({ enableHeadingDragInsert: true });
    const document = serializeSettings(settings);
    expect(document.schemaVersion).toBe(3);
    expect(document.preferences.enableHeadingDragInsert).toBe(true);
    expect(migrateSettings(document).enableHeadingDragInsert).toBe(true);
  });

  it("defaults cardCornerRadius to rounded when the raw value is missing or invalid", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, cardCornerRadius: undefined } as unknown).cardCornerRadius).toBe("rounded");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, cardCornerRadius: "soft" } as unknown).cardCornerRadius).toBe("rounded");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, cardCornerRadius: 2 } as unknown).cardCornerRadius).toBe("rounded");
  });

  it("defaults the presentation presets and preserves each supported value", () => {
    const fallback = normalizeSettings({ ...DEFAULT_SETTINGS, uiFontSize: "huge", uiDensity: 2, cardStyle: undefined } as unknown);
    expect([fallback.uiFontSize, fallback.uiDensity, fallback.cardStyle]).toEqual(["default", "default", "default"]);
    for (const uiFontSize of UI_FONT_SIZES) expect(normalizeSettings({ ...DEFAULT_SETTINGS, uiFontSize }).uiFontSize).toBe(uiFontSize);
    for (const uiDensity of UI_DENSITIES) expect(normalizeSettings({ ...DEFAULT_SETTINGS, uiDensity }).uiDensity).toBe(uiDensity);
    for (const cardStyle of CARD_STYLES) expect(normalizeSettings({ ...DEFAULT_SETTINGS, cardStyle }).cardStyle).toBe(cardStyle);
  });

  it("preserves each supported cardCornerRadius value", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, cardCornerRadius: "compact" } as unknown).cardCornerRadius).toBe("compact");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, cardCornerRadius: "medium" } as unknown).cardCornerRadius).toBe("medium");
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, cardCornerRadius: "rounded" } as unknown).cardCornerRadius).toBe("rounded");
  });

  it("defaults showNavItemCounts to false when absent", () => {
    expect(normalizeSettings({}).showNavItemCounts).toBe(false);
  });

  it("defaults showNavItemCounts to false for non-boolean input and preserves true", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, showNavItemCounts: "yes" } as unknown).showNavItemCounts).toBe(false);
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, showNavItemCounts: true } as unknown).showNavItemCounts).toBe(true);
  });
});

describe("navigation expansion settings", () => {
  it("defaults additive schema-v2 fields and normalizes malformed arrays", () => {
    expect(DEFAULT_SETTINGS.expandedFolderPaths).toEqual([]);
    expect(DEFAULT_SETTINGS.expandedTagPaths).toEqual([]);
    expect(migrateSettings({ schemaVersion: 2, workspace: {} })).toMatchObject({
      expandedFolderPaths: [],
      expandedTagPaths: [],
    });
    expect(normalizeSettings({
      expandedFolderPaths: "bad",
      expandedTagPaths: [null, 3, "# Work / AI ", ""],
    } as unknown)).toMatchObject({
      expandedFolderPaths: [],
      expandedTagPaths: ["work/ai"],
    });
  });

  it("structurally normalizes, deduplicates, omits root, and sorts expansion paths", () => {
    const normalized = normalizeSettings({
      expandedFolderPaths: ["/", "", " Projects//Alpha/ ", "Projects/Alpha", "Zed"],
      expandedTagPaths: [" #Work / AI ", "work/ai", "Personal", "//"],
    });
    expect(normalized.expandedFolderPaths).toEqual(["Projects/Alpha", "Zed"]);
    expect(normalized.expandedTagPaths).toEqual(["personal", "work/ai"]);
  });

  it("threads normalized expansion through v3 serialization and flattening", () => {
    const document = serializeSettings(normalizeSettings({
      expandedFolderPaths: ["B", "A"],
      expandedTagPaths: ["Z", "a"],
    }));
    expect(document.workspace.expandedFolderPaths).toEqual(["A", "B"]);
    expect(document.workspace.expandedTagPaths).toEqual(["a", "z"]);
    expect(migrateSettings(document)).toMatchObject({
      expandedFolderPaths: ["A", "B"],
      expandedTagPaths: ["a", "z"],
    });
  });
});
describe("normalizeSettings — sort fields", () => {
  it("preserves filename sort and falls back invalid sort fields to mtime", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, sort: { field: "name", direction: "asc" } } as unknown).sort).toEqual({
      field: "name",
      direction: "asc",
    });

    expect(normalizeSettings({ ...DEFAULT_SETTINGS, sort: { field: "unexpected", direction: "asc" } } as unknown).sort).toEqual({
      field: "mtime",
      direction: "asc",
    });
  });
});


describe("search preview snippet preference", () => {
  it("defaults old flat and layered settings to two snippets independently of preview lines", () => {
    expect(normalizeSettings({ previewLines: 8 }).searchPreviewSnippetCount).toBe(2);
    expect(migrateSettings({ schemaVersion: 2, preferences: { previewLines: 3 } }).searchPreviewSnippetCount).toBe(2);
  });

  it.each([[0, 1], [1, 1], [3, 3], [5, 5], [6, 5], [2.6, 3]])(
    "normalizes %s to %s on load and update", (value, expected) => {
      expect(normalizeSettings({ searchPreviewSnippetCount: value }).searchPreviewSnippetCount).toBe(expected);
      const next = mergeSettings({ ...DEFAULT_SETTINGS, previewLines: 3 }, { searchPreviewSnippetCount: value });
      expect(next.searchPreviewSnippetCount).toBe(expected);
      expect(next.previewLines).toBe(3);
    },
  );

  it.each([null, "5", NaN, Infinity, -Infinity, {}, []])("defaults malformed values %s", (value) => {
    expect(normalizeSettings({ searchPreviewSnippetCount: value }).searchPreviewSnippetCount).toBe(2);
    expect(mergeSettings(DEFAULT_SETTINGS, { searchPreviewSnippetCount: value } as never).searchPreviewSnippetCount).toBe(2);
  });

  it("round-trips five snippets in preferences with the existing schema", () => {
    const settings = mergeSettings(DEFAULT_SETTINGS, { previewLines: 3, searchPreviewSnippetCount: 5 });
    const document = serializeSettings(settings);
    expect(document.schemaVersion).toBe(3);
    expect(document.preferences.searchPreviewSnippetCount).toBe(5);
    expect(migrateSettings(document)).toEqual(settings);
  });
});

describe("normalizeSettings — previewLines", () => {
  it("defaults previewLines to 5 when value is missing", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
    } as unknown;

    const result = normalizeSettings(raw);

    expect(result.previewLines).toBe(5);
  });

  it("clamps previewLines within inclusive bounds from 0 to 8", () => {
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, previewLines: -1 } as unknown).previewLines).toBe(0);
    for (const previewLines of [0, 1, 2]) {
      expect(normalizeSettings({ ...DEFAULT_SETTINGS, previewLines }).previewLines).toBe(previewLines);
      expect(migrateSettings({ schemaVersion: 2, preferences: { previewLines } }).previewLines).toBe(previewLines);
    }
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, previewLines: 3 } as unknown).previewLines).toBe(3);
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, previewLines: 5 } as unknown).previewLines).toBe(5);
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, previewLines: 8 } as unknown).previewLines).toBe(8);
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, previewLines: 9 } as unknown).previewLines).toBe(8);
  });

  it("falls back to default for null and non-number previewLines inputs", () => {
    const invalidValues: unknown[] = [null, "5", false, { value: 5 }, [5]];

    for (const invalidValue of invalidValues) {
      const raw = {
        ...DEFAULT_SETTINGS,
        previewLines: invalidValue,
      } as unknown;

      expect(normalizeSettings(raw).previewLines).toBe(5);
    }
  });

  it("only uses the exact previewLines key", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      previewLine: 10,
    } as unknown;

    const result = normalizeSettings(raw);

    expect(result.previewLines).toBe(5);
  });
});


describe("normalizeSettings — navSectionOrder", () => {
  const defaultOrder = ["favorites", "folders", "tags", "properties", "boxes", "links", "templates"];

  it("defaults navSectionOrder when the value is missing", () => {
    const { navSectionOrder: _omitted, ...rest } = DEFAULT_SETTINGS;
    expect(normalizeSettings(rest).navSectionOrder).toEqual(defaultOrder);
    expect(normalizeSettings({}).navSectionOrder).toEqual(defaultOrder);
  });

  it("falls back to default for null and non-array navSectionOrder inputs", () => {
    const invalidValues: unknown[] = [null, "favorites", 0, false, { folders: true }];

    for (const invalidValue of invalidValues) {
      const raw = {
        ...DEFAULT_SETTINGS,
        navSectionOrder: invalidValue,
      } as unknown;

      expect(normalizeSettings(raw).navSectionOrder).toEqual(defaultOrder);
    }
  });

  it("preserves a valid permutation", () => {
    const permutation = ["boxes", "templates", "properties", "tags", "favorites", "folders", "links"];
    const raw = {
      ...DEFAULT_SETTINGS,
      navSectionOrder: permutation,
    } as unknown;

    expect(normalizeSettings(raw).navSectionOrder).toEqual(permutation);
  });

  it("normalizes duplicates, unknown ids, and partial input", () => {
    expect(normalizeSettings({
      ...DEFAULT_SETTINGS,
      navSectionOrder: ["folders", "folders", "tags", "folders"],
    } as unknown).navSectionOrder).toEqual(["folders", "tags", "favorites", "properties", "boxes", "links", "templates"]);

    expect(normalizeSettings({
      ...DEFAULT_SETTINGS,
      navSectionOrder: ["favorites", "nope", "folders", "mystery", "tags", "boxes"],
    } as unknown).navSectionOrder).toEqual(defaultOrder);

    expect(normalizeSettings({
      ...DEFAULT_SETTINGS,
      navSectionOrder: ["boxes"],
    } as unknown).navSectionOrder).toEqual(["properties", "boxes", "favorites", "folders", "tags", "links", "templates"]);
  });

  it("inserts properties immediately before boxes for a stored old four-section order", () => {
    expect(normalizeSettings({
      ...DEFAULT_SETTINGS,
      navSectionOrder: ["favorites", "folders", "tags", "boxes"],
    } as unknown).navSectionOrder).toEqual(defaultOrder);

    expect(normalizeSettings({
      ...DEFAULT_SETTINGS,
      navSectionOrder: ["boxes", "tags", "favorites", "folders"],
    } as unknown).navSectionOrder).toEqual(["properties", "boxes", "tags", "favorites", "folders", "links", "templates"]);
  });
});


describe("search query settings boundary", () => {
  it("normalizeSettings ignores runtime search query fields", () => {
    const raw = {
      ...DEFAULT_SETTINGS,
      searchQuery: "roadmap",
    } as unknown;

    const result = normalizeSettings(raw);

    expect("searchQuery" in (result as unknown as Record<string, unknown>)).toBe(false);
  });

  it("mergeSettings ignores runtime search query fields in patch", () => {
    const result = mergeSettings(DEFAULT_SETTINGS, { searchQuery: "roadmap" } as never);

    expect("searchQuery" in (result as unknown as Record<string, unknown>)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// mergeSettings — pinnedPaths updates
// ---------------------------------------------------------------------------
describe("mergeSettings — pinnedPaths", () => {
  it("updates pinnedPaths via patch and preserves other fields", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["oldFolder"],
      includeSubfolders: false,
      sort: {
        field: "ctime",
        direction: "asc",
      },
    } as unknown;

    const patch = {
      pinnedPaths: ["newFolder1", "newFolder2"],
    } as unknown;

    const result = mergeSettings(current as never, patch as never);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual(["newFolder1", "newFolder2"]);
    expect(result.includeSubfolders).toBe(false);
    expect(result.sort.field).toBe("ctime");
    expect(result.sort.direction).toBe("asc");
  });

  it("mergeSettings preserves existing fields when pinnedPaths not in patch", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["folder1"],
      includeSubfolders: true,
      sort: {
        field: "mtime",
        direction: "desc",
      },
    } as unknown;

    const patch = {
      includeSubfolders: false,
    } as unknown;

    const result = mergeSettings(current as never, patch as never);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual(["folder1"]);
    expect(result.includeSubfolders).toBe(false);
    expect(result.sort.field).toBe("mtime");
  });

  it("clears pinnedPaths by merging with empty array", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["folder1", "folder2"],
    } as unknown;

    const patch = {
      pinnedPaths: [],
    } as unknown;

    const result = mergeSettings(current as never, patch as never);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual([]);
  });

  it("mergeSettings normalizes invalid pinnedPaths in patch to empty array", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["originalFolder"],
    } as unknown;

    const patch = {
      pinnedPaths: "invalid-not-array",
    } as unknown;

    const result = mergeSettings(current as never, patch as never);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual([]);
  });

  it("mergeSettings updates pinnedPaths while keeping filter.tags intact", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: [],
      filter: {
        tags: ["tag1", "tag2"],
      },
    } as unknown;

    const patch = {
      pinnedPaths: ["newFolder"],
    } as unknown;

    const result = mergeSettings(current as never, patch as never);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual(["newFolder"]);
    expect(result.filter.tags).toEqual(["tag1", "tag2"]);
  });

  it("mergeSettings updates pinnedPaths while keeping sort intact", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: [],
      sort: {
        field: "ctime",
        direction: "asc",
      },
    } as unknown;

    const patch = {
      pinnedPaths: ["newFolder"],
    } as unknown;

    const result = mergeSettings(current as never, patch as never);

    expect((result as unknown as { pinnedPaths: string[] }).pinnedPaths).toEqual(["newFolder"]);
    expect(result.sort.field).toBe("ctime");
    expect(result.sort.direction).toBe("asc");
  });

  it("updates includeSubfolders while preserving pinned paths and filter tags", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["notes/pinned.md"],
      filter: {
        tags: ["active"],
      },
      includeSubfolders: true,
    } as unknown;

    const result = mergeSettings(current as never, { includeSubfolders: false } as never);

    expect(result.includeSubfolders).toBe(false);
    expect(result.pinnedPaths).toEqual(["notes/pinned.md"]);
    expect(result.filter.tags).toEqual(["active"]);
  });

  it("updates newNoteTemplate while preserving unrelated settings", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      pinnedPaths: ["notes/pinned.md"],
      filter: {
        tags: ["active"],
        properties: [],
      },
      includeSubfolders: true,
    };

    const result = mergeSettings(current, { newNoteTemplate: "blank" });

    expect(result.newNoteTemplate).toBe("blank");
    expect(result.pinnedPaths).toEqual(["notes/pinned.md"]);
    expect(result.filter.tags).toEqual(["active"]);
    expect(result.includeSubfolders).toBe(true);
  });
});


describe("mergeSettings — previewLines", () => {
  it("updates previewLines while preserving unrelated settings fields", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      sort: {
        field: "ctime",
        direction: "asc",
      },
      filter: {
        tags: ["tag-a", "tag-b"],
      },
      pinnedPaths: ["folder/note-1.md", "folder/note-2.md"],
      includeSubfolders: false,
      lastFolderPath: "",
    } as unknown;

    const result = mergeSettings(current as never, { previewLines: 8 });

    expect(result.previewLines).toBe(8);
    expect(result.sort.field).toBe("ctime");
    expect(result.sort.direction).toBe("asc");
    expect(result.filter.tags).toEqual(["tag-a", "tag-b"]);
    expect(result.pinnedPaths).toEqual(["folder/note-1.md", "folder/note-2.md"]);
    expect(result.includeSubfolders).toBe(false);
    expect(result.defaultView).toBe("cards");
    expect(result.lastFolderPath).toBe("");
  });

  it("normalizes previewLines in patch within inclusive bounds from 0 to 8", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { previewLines: -1 }).previewLines).toBe(0);
    for (const previewLines of [0, 1, 2]) {
      expect(mergeSettings(DEFAULT_SETTINGS, { previewLines }).previewLines).toBe(previewLines);
    }
    expect(mergeSettings(DEFAULT_SETTINGS, { previewLines: 3 }).previewLines).toBe(3);
    expect(mergeSettings(DEFAULT_SETTINGS, { previewLines: 5 }).previewLines).toBe(5);
    expect(mergeSettings(DEFAULT_SETTINGS, { previewLines: 8 }).previewLines).toBe(8);
    expect(mergeSettings(DEFAULT_SETTINGS, { previewLines: 9 }).previewLines).toBe(8);
  });

  it("falls back to default when patch.previewLines is null or non-number", () => {
    const invalidValues: unknown[] = [null, "5", true, { value: 5 }, [5]];

    for (const invalidValue of invalidValues) {
      const patch = {
        previewLines: invalidValue,
      } as unknown;

      expect(mergeSettings(DEFAULT_SETTINGS, patch as never).previewLines).toBe(5);
    }
  });

  it("only accepts previewLines key in patch", () => {
    const patch = {
      previewLine: 10,
    } as unknown;

    const result = mergeSettings(DEFAULT_SETTINGS, patch as never);

    expect(result.previewLines).toBe(5);
  });
});


describe("mergeSettings — navSectionOrder", () => {
  it("replaces navSectionOrder wholesale and leaves sectionCollapsed intact", () => {
    const current: PluginSettings = {
      ...DEFAULT_SETTINGS,
      navSectionOrder: ["folders", "tags", "properties", "boxes", "favorites"],
      sectionCollapsed: { favorites: true, folders: true, tags: false, properties: false, boxes: true, templates: false, links: false },
      previewLines: 8,
      includeSubfolders: false,
    };

    const next: PluginSettings["navSectionOrder"] = ["boxes", "tags", "folders", "favorites"];
    const result = mergeSettings(current, { navSectionOrder: next });

    expect(result.navSectionOrder).toEqual(["properties", "boxes", "tags", "folders", "favorites", "links", "templates"]);
    expect(result.sectionCollapsed).toEqual({
      favorites: true, folders: true, tags: false, properties: false, boxes: true, templates: false, links: false,
    });
    expect(result.previewLines).toBe(8);
    expect(result.includeSubfolders).toBe(false);
  });

  it("normalizes a partial or invalid navSectionOrder patch", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { navSectionOrder: ["boxes"] }).navSectionOrder)
      .toEqual(["properties", "boxes", "favorites", "folders", "tags", "links", "templates"]);

    const patch = { navSectionOrder: null } as unknown;
    expect(mergeSettings(DEFAULT_SETTINGS, patch as never).navSectionOrder)
      .toEqual(["favorites", "folders", "tags", "properties", "boxes", "links", "templates"]);
  });
});


describe("mergeSettings — defaultCardOpenBehavior", () => {
  it("updates defaultCardOpenBehavior while preserving unrelated settings fields", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      previewLines: 8,
      pinnedPaths: ["folder/note-1.md"],
      includeSubfolders: false,
    };

    const result = mergeSettings(current, { defaultCardOpenBehavior: "split-right" });

    expect(result.defaultCardOpenBehavior).toBe("split-right");
    expect(result.previewLines).toBe(8);
    expect(result.pinnedPaths).toEqual(["folder/note-1.md"]);
    expect(result.includeSubfolders).toBe(false);
  });

  it("normalizes invalid defaultCardOpenBehavior patches back to smart", () => {
    const result = mergeSettings(DEFAULT_SETTINGS, { defaultCardOpenBehavior: "current-area" } as never);

    expect(result.defaultCardOpenBehavior).toBe("smart");
  });

  it("updates cardCornerRadius while preserving unrelated settings fields", () => {
    const current = {
      ...DEFAULT_SETTINGS,
      cardCornerRadius: "compact" as const,
      previewLines: 8,
      pinnedPaths: ["folder/note-1.md"],
      includeSubfolders: false,
    };

    const result = mergeSettings(current, { cardCornerRadius: "rounded" });

    expect(result.cardCornerRadius).toBe("rounded");
    expect(result.previewLines).toBe(8);
    expect(result.pinnedPaths).toEqual(["folder/note-1.md"]);
    expect(result.includeSubfolders).toBe(false);
  });

  it("normalizes invalid cardCornerRadius patches back to rounded", () => {
    const result = mergeSettings(DEFAULT_SETTINGS, { cardCornerRadius: "soft" } as never);

    expect(result.cardCornerRadius).toBe("rounded");
  });
});

describe("card box settings normalization", () => {
  it("defaults to empty boxes and null active box", () => {
    const result = normalizeSettings({});
    expect(result.boxes).toEqual([]);
    expect(result.activeBoxId).toBeNull();
  });

  it("drops invalid boxes and dedupes ids", () => {
    const result = normalizeSettings({
      boxes: [
        { id: "a", name: "A" },
        { id: "", name: "no-id" },
        { id: "a", name: "duplicate" },
        "not-an-object",
      ],
    } as never);

    expect(result.boxes.map((box) => box.id)).toEqual(["a"]);
    expect(result.boxes[0].name).toBe("A");
    expect(result.boxes[0].rules).toEqual([]);
    expect(result.boxes[0].sort).toEqual({ field: "mtime", direction: "desc" });
  });

  it("enforces the manual/excluded disjoint invariant", () => {
    const result = normalizeSettings({
      boxes: [
        {
          id: "a",
          name: "A",
          manualPaths: ["shared.md", "manual.md"],
          excludedPaths: ["shared.md", "excluded.md"],
        },
      ],
    } as never);

    expect(result.boxes[0].manualPaths).toEqual(["shared.md", "manual.md"]);
    expect(result.boxes[0].excludedPaths).toEqual(["excluded.md"]);
  });

  it("normalizes rule folders and tags", () => {
    const result = normalizeSettings({
      boxes: [
        {
          id: "a",
          name: "A",
          rules: [
            { folder: "/", includeSubfolders: false, tags: ["#Wip", "", 5] },
            "bad-rule",
          ],
        },
      ],
    } as never);

    expect(result.boxes[0].rules).toEqual([
      {
        folder: "",
        includeSubfolders: false,
        tags: ["#Wip"],
        properties: [],
        id: "r:|false|#Wip",
        name: "",
      },
    ]);
  });

  it("falls back to null activeBoxId when it does not match a box", () => {
    expect(normalizeSettings({ boxes: [{ id: "a", name: "A" }], activeBoxId: "ghost" } as never).activeBoxId).toBeNull();
    expect(normalizeSettings({ boxes: [{ id: "a", name: "A" }], activeBoxId: "a" } as never).activeBoxId).toBe("a");
  });
});

describe("card box rule property clauses", () => {
  const statusClause = { key: "status", values: [{ kind: "text", value: "open" }] };

  it("defaults rule properties to an empty array when absent (V-C)", () => {
    const result = normalizeSettings({
      boxes: [{ id: "a", name: "A", rules: [{ folder: "P", tags: [] }] }],
    } as never);
    expect(result.boxes[0]?.rules[0]?.properties).toEqual([]);
    expect(result.boxes[0]?.rules[0]?.id).toBe("r:P|true|");
  });

  it("parses valid clauses and drops malformed ones (V-C)", () => {
    const result = normalizeSettings({
      boxes: [{
        id: "a",
        name: "A",
        rules: [{
          folder: "P",
          tags: [],
          properties: [
            { key: "Status", values: [{ kind: "text", value: "open" }, { kind: "nonsense" }] },
            { key: "", values: [{ kind: "missing" }] },
            { key: "priority", values: [] },
            "not-a-clause",
          ],
        }],
      }],
    } as never);

    expect(result.boxes[0]?.rules[0]?.properties).toEqual([
      { key: "status", values: [{ kind: "text", value: "open" }] },
    ]);
  });

  it("keeps clauses whose key is not a visible property key (C1/V-C)", () => {
    const result = normalizeSettings({
      visiblePropertyKeys: ["priority"],
      boxes: [{
        id: "a",
        name: "A",
        rules: [{ folder: "P", tags: [], properties: [statusClause] }],
      }],
    } as never);

    // Rule clauses are authored data: unlike workspace filter.properties they
    // are never trimmed by visiblePropertyKeys.
    expect(result.boxes[0]?.rules[0]?.properties).toEqual([statusClause]);
    expect(result.filter.properties).toEqual([]);
  });

  it("round-trips rule clauses through serialization and keeps them independent of workspace filters (S3/V-C)", () => {
    const settings = mergeSettings(DEFAULT_SETTINGS, {
      visiblePropertyKeys: ["priority", "status"],
      filter: { properties: [{ key: "priority", values: [{ kind: "missing" }] }] },
      boxes: [{
        id: "a",
        name: "A",
        rules: [{
          folder: "Projects",
          includeSubfolders: false,
          tags: ["work"],
          id: "r:Projects|false|work",
          name: "",
          properties: [
            { key: "status", values: [{ kind: "number", value: 1 }, { kind: "boolean", value: true }] },
          ],
        }],
        manualPaths: [],
        excludedPaths: [],
        pinnedPaths: [],
        sort: { field: "name", direction: "asc" },
        group: DEFAULT_GROUP_SPEC,
      }],
    });

    const restored = migrateSettings(JSON.parse(JSON.stringify(serializeSettings(settings))));
    expect(restored.boxes[0].query).toEqual(fromRules(settings.boxes[0].rules));
    expect(restored.filter.properties).toEqual([{ key: "priority", values: [{ kind: "missing" }] }]);

    // A different workspace filter or visible-key set never rewrites baked clauses.
    const other = mergeSettings(restored, {
      visiblePropertyKeys: ["other"],
      filter: { properties: [{ key: "other", values: [{ kind: "text", value: "x" }] }] },
    });
    expect(other.boxes[0].query).toEqual(restored.boxes[0].query);
    expect(migrateSettings(serializeSettings(other)).boxes[0].query)
      .toEqual(restored.boxes[0].query);
  });

  it("strips rule properties under the legacy whitelist while keeping folder/tags/id (route A/V-U)", () => {
    const serialized = {
      folder: "Projects",
      includeSubfolders: false,
      tags: ["a", "b"],
      properties: [{ key: "status", values: [{ kind: "text", value: "open" }] }],
      id: 'r:Projects|false|a,b|[["status",["[\\"t\\",\\"open\\"]"]]]',
      name: "Client work",
    };

    // Pre-feature normalizeRule rebuilt rules from a fixed field whitelist;
    // simulate that downgrade to pin the controlled-degradation promise.
    const legacy = {
      folder: typeof serialized.folder === "string" ? (serialized.folder === "/" ? "" : serialized.folder) : "",
      includeSubfolders: typeof serialized.includeSubfolders === "boolean" ? serialized.includeSubfolders : true,
      tags: Array.isArray(serialized.tags)
        ? serialized.tags.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
        : [],
      id: typeof serialized.id === "string" ? serialized.id.trim() : "",
      name: typeof serialized.name === "string" ? serialized.name.trim() : "",
    };
    expect(legacy).toEqual({
      folder: "Projects",
      includeSubfolders: false,
      tags: ["a", "b"],
      id: 'r:Projects|false|a,b|[["status",["[\\"t\\",\\"open\\"]"]]]',
      name: "Client work",
    });
    expect("properties" in legacy).toBe(false);

    // The upgrade half: the current normalizer keeps the clauses by value.
    const restored = normalizeSettings({
      boxes: [{ id: "a", name: "A", rules: [serialized] }],
    } as never);
    expect(restored.boxes[0]?.rules[0]?.properties).toEqual([
      { key: "status", values: [{ kind: "text", value: "open" }] },
    ]);
    expect(restored.boxes[0]?.rules[0]?.id).toBe('r:Projects|false|a,b|[["status",["[\\"t\\",\\"open\\"]"]]]');
  });
});

describe("card grouping settings normalization", () => {
  it("restores visible property groups independently and clears hidden references", () => {
    const boxes = [{ id: "a", name: "A", group: { dimension: "property", propertyKey: " Status " } }];
    const visible = normalizeSettings({ visiblePropertyKeys: ["status"],
      group: { dimension: "property", propertyKey: "status" }, boxes } as never);
    expect(visible.group).toMatchObject({ dimension: "property", propertyKey: "status" });
    expect(visible.boxes[0].group).toMatchObject({ dimension: "property", propertyKey: "status" });
    const restored = migrateSettings(serializeSettings(visible));
    expect(restored.group).toMatchObject({ dimension: "property", propertyKey: "status" });
    expect(restored.boxes[0].group).toMatchObject({ dimension: "property", propertyKey: "status" });
    const hidden = mergeSettings(visible, { visiblePropertyKeys: [] });
    expect(hidden.group.dimension).toBe("none");
    expect(hidden.boxes[0].group.dimension).toBe("none");
  });
  it("defaults a v2 document with no preferences.group to the ungrouped spec", () => {
    const result = migrateSettings({
      schemaVersion: 2,
      preferences: { previewLines: 7 },
    });
    expect(result.group).toEqual(DEFAULT_GROUP_SPEC);
  });

  it("defaults a v1 flat document with no group to the ungrouped spec", () => {
    expect(migrateSettings({ lastFolderPath: "Projects" }).group).toEqual(DEFAULT_GROUP_SPEC);
  });

  it("rejects null, string, and out-of-domain group values", () => {
    expect(normalizeSettings({ group: null } as never).group).toEqual(DEFAULT_GROUP_SPEC);
    expect(normalizeSettings({ group: "folder" } as never).group).toEqual(DEFAULT_GROUP_SPEC);
    expect(normalizeSettings({ group: { dimension: "author" } } as never).group)
      .toEqual(DEFAULT_GROUP_SPEC);
  });

  it("keeps a valid group spec on the flat read view", () => {
    expect(normalizeSettings({
      group: { dimension: "task", orderBy: "count", orderDirection: "desc" },
    } as never).group).toEqual({ dimension: "task", orderBy: "count", orderDirection: "desc" });
  });

  it("normalizes a box with no group to ungrouped rather than inheriting the global group", () => {
    const result = normalizeSettings({
      group: { dimension: "folder", orderBy: "name", orderDirection: "desc" },
      boxes: [{ id: "a", name: "A" }],
    } as never);

    expect(result.group).toEqual({ dimension: "folder", orderBy: "name", orderDirection: "desc" });
    expect(result.boxes[0].group).toEqual(DEFAULT_GROUP_SPEC);
  });

  it("derives a missing rule id from rule content", () => {
    const result = normalizeSettings({
      boxes: [{
        id: "a",
        name: "A",
        rules: [{ folder: "Projects", includeSubfolders: false, tags: ["b", "a"] }],
      }],
    } as never);

    expect(result.boxes[0].rules[0].id).toBe("r:Projects|false|a,b");
  });

  it("re-derives then index-suffixes rules that share an explicit id", () => {
    const result = normalizeSettings({
      boxes: [{
        id: "a",
        name: "A",
        rules: [
          { folder: "Projects", includeSubfolders: true, tags: [], id: "dup" },
          { folder: "Archive", includeSubfolders: true, tags: [], id: "dup" },
          { folder: "Projects", includeSubfolders: true, tags: [], id: "dup" },
          { folder: "Projects", includeSubfolders: true, tags: [], id: "dup" },
        ],
      }],
    } as never);

    const ids = result.boxes[0].rules.map((rule) => rule.id);
    expect(ids).toEqual([
      "dup",
      "r:Archive|true|",
      "r:Projects|true|",
      "r:Projects|true|#3",
    ]);
    expect(new Set(ids).size).toBe(4);
  });

  it("keeps advancing the suffix when the indexed candidate is also taken", () => {
    // A hand-edited box can carry an explicit id equal to the candidate the
    // fallback would generate; accepting it blindly emits the same id twice and
    // silently merges two rules into one box-rule group.
    const result = normalizeSettings({
      boxes: [{
        id: "a",
        name: "A",
        rules: [
          { folder: "Projects", includeSubfolders: true, tags: [], id: "r:Projects|true|" },
          { folder: "Projects", includeSubfolders: true, tags: [], id: "r:Projects|true|#1" },
          { folder: "Projects", includeSubfolders: true, tags: [], id: "r:Projects|true|" },
        ],
      }],
    } as never);

    const ids = result.boxes[0].rules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual([
      "r:Projects|true|",
      "r:Projects|true|#1",
      "r:Projects|true|#2",
    ]);
  });

  it("trims a rule name and defaults it to the empty string", () => {
    const result = normalizeSettings({
      boxes: [{
        id: "a",
        name: "A",
        rules: [
          { folder: "P", tags: [], name: "  Client work  " },
          { folder: "Q", tags: [], name: 5 },
        ],
      }],
    } as never);

    expect(result.boxes[0].rules.map((rule) => rule.name)).toEqual(["Client work", ""]);
  });

  it("adds grouping, rule identities, and missing preference defaults when re-serializing a v2 document", () => {
    const persisted = {
      schemaVersion: 2,
      preferences: {
        sort: { field: "name", direction: "asc" },
        includeSubfolders: false,
        defaultView: "cards",
        defaultCardOpenBehavior: "new-tab",
        dragInsertAction: "wiki",
        cardCornerRadius: "compact",
        newNoteTemplate: "blank",
        previewLines: 8,
        showNavItemCounts: true,
        navSectionOrder: ["boxes", "tags", "folders", "favorites"],
      },
      workspace: {
        lastFolderPath: "Projects",
        expandedFolderPaths: ["Projects"],
        expandedTagPaths: ["work"],
        activeBoxId: "box-1",
        filterTags: ["work"],
        navPaneWidth: 200,
        navPaneCollapsed: true,
        sectionCollapsed: { favorites: true, folders: true, tags: false, boxes: true },
      },
      userData: {
        boxes: [{
          id: "box-1",
          name: "Inbox",
          rules: [{ folder: "Projects", includeSubfolders: true, tags: ["work"] }],
          manualPaths: ["Projects/A.md"],
          excludedPaths: ["Projects/B.md"],
          pinnedPaths: ["Projects/A.md"],
          sort: { field: "mtime", direction: "desc" },
        }],
        favorites: [{ kind: "folder", ref: "Projects" }],
        pinnedPaths: ["Projects/a.md"],
      },
    };

    // Upgrading a pre-grouping vault adds grouping/rule identities and defaults
    // for newer preferences and workspace fields while preserving authored data.
    // Rule identity is written unconditionally: C11's downgrade path re-derives
    // a dropped id and falls back for a dropped name, which presumes both are
    // normally persisted.
    const { rules, ...box } = persisted.userData.boxes[0];
    expect(serializeSettings(migrateSettings(persisted))).toEqual({
      ...persisted,
      schemaVersion: 3,
      preferences: {
        ...persisted.preferences,
        iconDefaults: {},
        emojiSkinTone: "",
        cardBackgroundColor: "theme",
        fileVisibility: "supported",
        linksSort: DEFAULT_SETTINGS.linksSort, backlinkSnippetCount: 3,
        cardImageMode: "right", cardImageFit: "cover",
        uiFontSize: "default", uiDensity: "default", cardStyle: "default",
        group: DEFAULT_GROUP_SPEC,
        taskSort: { field: "due", direction: "asc" },
        taskGroup: { dimension: "none" },
        locateLinkCardOnOpen: false,
        enableHeadingDragInsert: false,
        enhancedTaskEditing: false,
        autoCreatedDate: false,
        autoDoneDate: false,
        taskDateButtons: "compact",
        taskDateButtonStyle: "chips",
        taskDateHideSource: false,
        taskReportWeekEndDay: 4,
        taskCopyPreserveOriginal: false,
        taskCompletedStyle: "none",
        taskCardShowFile: false,
        taskDateColors: DEFAULT_SETTINGS.taskDateColors,
        viewModeColors: DEFAULT_SETTINGS.viewModeColors,
        boxNewNoteFolderPath: "",
        quickInput: DEFAULT_SETTINGS.quickInput,
        quickInputTemplateId: null,
        quickInputVisibility: DEFAULT_SETTINGS.quickInputVisibility,
        quickInputGlobalShortcut: "",
        quickInputWidth: 480, quickInputHeight: 400, quickInputColor: "random", quickInputCornerRadius: "rounded",
        templateStorageFolder: DEFAULT_SETTINGS.templateStorageFolder,
        searchPreviewSnippetCount: 2,
        skipLeadingTags: false,
        hoverPreviewWidth: 600,
        hoverPreviewHeight: 400,
        navSectionOrder: ["properties", "boxes", "tags", "folders", "favorites", "links", "templates"],
        hiddenNavSections: [],
        visiblePropertyKeys: [],
      },
      workspace: {
        ...persisted.workspace,
        expandedPropertyKeys: [],
        filterProperties: [],
        sectionCollapsed: { ...persisted.workspace.sectionCollapsed, properties: false, templates: false, links: false },
      },
      userData: {
        ignoredTagSourceFolders: [], hiddenFolderPaths: [], hiddenTagPaths: [],
        folderSiblingOrders: {},
        folderDescendingNameSorts: [],
        navigationSorting: DEFAULT_SETTINGS.navigationSorting,
        ...persisted.userData,
        iconOverrides: {},
        recentIcons: [],
        cardBackgroundOverrides: {},
        searchHistory: [],
        noteTemplates: [],
        boxes: [{
          ...box,
          query: fromRules([{
            ...rules[0],
            properties: [],
            id: "r:Projects|true|work",
            name: "",
          }]),
          group: DEFAULT_GROUP_SPEC,
        }],
      },
    });
  });
});

describe("favorites settings normalization", () => {
  it("defaults to an empty list and an expanded section", () => {
    const result = normalizeSettings({});
    expect(result.favorites).toEqual([]);
    expect(result.sectionCollapsed.favorites).toBe(false);
  });

  it("persists the section collapse flag", () => {
    expect(normalizeSettings({ favoritesSectionCollapsed: true } as never).sectionCollapsed.favorites).toBe(true);
    expect(normalizeSettings({ favoritesSectionCollapsed: "yes" } as never).sectionCollapsed.favorites).toBe(false);
  });

  it("drops non-objects, unknown kinds, non-string refs, and empty tag refs", () => {
    const result = normalizeSettings({
      favorites: [
        "not-an-object",
        null,
        { kind: "note", ref: "A.md" },
        { kind: "file", ref: 5 },
        { kind: "tag", ref: "  " },
        { kind: "box", ref: "" },
        { kind: "file", ref: "A.md" },
      ],
    } as never);

    expect(result.favorites).toEqual([{ kind: "file", ref: "A.md" }]);
  });

  it("dedupes on kind plus normalized ref while keeping first-seen order", () => {
    const result = normalizeSettings({
      favorites: [
        { kind: "tag", ref: "#Work" },
        { kind: "tag", ref: "work" },
        { kind: "folder", ref: "Projects/" },
        { kind: "folder", ref: "Projects" },
      ],
    } as never);

    expect(result.favorites).toEqual([
      { kind: "tag", ref: "work" },
      { kind: "folder", ref: "Projects" },
    ]);
  });

  it("keeps the vault-root folder ref", () => {
    const result = normalizeSettings({ favorites: [{ kind: "folder", ref: "/" }] } as never);
    expect(result.favorites).toEqual([{ kind: "folder", ref: "" }]);
  });

  it("persists a mixed input's array order verbatim as the manual order", () => {
    const result = normalizeSettings({
      favorites: [
        { kind: "box", ref: "box-1" },
        { kind: "tag", ref: "#Work/AI" },
        { kind: "file", ref: "Notes/A.md" },
        { kind: "folder", ref: "Projects" },
      ],
    } as never);

    // No kind regrouping: the array order is the user's manual drag order and
    // the navigation projection does the folder/file/tag/box grouping at display.
    expect(result.favorites).toEqual([
      { kind: "box", ref: "box-1" },
      { kind: "tag", ref: "work/ai" },
      { kind: "file", ref: "Notes/A.md" },
      { kind: "folder", ref: "Projects" },
    ]);
  });
});

describe("migrateSettings — V47 schema versions", () => {
  it("migrates v0 lastViewMode all-notes to vault-root lastFolderPath", () => {
    expect(migrateSettings({ lastViewMode: "all-notes" }).lastFolderPath).toBe("");
    expect(migrateSettings({ lastViewMode: "all-notes", lastFolderPath: 12 }).lastFolderPath).toBe("");
    expect("lastViewMode" in migrateSettings({ lastViewMode: "all-notes" })).toBe(false);
    expect(migrateSettings({ lastViewMode: "all-notes" }).navSectionOrder).toEqual([
      "favorites", "folders", "tags", "properties", "boxes", "links", "templates",
    ]);
  });

  it("migrates a v1 flat document including boxes, favorites, pins, and section collapse", () => {
    const result = migrateSettings({
      lastFolderPath: "Projects",
      pinnedPaths: ["Projects/a.md"],
      folderSectionCollapsed: true,
      tagSectionCollapsed: true,
      boxSectionCollapsed: false,
      favoritesSectionCollapsed: true,
      boxes: [{ id: "box-1", name: "Inbox" }],
      favorites: [{ kind: "folder", ref: "Projects" }],
      activeBoxId: "box-1",
      filter: { tags: ["work"] },
    });

    expect(result).toMatchObject({
      lastFolderPath: "Projects",
      pinnedPaths: ["Projects/a.md"],
      sectionCollapsed: { folders: true, tags: true, boxes: false, favorites: true },
      activeBoxId: "box-1",
      filter: { tags: ["work"] },
    });
    expect(result.boxes).toEqual([
      expect.objectContaining({ id: "box-1", name: "Inbox" }),
    ]);
    expect(result.favorites).toEqual([{ kind: "folder", ref: "Projects" }]);
    expect("lastViewMode" in result).toBe(false);
    expect(result.navSectionOrder).toEqual(["favorites", "folders", "tags", "properties", "boxes", "links", "templates"]);
  });

  it("is idempotent for v2 documents and round-trips through serializeSettings", () => {
    const v2 = {
      schemaVersion: 2,
      leftover: "drop-me",
      preferences: {
        sort: { field: "name", direction: "asc" },
        includeSubfolders: false,
        previewLines: 8,
        showNavItemCounts: true,
        navSectionOrder: ["boxes", "tags", "folders", "favorites"],
      },
      workspace: {
        lastFolderPath: "Projects",
        activeBoxId: "box-1",
        filterTags: ["work"],
        navPaneWidth: 200,
        navPaneCollapsed: true,
        sectionCollapsed: { favorites: true, folders: true, tags: false, boxes: true },
      },
      userData: {
        boxes: [{ id: "box-1", name: "Inbox" }],
        favorites: [{ kind: "folder", ref: "Projects" }],
        pinnedPaths: ["Projects/a.md"],
      },
    };

    const once = migrateSettings(v2);
    expect(migrateSettings(once)).toEqual(once);
    expect(migrateSettings(serializeSettings(once))).toEqual({
      ...once, boxes: [{ ...once.boxes[0], query: fromRules([]) }],
    });
    expect(serializeSettings(once).schemaVersion).toBe(3);
    expect(serializeSettings(once).workspace.sectionCollapsed).toEqual({
      favorites: true, folders: true, tags: false, properties: false, boxes: true, templates: false, links: false,
    });
    expect(serializeSettings(once).preferences.navSectionOrder).toEqual([
      "properties", "boxes", "tags", "folders", "favorites", "links", "templates",
    ]);
    expect(once.activeBoxId).toBe("box-1");
    expect(once.filter.tags).toEqual(["work"]);
    expect(once.sectionCollapsed).toEqual({
      favorites: true, folders: true, tags: false, properties: false, boxes: true, templates: false, links: false,
    });
    expect(once.navSectionOrder).toEqual(["properties", "boxes", "tags", "folders", "favorites", "links", "templates"]);
  });

  it("produces byte-identical v3 writes after v2 migration", () => {
    const v2 = {
      schemaVersion: 2,
      preferences: {
        sort: { field: "name", direction: "asc" },
        includeSubfolders: false,
        previewLines: 8,
        showNavItemCounts: true,
        navSectionOrder: ["boxes", "tags", "folders", "favorites"],
      },
      workspace: {
        lastFolderPath: "Projects",
        activeBoxId: "box-1",
        filterTags: ["work"],
        navPaneWidth: 200,
        navPaneCollapsed: true,
        sectionCollapsed: { favorites: true, folders: true, tags: false, boxes: true },
      },
      userData: {
        boxes: [{ id: "box-1", name: "Inbox" }],
        favorites: [{ kind: "folder", ref: "Projects" }],
        pinnedPaths: ["Projects/a.md"],
      },
    };

    const serializedOnce = serializeSettings(migrateSettings(v2));
    const serializedTwice = serializeSettings(migrateSettings(serializedOnce));

    // Re-serialization must be a fixed point: a persisted file rewritten by a
    // later load is byte-identical, not merely semantically equivalent.
    expect(JSON.stringify(serializedTwice)).toBe(JSON.stringify(serializedOnce));
    // Pinned against the canonical pre-Phase-0 emission order rather than
    // toEqual, which ignores key order and would accept a silently reordered
    // payload that rewrites every synced vault's data.json on first load.
    expect(JSON.stringify(serializedOnce.workspace.sectionCollapsed)).toBe(
      JSON.stringify({ favorites: true, folders: true, tags: false, properties: false, boxes: true, templates: false, links: false }),
    );
  });

  it("discards unrecognized top-level keys from v1 and v2 documents", () => {
    const v1 = migrateSettings({
      ...DEFAULT_SETTINGS,
      unknownTop: 1,
      searchQuery: "roadmap",
    });
    expect(v1).not.toHaveProperty("unknownTop");
    expect(v1).not.toHaveProperty("searchQuery");

    const v2 = migrateSettings({
      schemaVersion: 2,
      leftover: true,
      preferences: { previewLines: 6, unknownPref: 1 },
      workspace: { extra: "nope" },
    });
    expect(v2).not.toHaveProperty("leftover");
    expect(v2).not.toHaveProperty("unknownPref");
    expect(v2).not.toHaveProperty("extra");
    expect(v2.previewLines).toBe(6);
  });

  it("normalizes malformed preferences.navSectionOrder without changing schemaVersion", () => {
    const loaded = migrateSettings({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      preferences: { navSectionOrder: ["boxes", "boxes", "nope"] },
    });
    expect(loaded.navSectionOrder).toEqual(["properties", "boxes", "favorites", "folders", "tags", "links", "templates"]);
    expect(serializeSettings(loaded).schemaVersion).toBe(3);
  });

  it("fills missing v2 layers from DEFAULT_SETTINGS", () => {
    expect(migrateSettings({ schemaVersion: 2 })).toEqual(DEFAULT_SETTINGS);
    expect(
      migrateSettings({
        schemaVersion: 2,
        preferences: { previewLines: 7 },
      }),
    ).toEqual({ ...DEFAULT_SETTINGS, previewLines: 7 });
  });

  it("keeps PartialPluginSettings deep-partial for sort, task sort, and filter", () => {
    const current = mergeSettings(DEFAULT_SETTINGS, { taskSort: { field: "due", direction: "desc" } });
    const patch: PartialPluginSettings = {
      sort: { field: "name" },
      taskSort: { field: "file" },
      filter: { tags: ["work"] },
    };
    const result = mergeSettings(current, patch);
    expect(result.sort).toEqual({ field: "name", direction: "desc" });
    expect(result.taskSort).toEqual({ field: "file", direction: "desc" });
    expect(result.filter.tags).toEqual(["work"]);
  });

  it("populates sectionCollapsed from all four v1 legacy flat keys", () => {
    expect(migrateSettings({
      folderSectionCollapsed: true,
      tagSectionCollapsed: true,
      boxSectionCollapsed: true,
      favoritesSectionCollapsed: true,
    }).sectionCollapsed).toEqual({
      favorites: true, folders: true, tags: true, properties: false, boxes: true, templates: false, links: false,
    });
  });

  it("lets a v2 sectionCollapsed record win over leftover legacy flat keys", () => {
    expect(normalizeSettings({
      folderSectionCollapsed: true,
      tagSectionCollapsed: true,
      boxSectionCollapsed: true,
      favoritesSectionCollapsed: true,
      sectionCollapsed: { folders: false, tags: false },
    } as never).sectionCollapsed).toEqual({
      favorites: true, folders: false, tags: false, properties: false, boxes: true, templates: false, links: false,
    });
  });

  it("defaults every section to expanded on a v0 payload", () => {
    expect(migrateSettings({ lastViewMode: "all-notes" }).sectionCollapsed).toEqual({
      favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false,
    });
  });

  it("does not reset unpatched sections when merging a partial collapse patch", () => {
    const current = mergeSettings(DEFAULT_SETTINGS, {
      sectionCollapsed: { favorites: true, folders: true, tags: true, boxes: true },
    });
    const result = mergeSettings(current, { sectionCollapsed: { folders: false } });
    expect(result.sectionCollapsed).toEqual({
      favorites: true, folders: false, tags: true, properties: false, boxes: true, templates: false, links: false,
    });
  });
});

describe("normalizeSettings — links section", () => {
  it("defaults links to expanded and places templates after it in navSectionOrder", () => {
    const result = normalizeSettings({});
    expect(result.sectionCollapsed.links).toBe(false);
    expect(result.navSectionOrder.slice(-2)).toEqual(["links", "templates"]);
  });

  it("backfills a persisted sectionCollapsed record that omits links", () => {
    expect(normalizeSettings({
      sectionCollapsed: { favorites: true, folders: true, tags: false, properties: false, boxes: true },
    } as never).sectionCollapsed.links).toBe(false);
  });

  it("round-trips a collapsed links section", () => {
    expect(normalizeSettings({
      sectionCollapsed: {
        favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: true,
      },
    }).sectionCollapsed.links).toBe(true);
  });
});

describe("property settings normalization", () => {
  it("defaults to no visible keys, no filters, no expansion, and an expanded section", () => {
    const result = normalizeSettings({});
    expect(result.visiblePropertyKeys).toEqual([]);
    expect(result.expandedPropertyKeys).toEqual([]);
    expect(result.filter.properties).toEqual([]);
    expect(result.sectionCollapsed.properties).toBe(false);
  });

  it("normalizes old v0/v1 and old-v2 documents to safe property defaults", () => {
    const v1 = migrateSettings({ lastViewMode: "all-notes", filterTags: ["work"] });
    expect(v1.visiblePropertyKeys).toEqual([]);
    expect(v1.filter.properties).toEqual([]);
    expect(v1.expandedPropertyKeys).toEqual([]);

    const oldV2 = migrateSettings({
      schemaVersion: 2,
      preferences: { previewLines: 6 },
      workspace: { filterTags: ["work"] },
    });
    expect(oldV2.visiblePropertyKeys).toEqual([]);
    expect(oldV2.filter.tags).toEqual(["work"]);
    expect(oldV2.filter.properties).toEqual([]);
    expect(oldV2.sectionCollapsed.properties).toBe(false);

    const malformedV2 = migrateSettings({
      schemaVersion: 2,
      preferences: { visiblePropertyKeys: "nope" },
      workspace: { filterProperties: { not: "an-array" }, expandedPropertyKeys: 7 },
    });
    expect(malformedV2.visiblePropertyKeys).toEqual([]);
    expect(malformedV2.filter.properties).toEqual([]);
    expect(malformedV2.expandedPropertyKeys).toEqual([]);
  });

  it("keeps only visible keys for expansion and clauses in one normalization pass", () => {
    const result = normalizeSettings({
      visiblePropertyKeys: [" Status ", "PRIORITY", "status", "position"],
      expandedPropertyKeys: ["status", "hidden"],
      filter: {
        properties: [
          { key: "Status", values: [{ kind: "text", value: "open" }] },
          { key: "hidden", values: [{ kind: "text", value: "x" }] },
        ],
      },
    } as never);

    expect(result.visiblePropertyKeys).toEqual(["priority", "status"]);
    expect(result.expandedPropertyKeys).toEqual(["status"]);
    expect(result.filter.properties).toEqual([
      { key: "status", values: [{ kind: "text", value: "open" }] },
    ]);
  });

  it("removes the expansion and clause of a key hidden by the same patch", () => {
    const current = mergeSettings(DEFAULT_SETTINGS, {
      visiblePropertyKeys: ["status", "priority"],
      expandedPropertyKeys: ["status"],
      filter: { properties: [{ key: "status", values: [{ kind: "text", value: "open" }] }] },
    });
    expect(current.filter.properties).toHaveLength(1);

    const result = mergeSettings(current, { visiblePropertyKeys: ["priority"] });
    expect(result.visiblePropertyKeys).toEqual(["priority"]);
    expect(result.expandedPropertyKeys).toEqual([]);
    expect(result.filter.properties).toEqual([]);
  });

  it("round-trips type-sensitive clauses through serializeSettings and migrateSettings", () => {
    const settings = mergeSettings(DEFAULT_SETTINGS, {
      visiblePropertyKeys: ["status", "priority"],
      expandedPropertyKeys: ["status"],
      filter: {
        tags: ["work"],
        properties: [
          {
            key: "status",
            values: [
              { kind: "text", value: "1" },
              { kind: "missing" },
            ],
          },
          {
            key: "priority",
            values: [
              { kind: "number", value: 1 },
              { kind: "boolean", value: true },
            ],
          },
        ],
      },
    });

    const serialized = serializeSettings(settings);
    expect(serialized.preferences.visiblePropertyKeys).toEqual(["priority", "status"]);
    expect(serialized.workspace.expandedPropertyKeys).toEqual(["status"]);
    expect(serialized.workspace.filterTags).toEqual(["work"]);
    expect(serialized.workspace.filterProperties).toEqual(settings.filter.properties);
    expect(serialized.workspace).not.toHaveProperty("filter");

    const restored = migrateSettings(JSON.parse(JSON.stringify(serialized)));
    expect(restored.visiblePropertyKeys).toEqual(settings.visiblePropertyKeys);
    expect(restored.expandedPropertyKeys).toEqual(settings.expandedPropertyKeys);
    expect(restored.filter.tags).toEqual(["work"]);
    expect(restored.filter.properties).toEqual(settings.filter.properties);
    expect(migrateSettings(serializeSettings(restored))).toEqual(restored);
  });

  it("keeps the tags arm when a patch touches only filter.properties and vice versa", () => {
    const current = mergeSettings(DEFAULT_SETTINGS, {
      visiblePropertyKeys: ["status"],
      filter: {
        tags: ["work"],
        properties: [{ key: "status", values: [{ kind: "text", value: "open" }] }],
      },
    });

    const tagsOnly = mergeSettings(current, { filter: { tags: ["home"] } });
    expect(tagsOnly.filter.tags).toEqual(["home"]);
    expect(tagsOnly.filter.properties).toEqual(current.filter.properties);

    const propertiesOnly = mergeSettings(current, { filter: { properties: [] } });
    expect(propertiesOnly.filter.tags).toEqual(["work"]);
    expect(propertiesOnly.filter.properties).toEqual([]);
  });
});

describe("task view settings", () => {
  it("defaults missing task view preferences", () => {
    const settings = normalizeSettings({});
    expect(SETTINGS_SCHEMA_VERSION).toBe(3);
    expect(settings.defaultView).toBe("cards");
    expect(settings.taskSort).toEqual(DEFAULT_TASK_SORT);
    expect(settings.taskSort).not.toBe(DEFAULT_TASK_SORT);
    expect(settings.taskGroup).toEqual(DEFAULT_TASK_GROUP);
    expect(settings.enhancedTaskEditing).toBe(false);
    expect(settings.autoCreatedDate).toBe(false);
    expect(settings.autoDoneDate).toBe(false);
    expect(settings.taskDateButtons).toBe("compact");
    expect(settings.taskDateButtonStyle).toBe("chips");
    expect(settings.taskDateHideSource).toBe(false);
  });

  it("accepts tasks as a default view and rejects unknown values", () => {
    expect(normalizeSettings({ defaultView: "tasks" }).defaultView).toBe("tasks");
    expect(normalizeSettings({ defaultView: "cards" }).defaultView).toBe("cards");
    for (const value of [undefined, null, "task", "Tasks", 1, true]) {
      expect(normalizeSettings({ defaultView: value }).defaultView).toBe("cards");
    }
  });

  it("normalizes invalid task view preferences to defaults", () => {
    const settings = normalizeSettings({
      taskSort: { field: "nope", direction: "sideways" },
      taskGroup: "status",
      enhancedTaskEditing: "yes",
      autoCreatedDate: 1,
      autoDoneDate: null,
      taskDateButtons: "wide",
      taskDateButtonStyle: "pills",
      taskDateHideSource: "true",
    });
    expect(settings.taskSort).toEqual(DEFAULT_TASK_SORT);
    expect(settings.taskGroup).toEqual(DEFAULT_TASK_GROUP);
    expect(settings.enhancedTaskEditing).toBe(false);
    expect(settings.autoCreatedDate).toBe(false);
    expect(settings.autoDoneDate).toBe(false);
    expect(settings.taskDateButtons).toBe("compact");
    expect(settings.taskDateButtonStyle).toBe("chips");
    expect(settings.taskDateHideSource).toBe(false);
  });

  it("fills created and done granularity and drops it for other task group dimensions", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { taskGroup: { dimension: "created" } }).taskGroup)
      .toEqual({ dimension: "created", timeGranularity: "day" });
    expect(mergeSettings(DEFAULT_SETTINGS, {
      taskGroup: { dimension: "due", timeGranularity: "week" },
    }).taskGroup).toEqual({ dimension: "due" });
  });

  it("round-trips task view preferences through the preferences layer", () => {
    const settings = mergeSettings(DEFAULT_SETTINGS, {
      defaultView: "tasks",
      taskSort: { field: "text", direction: "desc" },
      taskGroup: { dimension: "done", timeGranularity: "month" },
      enhancedTaskEditing: false,
      autoCreatedDate: false,
      autoDoneDate: false,
      taskDateButtons: "full",
      taskDateButtonStyle: "dots",
      taskDateHideSource: true,
    });
    const document = serializeSettings(settings);
    expect(document.schemaVersion).toBe(3);
    expect(document.preferences).toMatchObject({
      defaultView: "tasks",
      taskSort: { field: "text", direction: "desc" },
      taskGroup: { dimension: "done", timeGranularity: "month" },
      enhancedTaskEditing: false,
      taskDateButtons: "full",
      taskDateButtonStyle: "dots",
      taskDateHideSource: true,
    });
    expect(document.workspace).not.toHaveProperty("taskSort");
    expect(document.workspace).not.toHaveProperty("defaultView");
    expect(document.userData).not.toHaveProperty("taskGroup");
    expect(document.userData).not.toHaveProperty("enhancedTaskEditing");
    expect(migrateSettings(document)).toEqual(settings);
  });

  it("round-trips box task view fields and leaves them absent when omitted", () => {
    const withFields = mergeSettings(DEFAULT_SETTINGS, {
      boxes: [{
        id: "box-1",
        name: "Inbox",
        rules: [],
        manualPaths: [],
        excludedPaths: [],
        pinnedPaths: [],
        sort: { field: "mtime", direction: "desc" },
        group: DEFAULT_GROUP_SPEC,
        viewMode: "tasks",
        taskSort: { field: "file", direction: "desc" },
        taskGroup: { dimension: "created", timeGranularity: "week" },
      }],
    });
    const restored = migrateSettings(JSON.parse(JSON.stringify(serializeSettings(withFields))));
    expect(restored.boxes[0]).toMatchObject({
      taskSort: { field: "file", direction: "desc" },
      taskGroup: { dimension: "created", timeGranularity: "week" },
    });

    const without = mergeSettings(DEFAULT_SETTINGS, {
      boxes: [{
        id: "box-1",
        name: "Inbox",
        rules: [],
        manualPaths: [],
        excludedPaths: [],
        pinnedPaths: [],
        sort: { field: "mtime", direction: "desc" },
        group: DEFAULT_GROUP_SPEC,
      }],
    });
    const restoredWithout = migrateSettings(JSON.parse(JSON.stringify(serializeSettings(without))));
    expect(restoredWithout.boxes[0]).not.toHaveProperty("viewMode");
    expect(restoredWithout.boxes[0]).not.toHaveProperty("taskSort");
    expect(restoredWithout.boxes[0]).not.toHaveProperty("taskGroup");
  });

  it("normalizes invalid box task view fields without throwing", () => {
    const settings = normalizeSettings({
      boxes: [{
        id: "box-1",
        name: "Inbox",
        viewMode: "board",
        taskSort: null,
        taskGroup: { dimension: "folder", timeGranularity: "century" },
      }],
    });
    expect(settings.boxes[0]?.viewMode).toBeUndefined();
    expect(settings.boxes[0]?.taskSort).toEqual(DEFAULT_TASK_SORT);
    expect(settings.boxes[0]?.taskGroup).toEqual(DEFAULT_TASK_GROUP);
  });
});

describe("settings layer manifest (C4)", () => {
  const expectedManifest: Record<string, string> = {
    sort: "preferences",
    linksSort: "preferences",
    backlinkSnippetCount: "preferences",
    group: "preferences",
    taskSort: "preferences",
    taskGroup: "preferences",
    fileVisibility: "preferences",
    includeSubfolders: "preferences",
    defaultView: "preferences",
    enhancedTaskEditing: "preferences",
    autoCreatedDate: "preferences",
    autoDoneDate: "preferences",
    taskDateButtons: "preferences",
    taskDateButtonStyle: "preferences",
    taskDateHideSource: "preferences",
    taskReportWeekEndDay: "preferences",
    taskCopyPreserveOriginal: "preferences",
    taskCompletedStyle: "preferences",
    taskCardShowFile: "preferences",
    taskDateColors: "preferences",
    viewModeColors: "preferences",
    defaultCardOpenBehavior: "preferences",
    locateLinkCardOnOpen: "preferences",
    dragInsertAction: "preferences",
    enableHeadingDragInsert: "preferences",
    cardCornerRadius: "preferences",
    uiFontSize: "preferences",
    uiDensity: "preferences",
    cardStyle: "preferences",
    iconDefaults: "preferences",
    iconOverrides: "userData",
    recentIcons: "userData",
    emojiSkinTone: "preferences",
    cardBackgroundColor: "preferences",
    cardBackgroundOverrides: "userData",
    newNoteTemplate: "preferences",
    boxNewNoteFolderPath: "preferences",
    quickInput: "preferences", quickInputTemplateId: "preferences", quickInputVisibility: "preferences",
    templateStorageFolder: "preferences",
    noteTemplates: "userData",
    previewLines: "preferences",
    skipLeadingTags: "preferences",
    searchPreviewSnippetCount: "preferences",
    hoverPreviewWidth: "preferences",
    hoverPreviewHeight: "preferences",
    quickInputWidth: "preferences",
    quickInputHeight: "preferences",
    quickInputColor: "preferences",
    quickInputCornerRadius: "preferences",
    quickInputGlobalShortcut: "preferences",
    cardImageMode: "preferences",
    cardImageFit: "preferences",
    showNavItemCounts: "preferences",
    navSectionOrder: "preferences",
    hiddenNavSections: "preferences", ignoredTagSourceFolders: "userData", hiddenFolderPaths: "userData", hiddenTagPaths: "userData",
    visiblePropertyKeys: "preferences",
    lastFolderPath: "workspace",
    expandedFolderPaths: "workspace",
    expandedTagPaths: "workspace",
    expandedPropertyKeys: "workspace",
    activeBoxId: "workspace",
    filter: "workspace",
    navPaneWidth: "workspace",
    navPaneCollapsed: "workspace",
    sectionCollapsed: "workspace",
    boxes: "userData",
    folderSiblingOrders: "userData",
    folderDescendingNameSorts: "userData",
    navigationSorting: "userData",
    favorites: "userData",
    pinnedPaths: "userData",
    searchHistory: "userData",
  };

  it("declares exactly one layer for every top-level PluginSettings key", () => {
    expect({ ...SETTINGS_LAYER_BY_KEY }).toEqual(expectedManifest);
    // The manifest must stay in lockstep with the settings type's runtime keys.
    expect(Object.keys(SETTINGS_LAYER_BY_KEY).sort()).toEqual(
      Object.keys(DEFAULT_SETTINGS).sort(),
    );
  });

  it("re-exports SETTINGS_SCHEMA_VERSION from the neutral schema module", () => {
    expect(SETTINGS_SCHEMA_VERSION).toBe(SCHEMA_MODULE_VERSION);
    expect(SETTINGS_SCHEMA_VERSION).toBe(3);
  });
});

describe("card box new-note destination", () => {
  it("defaults existing settings to vault root independently of the last browsed folder", () => {
    expect(migrateSettings({ lastFolderPath: "Projects" }).boxNewNoteFolderPath).toBe("");
    expect(migrateSettings({ schemaVersion: 2, workspace: { lastFolderPath: "Projects" } }).boxNewNoteFolderPath).toBe("");
  });

  it.each(["", "/", "Notes/Inbox", "Missing/Folder"])("persists destination %s in preferences", (path) => {
    const settings = mergeSettings(DEFAULT_SETTINGS, { boxNewNoteFolderPath: path });
    const expected = path === "/" ? "" : path;
    const document = serializeSettings(settings);
    expect(document.preferences.boxNewNoteFolderPath).toBe(expected);
    expect(document.workspace).not.toHaveProperty("boxNewNoteFolderPath");
    expect(migrateSettings(document).boxNewNoteFolderPath).toBe(expected);
  });
});

describe("links preferences", () => {
  it("adds independent reference-count defaults to old documents without changing folder sort", () => {
    const settings = migrateSettings({ schemaVersion: 2, preferences: { sort: { field: "name", direction: "asc" } } });
    expect(settings.sort).toEqual({ field: "name", direction: "asc" });
    expect(settings.linksSort).toEqual(DEFAULT_SETTINGS.linksSort);
    expect(settings.backlinkSnippetCount).toBe(3);
  });
  it.each([1, 2, 3, "all"] as const)("round-trips the reference display option %s", (count) => {
    const settings = mergeSettings(DEFAULT_SETTINGS, { backlinkSnippetCount: count,
      linksSort: { backlinks: { field: "name", direction: "asc" }, outgoing: { field: "reference-count", direction: "desc" } } });
    const document = serializeSettings(settings);
    expect(document.schemaVersion).toBe(3);
    expect(migrateSettings(document)).toEqual(settings);
  });
  it("rejects invalid link sort fields and display counts", () => {
    const settings = migrateSettings({ backlinkSnippetCount: 4, linksSort: { backlinks: { field: "bad", direction: "bad" } } });
    expect(settings.backlinkSnippetCount).toBe(3);
    expect(settings.linksSort).toEqual(DEFAULT_SETTINGS.linksSort);
  });
});

describe("non-default v3 round trip per layer (C4)", () => {
  const statusClause = { key: "status", values: [{ kind: "text" as const, value: "open" }] };
  const inboxBox: PluginSettings["boxes"][number] = {
    id: "box-1",
    name: "Inbox",
    rules: [],
    query: fromRules([]),
    manualPaths: ["Projects/A.md"],
    excludedPaths: [],
    pinnedPaths: [],
    sort: { field: "mtime", direction: "desc" },
    group: DEFAULT_GROUP_SPEC,
    viewMode: "tasks",
    taskSort: { field: "file", direction: "desc" },
    taskGroup: { dimension: "created", timeGranularity: "week" },
  };

  const nonDefault: PluginSettings = mergeSettings(DEFAULT_SETTINGS, {
    backlinkSnippetCount: "all",
    linksSort: { backlinks: { field: "name", direction: "asc" }, outgoing: { field: "ctime", direction: "desc" } },
    sort: { field: "name", direction: "asc" },
    group: { dimension: "tag", orderBy: "count", orderDirection: "desc" },
    filter: { tags: ["work"], properties: [statusClause] },
    pinnedPaths: ["Projects/a.md"],
    includeSubfolders: false,
    defaultView: "tasks",
    taskSort: { field: "text", direction: "desc" },
    taskGroup: { dimension: "done", timeGranularity: "month" },
    enhancedTaskEditing: false,
    autoCreatedDate: false,
    autoDoneDate: false,
    taskDateButtons: "full",
    taskDateButtonStyle: "dots",
    taskDateHideSource: true,
    taskReportWeekEndDay: 2,
    taskCopyPreserveOriginal: true,
    taskCompletedStyle: "muted",
    taskCardShowFile: true,
    taskDateColors: { created: "pink", done: "cyan", due: "yellow", overdue: "purple" },
    viewModeColors: { cards: "pink", tasks: "cyan", query: "yellow" },
    defaultCardOpenBehavior: "new-tab",
    locateLinkCardOnOpen: true,
    enableHeadingDragInsert: true,
    dragInsertAction: "wiki",
    cardCornerRadius: "compact",
    uiFontSize: "large",
    uiDensity: "compact",
    cardStyle: "list",
    iconDefaults: { folder: { kind: "lucide", value: "heart" } },
    iconOverrides: { '["file","a.pdf"]': { kind: "emoji", value: "❤️" } },
    recentIcons: [{ kind: "emoji", value: "❤️" }],
    emojiSkinTone: "🏽",
    cardBackgroundColor: "green",
    cardBackgroundOverrides: { "a.pdf": "blue" },
    newNoteTemplate: "blank",
    boxNewNoteFolderPath: "Box notes",
    quickInput: { folderPath: "Inbox", insertPosition: "start", duplicateTitle: "append" },
    quickInputVisibility: { title: true, folder: false, boxes: true, tags: true, properties: true, template: true },
    quickInputTemplateId: "daily",
    quickInputWidth: 640,
    quickInputHeight: 360,
    quickInputColor: "purple",
    quickInputCornerRadius: "medium",
    quickInputGlobalShortcut: "Control+Shift+Q",
    templateStorageFolder: "My Templates",
    noteTemplates: [{ id: "daily", filePath: "Templates/Daily.md", targetFolderPath: "Daily", dateFormat: "YYYYMMDD", timeFormat: "HH-mm" }],
    cardImageMode: "off",
    cardImageFit: "contain",
    previewLines: 8,
    skipLeadingTags: true,
    lastFolderPath: "Projects",
    searchPreviewSnippetCount: 5,
    hoverPreviewWidth: 800,
    hoverPreviewHeight: 600,
    expandedFolderPaths: ["Projects"],
    expandedTagPaths: ["work"],
    visiblePropertyKeys: ["status"],
    expandedPropertyKeys: ["status"],
    boxes: [inboxBox],
    folderSiblingOrders: { "": ["Projects"] },
    folderDescendingNameSorts: [""],
    navigationSorting: { tags: { "": { mode: "manual", order: ["work"] } }, propertyKeys: { mode: "desc", order: [] }, propertyValues: {}, links: ["outgoing", "backlinks"] },
    favorites: [{ kind: "folder", ref: "Projects" }],
    activeBoxId: "box-1",
    navPaneWidth: 200,
    navPaneCollapsed: true,
    sectionCollapsed: { favorites: true, folders: true, tags: true, properties: true, boxes: true, templates: false, links: true },
    showNavItemCounts: true,
    ignoredTagSourceFolders: ["Projects/Hidden"], hiddenFolderPaths: ["Projects/Hidden"], hiddenTagPaths: ["work/hidden"], hiddenNavSections: ["folders", "tags"],
    navSectionOrder: ["boxes", "tags", "folders", "favorites"],
  });

  nonDefault.fileVisibility = "all";
  nonDefault.searchHistory = ["recent"];

  const serialized: PersistedSettingsV3 = serializeSettings(nonDefault);

  // Every manifest key, where its non-default value must appear in the v3
  // document. `filter` maps to its serialized workspace fields.
  const expectations: Array<[label: string, getter: (doc: PersistedSettingsV3) => unknown, expected: unknown]> = [
    ["linksSort", (d) => d.preferences.linksSort, nonDefault.linksSort],
    ["backlinkSnippetCount", (d) => d.preferences.backlinkSnippetCount, "all"],
    ["sort", (d) => d.preferences.sort, { field: "name", direction: "asc" }],
    ["group", (d) => d.preferences.group, { dimension: "tag", orderBy: "count", orderDirection: "desc" }],
    ["taskSort", (d) => d.preferences.taskSort, { field: "text", direction: "desc" }],
    ["taskGroup", (d) => d.preferences.taskGroup, { dimension: "done", timeGranularity: "month" }],
    ["fileVisibility", (d) => d.preferences.fileVisibility, "all"],
    ["includeSubfolders", (d) => d.preferences.includeSubfolders, false],
    ["defaultView", (d) => d.preferences.defaultView, "tasks"],
    ["enhancedTaskEditing", (d) => d.preferences.enhancedTaskEditing, false],
    ["autoCreatedDate", (d) => d.preferences.autoCreatedDate, false],
    ["autoDoneDate", (d) => d.preferences.autoDoneDate, false],
    ["taskDateButtons", (d) => d.preferences.taskDateButtons, "full"],
    ["taskDateButtonStyle", (d) => d.preferences.taskDateButtonStyle, "dots"],
    ["taskDateHideSource", (d) => d.preferences.taskDateHideSource, true],
    ["taskReportWeekEndDay", (d) => d.preferences.taskReportWeekEndDay, 2],
    ["taskCopyPreserveOriginal", (d) => d.preferences.taskCopyPreserveOriginal, true],
    ["taskCompletedStyle", (d) => d.preferences.taskCompletedStyle, "muted"],
    ["taskCardShowFile", (d) => d.preferences.taskCardShowFile, true],
    ["taskDateColors", (d) => d.preferences.taskDateColors, { created: "pink", done: "cyan", due: "yellow", overdue: "purple" }],
    ["viewModeColors", (d) => d.preferences.viewModeColors, { cards: "pink", tasks: "cyan", query: "yellow" }],
    ["defaultCardOpenBehavior", (d) => d.preferences.defaultCardOpenBehavior, "new-tab"],
    ["locateLinkCardOnOpen", (d) => d.preferences.locateLinkCardOnOpen, true],
    ["dragInsertAction", (d) => d.preferences.dragInsertAction, "wiki"],
    ["enableHeadingDragInsert", (d) => d.preferences.enableHeadingDragInsert, true],
    ["cardCornerRadius", (d) => d.preferences.cardCornerRadius, "compact"],
    ["uiFontSize", (d) => d.preferences.uiFontSize, "large"],
    ["uiDensity", (d) => d.preferences.uiDensity, "compact"],
    ["cardStyle", (d) => d.preferences.cardStyle, "list"],
    ["iconDefaults", (d) => d.preferences.iconDefaults, { folder: { kind: "lucide", value: "heart" } }],
    ["iconOverrides", (d) => d.userData.iconOverrides, { '["file","a.pdf"]': { kind: "emoji", value: "❤️" } }],
    ["recentIcons", (d) => d.userData.recentIcons, [{ kind: "emoji", value: "❤️" }]],
    ["emojiSkinTone", (d) => d.preferences.emojiSkinTone, "🏽"],
    ["cardBackgroundColor", (d) => d.preferences.cardBackgroundColor, "green"],
    ["cardBackgroundOverrides", (d) => d.userData.cardBackgroundOverrides, { "a.pdf": "blue" }],
    ["newNoteTemplate", (d) => d.preferences.newNoteTemplate, "blank"],
    ["boxNewNoteFolderPath", (d) => d.preferences.boxNewNoteFolderPath, "Box notes"],
    ["templateStorageFolder", (d) => d.preferences.templateStorageFolder, nonDefault.templateStorageFolder],
    ["quickInputTemplateId", (d) => d.preferences.quickInputTemplateId, "daily"],
    ["quickInput", (d) => d.preferences.quickInput, nonDefault.quickInput],
    ["quickInputVisibility", (d) => d.preferences.quickInputVisibility, nonDefault.quickInputVisibility],
    ["quickInputWidth", (d) => d.preferences.quickInputWidth, 640],
    ["quickInputHeight", (d) => d.preferences.quickInputHeight, 360],
    ["quickInputColor", (d) => d.preferences.quickInputColor, "purple"],
    ["quickInputCornerRadius", (d) => d.preferences.quickInputCornerRadius, "medium"],
    ["quickInputGlobalShortcut", (d) => d.preferences.quickInputGlobalShortcut, "Control+Shift+Q"],
    ["noteTemplates", (d) => d.userData.noteTemplates, nonDefault.noteTemplates],
    ["cardImageMode", (d) => d.preferences.cardImageMode, "off"],
    ["cardImageFit", (d) => d.preferences.cardImageFit, "contain"],
    ["previewLines", (d) => d.preferences.previewLines, 8],
    ["skipLeadingTags", (d) => d.preferences.skipLeadingTags, true],
    ["searchPreviewSnippetCount", (d) => d.preferences.searchPreviewSnippetCount, 5],
    ["hoverPreviewWidth", (d) => d.preferences.hoverPreviewWidth, 800],
    ["hoverPreviewHeight", (d) => d.preferences.hoverPreviewHeight, 600],
    ["showNavItemCounts", (d) => d.preferences.showNavItemCounts, true],
    ["ignoredTagSourceFolders", (d) => d.userData.ignoredTagSourceFolders, ["Projects/Hidden"]],
    ["hiddenFolderPaths", (d) => d.userData.hiddenFolderPaths, ["Projects/Hidden"]],
    ["hiddenTagPaths", (d) => d.userData.hiddenTagPaths, ["work/hidden"]],
    ["hiddenNavSections", (d) => d.preferences.hiddenNavSections, ["folders", "tags"]],
    ["navSectionOrder", (d) => d.preferences.navSectionOrder, ["properties", "boxes", "tags", "folders", "favorites", "links", "templates"]],
    ["visiblePropertyKeys", (d) => d.preferences.visiblePropertyKeys, ["status"]],
    ["lastFolderPath", (d) => d.workspace.lastFolderPath, "Projects"],
    ["expandedFolderPaths", (d) => d.workspace.expandedFolderPaths, ["Projects"]],
    ["expandedTagPaths", (d) => d.workspace.expandedTagPaths, ["work"]],
    ["expandedPropertyKeys", (d) => d.workspace.expandedPropertyKeys, ["status"]],
    ["activeBoxId", (d) => d.workspace.activeBoxId, "box-1"],
    ["filter.tags", (d) => d.workspace.filterTags, ["work"]],
    ["filter.properties", (d) => d.workspace.filterProperties, [statusClause]],
    ["navPaneWidth", (d) => d.workspace.navPaneWidth, 200],
    ["navPaneCollapsed", (d) => d.workspace.navPaneCollapsed, true],
    [
      "sectionCollapsed",
      (d) => d.workspace.sectionCollapsed,
      { favorites: true, folders: true, tags: true, properties: true, boxes: true, templates: false, links: true },
    ],
    ["boxes", (d) => d.userData.boxes, nonDefault.boxes.map(({ rules, ...box }) => box)],
    ["folderSiblingOrders", (d) => d.userData.folderSiblingOrders, { "": ["Projects"] }],
    ["folderDescendingNameSorts", (d) => d.userData.folderDescendingNameSorts, [""]],
    ["navigationSorting", (d) => d.userData.navigationSorting, nonDefault.navigationSorting],
    ["favorites", (d) => d.userData.favorites, [{ kind: "folder", ref: "Projects" }]],
    ["pinnedPaths", (d) => d.userData.pinnedPaths, ["Projects/a.md"]],
    ["searchHistory", (d) => d.userData.searchHistory, ["recent"]],
  ];

  it("serializes every manifest key's non-default value into its declared layer", () => {
    // `filter` expands to its two serialized arms; every other key maps 1:1.
    const coveredKeys = new Set(expectations.map(([label]) => label.split(".")[0]));
    expect([...coveredKeys].sort()).toEqual(Object.keys(SETTINGS_LAYER_BY_KEY).sort());
    for (const [label, getter, expected] of expectations) {
      expect(getter(serialized), label).toEqual(expected);
    }
  });

  it("keeps every manifest key out of the layers that do not own it", () => {
    const layerDocuments: Record<string, object> = {
      preferences: serialized.preferences,
      workspace: serialized.workspace,
      userData: serialized.userData,
    };
    for (const [key, owningLayer] of Object.entries(SETTINGS_LAYER_BY_KEY)) {
      for (const [layer, document] of Object.entries(layerDocuments)) {
        if (layer === owningLayer) {
          continue;
        }
        expect(Object.keys(document), `${key} must not leak into ${layer}`).not.toContain(key);
      }
    }
  });

  it("round-trips the whole non-default document through serializeSettings -> migrateSettings", () => {
    const restored = migrateSettings(JSON.parse(JSON.stringify(serialized)));
    expect(restored).toEqual(nonDefault);
    // Re-serialization is a fixed point: loading never rewrites the file.
    expect(migrateSettings(serializeSettings(restored))).toEqual(restored);
  });
});

describe("migrateSettings — future schema refusal (C4)", () => {
  it("throws UnsupportedSettingsSchemaError for a finite integer schemaVersion above the supported one", () => {
    let caught: unknown;
    try {
      migrateSettings({
        schemaVersion: 4,
        preferences: { futureOnly: { nested: [1] } },
        workspace: { unknownWorkspace: true },
        userData: { boxes: "opaque-future-shape" },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(UnsupportedSettingsSchemaError);
    const typed = caught as UnsupportedSettingsSchemaError;
    expect(typed.foundVersion).toBe(4);
    expect(typed.supportedVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(typeof typed.message).toBe("string");
  });

  it("keeps malformed, missing, zero, and legacy version values on the defensive legacy path", () => {
    expect(() => migrateSettings({ schemaVersion: 0 })).not.toThrow();
    expect(() => migrateSettings({ schemaVersion: 1 })).not.toThrow();
    expect(() => migrateSettings({ schemaVersion: 2.5 })).not.toThrow();
    expect(() => migrateSettings({ schemaVersion: "3" })).not.toThrow();
    expect(() => migrateSettings({ schemaVersion: Number.POSITIVE_INFINITY })).not.toThrow();
    expect(() => migrateSettings({})).not.toThrow();

    // A string version is legacy data, not a future schema: normalize it.
    expect(migrateSettings({ schemaVersion: "3", lastFolderPath: "Projects" }))
      .toMatchObject({ lastFolderPath: "Projects" });
  });

  it("still accepts exact v2 documents", () => {
    expect(() => migrateSettings({
      schemaVersion: 2,
      preferences: { previewLines: 7 },
    })).not.toThrow();
    expect(migrateSettings({
      schemaVersion: 2,
      preferences: { previewLines: 7 },
    })).toEqual({ ...DEFAULT_SETTINGS, previewLines: 7 });
  });
});

describe("quick input corner radius", () => {
  it("repairs invalid values and preserves the three supported options", () => {
    for (const value of [undefined, null, "invalid", 24]) {
      expect(normalizeSettings({ quickInputCornerRadius: value }).quickInputCornerRadius).toBe("rounded");
    }
    for (const value of ["compact", "medium", "rounded"]) {
      expect(normalizeSettings({ quickInputCornerRadius: value }).quickInputCornerRadius).toBe(value);
    }
  });
});

describe("quick input visibility", () => {
  it("defaults the template selector off and repairs individual malformed items", () => {
    expect(normalizeSettings({}).quickInputVisibility).toEqual({ title: true, folder: true, boxes: true, tags: true, properties: true, template: false });
    expect(normalizeSettings({ quickInputVisibility: { title: true, folder: 0, boxes: true, tags: "yes", properties: true } } as never).quickInputVisibility)
      .toEqual({ title: true, folder: true, boxes: true, tags: true, properties: true, template: false });
  });
  it("preserves explicitly hidden controls", () => {
    const visibility = { title: false, folder: false, boxes: false, tags: false, properties: false, template: false };
    expect(normalizeSettings({ quickInputVisibility: visibility }).quickInputVisibility).toEqual(visibility);
  });
  it("drops the retired save-status switch from persisted data", () => {
    expect(normalizeSettings({ quickInputVisibility: { folder: true, status: true } } as never).quickInputVisibility).not.toHaveProperty("status");
  });
});

describe("skipLeadingTags preference", () => {
  it("defaults safely and round-trips through schema v3", () => {
    for (const skipLeadingTags of [undefined, null, "true", 1]) {
      expect(normalizeSettings({ skipLeadingTags }).skipLeadingTags).toBe(false);
    }
    expect(mergeSettings(DEFAULT_SETTINGS, { skipLeadingTags: true }).skipLeadingTags).toBe(true);
    expect(migrateSettings({ schemaVersion: 2, preferences: { skipLeadingTags: true } }).skipLeadingTags).toBe(true);
  });
});


it("normalizes completed-task styles and preserves saved due colours", () => {
  expect(mergeSettings(DEFAULT_SETTINGS, {}).taskCompletedStyle).toBe("none");
  expect(mergeSettings(DEFAULT_SETTINGS, { taskCompletedStyle: "muted" }).taskCompletedStyle).toBe("muted");
  expect(mergeSettings(DEFAULT_SETTINGS, { taskCompletedStyle: "strikethrough" }).taskCompletedStyle).toBe("strikethrough");
  expect(mergeSettings(DEFAULT_SETTINGS, { taskCompletedStyle: "invalid" } as never).taskCompletedStyle).toBe("none");
  expect(DEFAULT_SETTINGS.taskDateColors.due).toBe("yellow");
  expect(mergeSettings(DEFAULT_SETTINGS, { taskDateColors: { due: "orange" } } as never).taskDateColors.due).toBe("orange");
});

it("defaults each missing or invalid view switcher color independently", () => {
  expect(normalizeSettings({}).viewModeColors).toEqual({ cards: "orange", tasks: "green", query: "purple" });
  expect(normalizeSettings({ viewModeColors: { cards: "blue", tasks: "#fff", extra: "pink" } }).viewModeColors)
    .toEqual({ cards: "blue", tasks: "green", query: "purple" });
});
