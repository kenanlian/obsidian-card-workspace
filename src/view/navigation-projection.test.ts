import { describe, expect, it } from "vitest";

import { PLAIN_FOLDER_ICON } from "../icons";
import { defaultNavSectionOrder } from "../navigation-section-order";
import type { PropertyScalarRef } from "../property-filter-settings";
import type { PropertyFacet, PropertyValueFacet } from "./property-facets";
import type { FolderTreeNode } from "./types";
import type { TagTreeNode } from "./tag-tree";
import {
  type NavigationProjectionInput,
  type NavigationRow,
  navigationBoxId,
  navigationFavoriteId,
  navigationFolderId,
  navigationPropertyId,
  navigationPropertyValueId,
  navigationLinksId,
  navigationSectionId,
  navigationTagId,
} from "./navigation-model";
import {
  projectNavigation,
  resolveNavigationFocus,
} from "./navigation-projection";

const sectionLabels = {
  favorites: { label: "Favorites", emptyLabel: "No favorites yet — right-click an item to add one" },
  folders: { label: "Folders", emptyLabel: null },
  tags: { label: "Tags", emptyLabel: "No tags found" },
  properties: { label: "Properties", emptyLabel: "No properties selected — choose which properties to show" },
  boxes: { label: "Collections", emptyLabel: "No collections yet — right-click to create one" },
  templates: { label: "Templates", emptyLabel: "No templates yet" },
  links: { label: "Links", emptyLabel: null },
} as const;

function folder(
  name: string,
  path: string,
  children: FolderTreeNode[] = [],
  counts = { direct: 1, recursive: 1, folders: 0 },
): FolderTreeNode {
  return {
    name,
    path,
    children,
    depth: 0,
    directCount: counts.direct,
    recursiveCount: counts.recursive,
    recursiveFolderCount: counts.folders,
  };
}

function tag(
  tagPath: string,
  label: string,
  children: TagTreeNode[] = [],
  synthetic = false,
): TagTreeNode {
  return {
    tag: tagPath,
    displayTag: tagPath,
    label,
    depth: 0,
    synthetic,
    children,
  };
}

function buildInput(overrides: Partial<NavigationProjectionInput> = {}): NavigationProjectionInput {
  return {
    query: "",
    scope: { kind: "folder", path: "Projects/Alpha", includeSubfolders: true },
    activeTags: ["work/current"],
    selectedPath: "Projects/Alpha/Current.md",
    favorites: [
      { kind: "folder", ref: "Projects/Alpha", label: "Alpha", icon: "folder", count: 2, missing: false },
      { kind: "tag", ref: "work/current", label: "work/current", icon: "tag", count: 3, missing: false },
      { kind: "file", ref: "Projects/Alpha/Current.md", label: "Current", icon: "file", count: 0, missing: false },
      { kind: "box", ref: "box-a", label: "Box Alpha", icon: "box", count: 4, missing: false },
    ],
    folders: [
      folder("/", "/"),
      folder("Projects", "Projects", [
        folder("Alpha", "Projects/Alpha", [
          folder("Résumé", "Projects/Alpha/Résumé"),
        ]),
        folder("Alpha", "Projects/Archive/Alpha"),
      ], { direct: 1, recursive: 4, folders: 3 }),
    ],
    tags: [
      tag("work", "Work", [
        tag("work/current", "Current"),
        tag("work/历史", "历史"),
      ], true),
    ],
    boxes: [
      { id: "box-a", name: "Box Alpha", cardCount: 4 },
      { id: "box-b", name: "资料", cardCount: 2 },
    ],
    tagCounts: { work: 5, "work/current": 3, "work/历史": 2 },
    includeSubfolders: true,
    tagsDisabled: false, propertiesDisabled: false,
    sectionCollapsed: { favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: false },
    sectionOrder: defaultNavSectionOrder(),
    sectionLabels,
    rootFolderLabel: "Root /",
    linksLeafLabels: { backlinks: "Backlinks", outgoing: "Outgoing links" },
    linksDisabled: true,
    expansion: {
      folders: {
        manual: ["Projects"],
        reveal: ["Projects/Alpha"],
        query: [],
        suppressed: [],
      },
      tags: { manual: ["work"], reveal: [], query: [], suppressed: [] },
      queryCollapsedSections: [],
    },
    ...overrides,
  };
}

function ids(rows: readonly NavigationRow[]): string[] {
  return rows.map((row) => row.id);
}

describe("projectNavigation", () => {
  it("projects favorites in array order without regrouping by kind", () => {
    // Interleaved on purpose: the persisted array is the user's manual drag
    // order, so mixed kinds must survive projection exactly as stored.
    const projection = projectNavigation(buildInput({
      favorites: [
        { kind: "tag", ref: "work/current", label: "work/current", icon: "tag", count: 3, missing: false },
        { kind: "folder", ref: "Projects/Alpha", label: "Alpha", icon: "folder", count: 2, missing: false },
        { kind: "tag", ref: "home", label: "home", icon: "tag", count: 1, missing: false },
        { kind: "file", ref: "Projects/Alpha/Current.md", label: "Current", icon: "file", count: 0, missing: false },
        { kind: "box", ref: "box-a", label: "Box Alpha", icon: "box", count: 4, missing: false },
      ],
    }));

    const favoriteRows = projection.rows.filter((row) => row.kind === "favorite");
    expect(favoriteRows.map((row) => row.id)).toEqual([
      navigationFavoriteId("tag", "work/current"),
      navigationFavoriteId("folder", "Projects/Alpha"),
      navigationFavoriteId("tag", "home"),
      navigationFavoriteId("file", "Projects/Alpha/Current.md"),
      navigationFavoriteId("box", "box-a"),
    ]);
  });

  it("preserves section/source order and occupied empty section metadata for a blank query", () => {
    const projection = projectNavigation(buildInput({ favorites: [], boxes: [] }));

    expect(projection.querying).toBe(false);
    expect(projection.noResults).toBe(false);
    expect(projection.sections.map((section) => section.section)).toEqual([
      "favorites", "folders", "tags", "properties", "boxes", "links", "templates",
    ]);
    expect(projection.sections[0]?.emptyLabel).toBe("No favorites yet — right-click an item to add one");
    expect(projection.sections[3]?.emptyLabel).toBe("No properties selected — choose which properties to show");
    expect(projection.sections[4]?.emptyLabel).toBe("No collections yet — right-click to create one");
    expect(ids(projection.rows).slice(0, 5)).toEqual([
      navigationSectionId("favorites"),
      navigationSectionId("folders"),
      navigationFolderId(""),
      navigationFolderId("Projects"),
      navigationFolderId("Projects/Alpha"),
    ]);
  });

  it("assigns a constant folder identity icon by path, not expansion state", () => {
    const collapsed = projectNavigation(buildInput({
      expansion: {
        folders: { manual: [], reveal: [], query: [], suppressed: [] },
        tags: { manual: [], reveal: [], query: [], suppressed: [] },
        queryCollapsedSections: [],
      },
    }));
    const expanded = projectNavigation(buildInput());
    const collapsedById = new Map(collapsed.rows.map((row) => [row.id, row]));
    const expandedById = new Map(expanded.rows.map((row) => [row.id, row]));

    expect(collapsedById.get(navigationFolderId(""))?.icon).toBe("house");
    expect(expandedById.get(navigationFolderId(""))?.icon).toBe("house");

    expect(collapsedById.get(navigationFolderId("Projects"))).toMatchObject({
      expandable: true,
      expanded: false,
      icon: PLAIN_FOLDER_ICON,
    });
    expect(expandedById.get(navigationFolderId("Projects"))).toMatchObject({
      expandable: true,
      expanded: true,
      icon: PLAIN_FOLDER_ICON,
    });
    expect(expandedById.get(navigationFolderId("Projects/Alpha"))).toMatchObject({
      expandable: true,
      expanded: true,
      icon: PLAIN_FOLDER_ICON,
    });

    expect(expandedById.get(navigationFolderId("Projects/Alpha/Résumé"))).toMatchObject({
      expandable: false,
      expanded: false,
      icon: PLAIN_FOLDER_ICON,
    });
    expect(expandedById.get(navigationFolderId("Projects/Archive/Alpha"))).toMatchObject({
      expandable: false,
      expanded: false,
      icon: PLAIN_FOLDER_ICON,
    });

    for (const row of [...collapsed.rows, ...expanded.rows]) {
      if (row.kind !== "folder") continue;
      expect(row.icon).not.toBe("folder");
    }
  });

  it("keeps the same folder identity icon regardless of expandable or expanded", () => {
    const collapsed = projectNavigation(buildInput({
      expansion: {
        folders: { manual: [], reveal: [], query: [], suppressed: [] },
        tags: { manual: [], reveal: [], query: [], suppressed: [] },
        queryCollapsedSections: [],
      },
    }));
    const expanded = projectNavigation(buildInput());
    const folders = [...collapsed.rows, ...expanded.rows].filter((row) => row.kind === "folder");
    expect(folders.length).toBeGreaterThan(0);
    for (const row of folders) {
      expect(row.icon).toBe(row.folderPath === "" ? "house" : PLAIN_FOLDER_ICON);
    }
    const collapsedProjects = collapsed.rows.find((row) => row.id === navigationFolderId("Projects"));
    const expandedProjects = expanded.rows.find((row) => row.id === navigationFolderId("Projects"));
    expect(collapsedProjects).toMatchObject({ expandable: true, expanded: false, icon: PLAIN_FOLDER_ICON });
    expect(expandedProjects).toMatchObject({ expandable: true, expanded: true, icon: PLAIN_FOLDER_ICON });
    expect(collapsedProjects?.icon).toBe(expandedProjects?.icon);
  });

  it("assigns null icons to section header rows", () => {
    const projection = projectNavigation(buildInput());
    const sections = projection.rows.filter((row) => row.kind === "section");
    expect(sections.length).toBeGreaterThan(0);
    for (const row of sections) {
      expect(row.icon).toBeNull();
    }
  });

  it("uses the tag identity icon for every tag row including synthetic parents", () => {
    const projection = projectNavigation(buildInput());
    const tags = projection.rows.filter((row) => row.kind === "tag");
    expect(tags.some((row) => row.synthetic)).toBe(true);
    for (const row of tags) {
      expect(row.icon).toBe("tag");
    }
  });

  it("matches trimmed case-insensitive substrings without ranking or reordering", () => {
    const result = projectNavigation(buildInput({ query: "  ALP  " }));

    expect(result.normalizedQuery).toBe("alp");
    expect(result.sections.map((section) => section.section)).toEqual([
      "favorites", "folders", "boxes",
    ]);
    expect(ids(result.rows)).toEqual([
      navigationSectionId("favorites"),
      navigationFavoriteId("folder", "Projects/Alpha"),
      navigationFavoriteId("box", "box-a"),
      navigationSectionId("folders"),
      navigationFolderId("Projects"),
      navigationFolderId("Projects/Alpha"),
      navigationFolderId("Projects/Alpha/Résumé"),
      navigationFolderId("Projects/Archive/Alpha"),
      navigationSectionId("boxes"),
      navigationBoxId("box-a"),
    ]);
  });

  it("matches full paths and non-ASCII candidates with ordinary lowercasing", () => {
    const folderResult = projectNavigation(buildInput({ query: "alpha/rés" }));
    expect(ids(folderResult.rows)).toContain(navigationFolderId("Projects/Alpha/Résumé"));
    expect(ids(folderResult.rows)).toContain(navigationFolderId("Projects"));

    const tagResult = projectNavigation(buildInput({ query: "历史" }));
    expect(ids(tagResult.rows)).toEqual([
      navigationSectionId("tags"),
      navigationTagId("work"),
      navigationTagId("work/历史"),
    ]);

    const boxResult = projectNavigation(buildInput({ query: "资料" }));
    expect(ids(boxResult.rows)).toEqual([
      navigationSectionId("boxes"),
      navigationBoxId("box-b"),
    ]);
  });

  it("retains nested ancestors and allows a temporary query collapse override", () => {
    const expanded = projectNavigation(buildInput({
      query: "résumé",
      expansion: {
        ...buildInput().expansion,
        folders: { manual: [], reveal: [], query: [], suppressed: [] },
      },
    }));
    expect(ids(expanded.rows)).toEqual([
      navigationSectionId("folders"),
      navigationFolderId("Projects"),
      navigationFolderId("Projects/Alpha"),
      navigationFolderId("Projects/Alpha/Résumé"),
    ]);

    const collapsed = projectNavigation(buildInput({
      query: "résumé",
      expansion: {
        ...buildInput().expansion,
        folders: { manual: [], reveal: [], query: [], suppressed: ["Projects"] },
      },
    }));
    expect(ids(collapsed.rows)).toEqual([
      navigationSectionId("folders"),
      navigationFolderId("Projects"),
    ]);
  });

  it("hides no-match sections and reports one global no-results state", () => {
    const noMatches = projectNavigation(buildInput({ query: "not-a-navigation-item" }));
    expect(noMatches.sections).toEqual([]);
    expect(noMatches.rows).toEqual([]);
    expect(noMatches.noResults).toBe(true);
  });

  it("projects an inert Properties section with empty copy and no child rows", () => {
    const projection = projectNavigation(buildInput());
    const section = projection.sections.find((candidate) => candidate.section === "properties");

    expect(section).toMatchObject({
      id: "section:properties",
      visible: true,
      expanded: true,
      matchedItemCount: 0,
      emptyLabel: "No properties selected — choose which properties to show",
    });
    expect(projection.rows.some((row) => row.section === "properties" && row.kind !== "section"))
      .toBe(false);
  });

  it("collapses the Properties section from sectionCollapsed and hides it during a query", () => {
    const collapsed = projectNavigation(buildInput({
      sectionCollapsed: {
        favorites: false, folders: false, tags: false, properties: true, boxes: false, templates: false, links: false,
      },
    }));
    expect(collapsed.sections.find((section) => section.section === "properties")?.expanded)
      .toBe(false);

    const querying = projectNavigation(buildInput({ query: "work" }));
    expect(querying.sections.some((section) => section.section === "properties")).toBe(false);
  });

  it("keeps stable IDs independent of labels, counts, expansion, and query", () => {
    const first = projectNavigation(buildInput());
    const second = projectNavigation(buildInput({
      query: "alpha",
      favorites: [{ kind: "folder", ref: "Projects/Alpha", label: "Renamed label Alpha", icon: "folder", count: 99, missing: false }],
      expansion: {
        ...buildInput().expansion,
        folders: { manual: [], reveal: [], query: ["Projects"], suppressed: [] },
      },
    }));
    expect(ids(first.rows)).toContain(navigationFavoriteId("folder", "Projects/Alpha"));
    expect(ids(second.rows)).toContain(navigationFavoriteId("folder", "Projects/Alpha"));
    expect(ids(first.rows)).toContain(navigationFolderId("Projects/Alpha"));
    expect(ids(second.rows)).toContain(navigationFolderId("Projects/Alpha"));
  });

  it("projects parent, level, set position/size, counts, and expansion deterministically", () => {
    const projection = projectNavigation(buildInput());
    const projects = projection.rows.find((row) => row.id === navigationFolderId("Projects"));
    const alpha = projection.rows.find((row) => row.id === navigationFolderId("Projects/Alpha"));
    const archiveAlpha = projection.rows.find((row) => row.id === navigationFolderId("Projects/Archive/Alpha"));

    expect(projects).toMatchObject({
      parentId: navigationSectionId("folders"), level: 2, positionInSet: 2, setSize: 2,
      expandable: true, expanded: true, count: 4,
    });
    expect(alpha).toMatchObject({
      parentId: navigationFolderId("Projects"), level: 3, positionInSet: 1, setSize: 2,
      semanticState: "current-range", expanded: true,
    });
    expect(archiveAlpha).toMatchObject({
      parentId: navigationFolderId("Projects"), level: 3, positionInSet: 2, setSize: 2,
    });
  });

  it("keeps range, checked Tag, active file, and disabled state independent", () => {
    const projection = projectNavigation(buildInput({
      scope: { kind: "box", boxId: "box-a" },
      tagsDisabled: true,
      propertiesDisabled: true,
    }));
    const byId = new Map(projection.rows.map((row) => [row.id, row]));

    expect(byId.get(navigationFavoriteId("folder", "Projects/Alpha"))?.semanticState).toBe("none");
    expect(byId.get(navigationFavoriteId("box", "box-a"))?.semanticState).toBe("current-range");
    // Dormant filters keep checked identities visible across source changes.
    expect(byId.get(navigationFavoriteId("tag", "work/current"))?.semanticState).toBe("checked-filter");
    expect(byId.get(navigationFavoriteId("file", "Projects/Alpha/Current.md"))?.semanticState).toBe("active-file");
    expect(byId.get(navigationTagId("work/current"))).toMatchObject({ muted: true, disabled: true, semanticState: "checked-filter" });
    expect(byId.get(navigationBoxId("box-a"))?.semanticState).toBe("current-range");
  });

  it("keeps tags muted and nonfilterable in boxes and links", () => {
    for (const scope of [
      { kind: "box", boxId: "box-a" } as const,
      { kind: "links", notePath: "notes/a.md", direction: "backlinks" } as const,
    ]) {
      const projection = projectNavigation(buildInput({
        scope,
        tagsDisabled: true,
        propertiesDisabled: true,
      }));
      const tagRows = projection.rows.filter((row) => row.kind === "tag");
      expect(tagRows.length).toBeGreaterThan(0);
      expect(tagRows.every(row => row.muted && row.disabled)).toBe(true);
      const tagsSection = projection.sections.find((section) => section.section === "tags");
      expect(tagsSection?.visible).toBe(true);
      expect(tagsSection?.matchedItemCount).toBeGreaterThan(0);
      expect(projection.rows.some((row) => row.id === navigationSectionId("tags"))).toBe(true);
    }
  });

  it("labels the vault root with the supplied localized copy", () => {
    expect(projectNavigation(buildInput()).rows.find((row) => row.id === navigationFolderId(""))).toMatchObject({
      label: "Root /",
    });
    expect(projectNavigation(buildInput({ rootFolderLabel: "根目录 /" }))
      .rows.find((row) => row.id === navigationFolderId(""))?.label).toBe("根目录 /");
  });

  it("keeps zero-count folder metadata muted and filterable", () => {
    const projection = projectNavigation(buildInput({ tagCounts: {} }));
    const rows = projection.rows.filter(row => row.kind === "tag");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(row => row.muted && !row.disabled && row.count === 0)).toBe(true);
  });

  it("matches the localized root folder label", () => {
    expect(ids(projectNavigation(buildInput({ query: "root" })).rows)).toContain(navigationFolderId(""));
    expect(ids(projectNavigation(buildInput({ query: "根目录", rootFolderLabel: "根目录 /" })).rows))
      .toContain(navigationFolderId(""));
  });

  it("omits malformed rows without disturbing valid siblings", () => {
    const projection = projectNavigation(buildInput({
      favorites: [
        { kind: "file", ref: "", label: "Invalid", icon: "file", count: 0, missing: false },
        { kind: "file", ref: "ok.md", label: "Okay", icon: "file", count: 0, missing: false },
      ],
      boxes: [
        { id: "", name: "Invalid", cardCount: 0 },
        { id: "ok", name: "Okay", cardCount: 0 },
      ],
    }));
    expect(ids(projection.rows)).toContain(navigationFavoriteId("file", "ok.md"));
    expect(ids(projection.rows)).toContain(navigationBoxId("ok"));
    expect(ids(projection.rows)).not.toContain(navigationFavoriteId("file", ""));
    expect(ids(projection.rows)).not.toContain(navigationBoxId(""));
  });

  it("projects sections, rows, and ARIA positions from the supplied section order", () => {
    const order = ["boxes", "tags", "folders", "favorites"] as const;
    // C2: Properties inserts immediately before Boxes in a stored old order.
    const expected = ["properties", "boxes", "tags", "folders", "favorites", "links", "templates"] as const;
    const projection = projectNavigation(buildInput({ sectionOrder: order }));
    expect(projection.sections.map((section) => section.section)).toEqual([...expected]);
    expect(projection.rows[0]?.id).toBe(navigationSectionId("properties"));
    const sectionRows = projection.rows.filter((row) => row.kind === "section");
    expect(sectionRows.map((row) => ({
      section: row.section, positionInSet: row.positionInSet, setSize: row.setSize,
    }))).toEqual(expected.map((section, index) => ({
      section, positionInSet: index + 1, setSize: expected.length,
    })));
  });

  it("normalizes a malformed section order before projecting", () => {
    const projection = projectNavigation(buildInput({
      sectionOrder: ["tags", "tags", "nope", 7] as unknown as NavigationProjectionInput["sectionOrder"],
    }));
    expect(projection.sections.map((section) => section.section)).toEqual([
      "tags", "favorites", "folders", "properties", "boxes", "links", "templates",
    ]);
  });

  it("keeps reordered relative sequence and filtered ARIA positions under query", () => {
    const projection = projectNavigation(buildInput({
      sectionOrder: ["boxes", "tags", "folders", "favorites"],
      query: "current",
    }));
    expect(projection.sections.map((section) => section.section)).toEqual(["tags", "favorites"]);
    const sectionRows = projection.rows.filter((row) => row.kind === "section");
    expect(sectionRows).toHaveLength(2);
    expect(sectionRows[0]).toMatchObject({ section: "tags", positionInSet: 1, setSize: 2 });
    expect(sectionRows[1]).toMatchObject({ section: "favorites", positionInSet: 2, setSize: 2 });
  });
});

describe("resolveNavigationFocus", () => {
  const section = (id: string, semanticState: NavigationRow["semanticState"] = "none"): NavigationRow => ({
    id,
    kind: "section",
    section: "folders",
    parentId: null,
    level: 1,
    positionInSet: 1,
    setSize: 1,
    expandable: true,
    expanded: true,
    disabled: false,
    semanticState,
    label: id,
    fullPath: null,
    count: 0,
    icon: null,
    menuTarget: { section: "folders", scope: "header" },
  });

  it("prefers stable ID, then current range, then prior index, then first section", () => {
    const previous = [section("a"), section("b"), section("c")];
    expect(resolveNavigationFocus(previous, [section("a"), section("b")], "b")).toBe("b");
    expect(resolveNavigationFocus(previous, [section("a"), section("range", "current-range")], "c")).toBe("range");
    expect(resolveNavigationFocus(previous, [section("a"), section("x")], "c")).toBe("x");
    expect(resolveNavigationFocus([], [section("first")], null)).toBe("first");
    expect(resolveNavigationFocus(previous, [], "b")).toBeNull();
  });
});

describe("projectNavigation — properties", () => {
  const value = (ref: PropertyScalarRef, label: string, count: number): PropertyValueFacet =>
    ({ ref, label, count });

  const statusFacet: PropertyFacet = {
    key: "status",
    label: "Status",
    valuedCount: 3,
    missingCount: 1,
    values: [
      value({ kind: "text", value: "open" }, "open", 2),
      value({ kind: "text", value: "closed" }, "closed", 1),
      value({ kind: "missing" }, "Unassigned", 1),
    ],
  };

  const priorityFacet: PropertyFacet = {
    key: "priority",
    label: "Priority",
    valuedCount: 2,
    missingCount: 2,
    values: [
      value({ kind: "number", value: 1 }, "1", 1),
      value({ kind: "number", value: 2 }, "2", 1),
    ],
  };

  const propertyExpansion = (
    manual: string[] = [],
    query: string[] = [],
    suppressed: string[] = [],
  ) => ({ manual, reveal: [], query, suppressed });

  function withProperties(overrides: Partial<NavigationProjectionInput> = {}): NavigationProjectionInput {
    return buildInput({
      properties: [statusFacet, priorityFacet],
      ...overrides,
    });
  }

  it("keeps properties muted and expandable with nonfilterable values in links", () => {
    const projection = projectNavigation(withProperties({
      scope: { kind: "links", notePath: "notes/a.md", direction: "outgoing" },
      tagsDisabled: true,
      propertiesDisabled: true,
      expansion: { ...buildInput().expansion, properties: propertyExpansion(["status"]) },
    }));
    const rows = projection.rows.filter(row => row.kind === "property" || row.kind === "property-value");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(row => row.muted)).toBe(true);
    expect(rows.filter(row => row.kind === "property-value").every(row => row.disabled)).toBe(true);
    expect(rows.find(row => row.id === navigationPropertyId("status"))).toMatchObject({ expanded: true, disabled: false });
    const propertiesSection = projection.sections.find((section) => section.section === "properties");
    expect(propertiesSection?.visible).toBe(true);
    expect(propertiesSection?.matchedItemCount).toBe(2);
    expect(projection.rows.some((row) => row.id === navigationSectionId("properties"))).toBe(true);
  });

  it("places property rows between Tags and Boxes in canonical order", () => {
    const projection = projectNavigation(withProperties({
      expansion: { ...buildInput().expansion, properties: propertyExpansion(["status"]) },
    }));
    expect(projection.sections.map((section) => section.section)).toEqual([
      "favorites", "folders", "tags", "properties", "boxes", "links", "templates",
    ]);
    const statusIndex = projection.rows.findIndex((row) => row.id === navigationPropertyId("status"));
    const tagsIndex = projection.rows.findIndex((row) => row.id === navigationSectionId("tags"));
    const boxesIndex = projection.rows.findIndex((row) => row.id === navigationSectionId("boxes"));
    expect(statusIndex).toBeGreaterThan(tagsIndex);
    expect(statusIndex).toBeLessThan(boxesIndex);
  });

  it("projects key rows at level 2 with list icon and value rows at level 3 with dot icon", () => {
    const projection = projectNavigation(withProperties({
      expansion: { ...buildInput().expansion, properties: propertyExpansion(["status"]) },
    }));
    expect(projection.rows.find((row) => row.id === navigationPropertyId("status"))).toMatchObject({
      kind: "property",
      section: "properties",
      level: 2,
      parentId: navigationSectionId("properties"),
      expandable: true,
      expanded: true,
      count: 3,
      icon: "list",
      semanticState: "none",
      propertyKey: "status",
    });
    expect(projection.rows.find((row) =>
      row.id === navigationPropertyValueId("status", { kind: "text", value: "open" }))).toMatchObject({
      kind: "property-value",
      section: "properties",
      level: 3,
      parentId: navigationPropertyId("status"),
      expandable: false,
      expanded: false,
      count: 2,
      icon: "dot",
      propertyKey: "status",
      value: { kind: "text", value: "open" },
    });
  });

  it("collapses a key without persisted expansion to hide its value rows", () => {
    const projection = projectNavigation(withProperties({
      expansion: { ...buildInput().expansion, properties: propertyExpansion([]) },
    }));
    expect(projection.rows.find((row) => row.id === navigationPropertyId("status"))).toMatchObject({
      expandable: true,
      expanded: false,
    });
    expect(projection.rows.some((row) => row.kind === "property-value")).toBe(false);
  });

  it("marks active-clause value refs checked-filter and leaves key rows unchecked", () => {
    const projection = projectNavigation(withProperties({
      propertyClauses: [
        { key: "status", values: [{ kind: "text", value: "open" }, { kind: "missing" }] },
      ],
      expansion: { ...buildInput().expansion, properties: propertyExpansion(["status"]) },
    }));
    const byId = new Map(projection.rows.map((row) => [row.id, row]));
    expect(byId.get(navigationPropertyValueId("status", { kind: "text", value: "open" }))?.semanticState)
      .toBe("checked-filter");
    expect(byId.get(navigationPropertyValueId("status", { kind: "missing" }))?.semanticState)
      .toBe("checked-filter");
    expect(byId.get(navigationPropertyValueId("status", { kind: "text", value: "closed" }))?.semanticState)
      .toBe("none");
    expect(byId.get(navigationPropertyId("status"))?.semanticState).toBe("none");
  });

  it("retains a key-label-only match but does not auto-expand it", () => {
    const projection = projectNavigation(withProperties({
      query: "status",
      expansion: { ...buildInput().expansion, properties: propertyExpansion([]) },
    }));
    expect(projection.sections.some((section) => section.section === "properties")).toBe(true);
    expect(projection.rows.some((row) => row.id === navigationPropertyId("status"))).toBe(true);
    expect(projection.rows.some((row) => row.id === navigationPropertyId("priority"))).toBe(false);
    expect(projection.rows.some((row) => row.kind === "property-value")).toBe(false);
  });

  it("auto-expands an ancestor to matching value labels and drops non-matching siblings", () => {
    const projection = projectNavigation(withProperties({
      query: "closed",
      expansion: { ...buildInput().expansion, properties: propertyExpansion([]) },
    }));
    const statusKey = projection.rows.find((row) => row.id === navigationPropertyId("status"));
    expect(statusKey).toMatchObject({ expanded: true });
    expect(projection.rows.some((row) =>
      row.id === navigationPropertyValueId("status", { kind: "text", value: "closed" }))).toBe(true);
    expect(projection.rows.some((row) =>
      row.id === navigationPropertyValueId("status", { kind: "text", value: "open" }))).toBe(false);
    expect(projection.rows.some((row) => row.id === navigationPropertyId("priority"))).toBe(false);
  });

  it("omits unmatched enabled properties during a query and reports no-results when none match", () => {
    const matching = projectNavigation(withProperties({ query: "closed" }));
    expect(matching.rows.some((row) => row.id === navigationPropertyId("priority"))).toBe(false);
    expect(matching.rows.some((row) => row.id === navigationPropertyId("status"))).toBe(true);

    const noMatch = projectNavigation(withProperties({ query: "not-a-property" }));
    expect(noMatch.sections.some((section) => section.section === "properties")).toBe(false);
  });

  it("assigns set metadata across keys and their value rows", () => {
    const projection = projectNavigation(withProperties({
      expansion: { ...buildInput().expansion, properties: propertyExpansion(["status", "priority"]) },
    }));
    expect(projection.rows.find((row) => row.id === navigationPropertyId("status"))).toMatchObject({
      positionInSet: 2,
      setSize: 2,
    });
    expect(projection.rows.find((row) => row.id === navigationPropertyId("priority"))).toMatchObject({
      positionInSet: 1,
      setSize: 2,
    });
    expect(projection.rows.find((row) =>
      row.id === navigationPropertyValueId("status", { kind: "text", value: "open" }))).toMatchObject({
      positionInSet: 2,
      setSize: 3,
    });
    expect(projection.rows.find((row) =>
      row.id === navigationPropertyValueId("status", { kind: "missing" }))).toMatchObject({
      positionInSet: 3,
      setSize: 3,
    });
  });

  it("ignores malformed facet entries without disturbing valid siblings", () => {
    const projection = projectNavigation(buildInput({
      properties: [
        statusFacet,
        { key: "", label: "Invalid", valuedCount: 0, missingCount: 0, values: [] },
        { key: "bad", label: "Bad", valuedCount: 0, missingCount: 0, values: "nope" } as unknown as PropertyFacet,
      ],
      expansion: { ...buildInput().expansion, properties: propertyExpansion(["status"]) },
    }));
    expect(projection.rows.some((row) => row.id === navigationPropertyId("status"))).toBe(true);
    // An empty key is dropped entirely; a malformed `values` field degrades to no value rows.
    expect(projection.rows.some((row) => row.id === navigationPropertyId(""))).toBe(false);
    expect(projection.rows.find((row) => row.id === navigationPropertyId("bad"))).toMatchObject({
      expandable: false,
      expanded: false,
    });
    expect(projection.rows.some((row) => row.kind === "property-value" && row.propertyKey === "bad"))
      .toBe(false);
  });
  it("falls back to the key for malformed property labels during name sorting", () => {
    const projection = projectNavigation(withProperties({ properties: [
      { ...statusFacet, label: undefined } as unknown as PropertyFacet,
      { ...priorityFacet, label: null } as unknown as PropertyFacet,
    ] }));
    expect(projection.rows.filter((row) => row.kind === "property").map((row) => row.label)).toEqual(["priority", "status"]);
  });

  it("encodes property IDs collision-free for delimiter-like keys and type-distinct values", () => {
    expect(navigationPropertyId("status:open")).not.toBe(
      navigationPropertyValueId("status", { kind: "text", value: "open" }));
    expect(navigationPropertyId('status:["t","open"]')).not.toBe(
      navigationPropertyValueId("status", { kind: "text", value: "open" }));
    expect(navigationPropertyValueId("a", { kind: "text", value: "1" })).not.toBe(
      navigationPropertyValueId("a", { kind: "number", value: 1 }));
    expect(navigationPropertyValueId("a", { kind: "text", value: "x" })).not.toBe(
      navigationPropertyValueId("a", { kind: "number", value: 0 }));
  });
});

describe("projectNavigation — links", () => {
  it("places the Links section before Templates by default with two leaves", () => {
    const projection = projectNavigation(buildInput({ linksDisabled: false }));
    expect(projection.sections.map((section) => section.section).slice(-2)).toEqual(["links", "templates"]);
    const sectionIndex = projection.rows.findIndex((row) => row.id === navigationSectionId("links"));
    expect(projection.rows[sectionIndex]).toMatchObject({ kind: "section", section: "links" });
    expect(projection.rows[sectionIndex + 1]).toMatchObject({
      id: navigationLinksId("outgoing"), kind: "links", direction: "outgoing",
    });
    expect(projection.rows[sectionIndex + 2]).toMatchObject({
      id: navigationLinksId("backlinks"), kind: "links", direction: "backlinks",
    });
  });

  it("emits only the Links header when the section is collapsed", () => {
    const projection = projectNavigation(buildInput({
      sectionCollapsed: {
        favorites: false, folders: false, tags: false, properties: false, boxes: false, templates: false, links: true,
      },
    }));
    const linksRows = projection.rows.filter((row) => row.section === "links");
    expect(linksRows).toHaveLength(1);
    expect(linksRows[0]).toMatchObject({ kind: "section", expanded: false });
  });

  it("keeps missing Templates beside Links in a custom sectionOrder", () => {
    const projection = projectNavigation(buildInput({
      sectionOrder: ["links", "favorites", "folders", "tags", "properties", "boxes"],
    }));
    expect(projection.sections.map((section) => section.section)).toEqual([
      "links", "templates", "favorites", "folders", "tags", "properties", "boxes",
    ]);
    expect(projection.rows[0]?.id).toBe(navigationSectionId("links"));
  });

  it("hides the Links section when a query matches no leaf", () => {
    const noLeaf = projectNavigation(buildInput({ query: "alpha" }));
    expect(noLeaf.sections.some((section) => section.section === "links")).toBe(false);

    const outgoing = projectNavigation(buildInput({ query: "outgoing" }));
    expect(outgoing.sections.some((section) => section.section === "links")).toBe(true);
    expect(outgoing.rows.filter((row) => row.kind === "links").map((row) => row.id)).toEqual([
      navigationLinksId("outgoing"),
    ]);
  });
});

describe("manual folder order projection", () => {
  const folders = [folder("/", "/"), folder("A", "A", [folder("x", "A/x"), folder("y", "A/y")]),
    folder("B", "B"), folder("C", "C")];
  it("orders before filtering and computes ARIA positions in the final visible sibling order", () => {
    const input = buildInput({ folders, folderSiblingOrders: { "": ["C", "A", "B"], A: ["A/y", "A/x"] },
      expansion: { folders: { manual: ["A"], reveal: [], query: [], suppressed: [] },
        tags: { manual: [], reveal: [], query: [], suppressed: [] }, queryCollapsedSections: [] } });
    const original = JSON.stringify(folders);
    const all = projectNavigation(input).rows.filter((row) => row.kind === "folder");
    expect(all.map((row) => row.folderPath)).toEqual(["", "C", "A", "A/y", "A/x", "B"]);
    expect(all.filter((row) => row.level === 2).map((row) => [row.positionInSet, row.setSize])).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]]);
    const filtered = projectNavigation({ ...input, query: "A/" }).rows.filter((row) => row.kind === "folder");
    expect(filtered.map((row) => row.folderPath)).toEqual(["A", "A/y", "A/x"]);
    expect(filtered[1].positionInSet).toBe(1);
    expect(filtered[1].setSize).toBe(2);
    expect(JSON.stringify(folders)).toBe(original);
    expect(all.find((row) => row.folderPath === "A")?.directCount).toBe(folders[1].directCount);
  });
});

describe("hidden navigation projection", () => {
  it("prunes subtrees before query and all expansion layers while keeping favorites and source counts", () => {
    const input = buildInput({ hiddenFolderPaths: ["Projects/Alpha"], hiddenTagPaths: ["work"] });
    const before = structuredClone(input);
    const projected = projectNavigation(input);
    expect(projected.rows.some((row) => row.kind === "folder" && row.folderPath.startsWith("Projects/Alpha"))).toBe(false);
    expect(projected.rows.some((row) => row.kind === "tag")).toBe(false);
    expect(projected.rows.filter((row) => row.kind === "favorite")).toHaveLength(4);
    expect(projected.rows.find((row) => row.id === "folder:Projects")).toMatchObject({ count: 4 });
    expect(input).toEqual(before);
    for (const query of ["résumé", "current", "历史"]) {
      const queried = projectNavigation({ ...input, query });
      expect(queried.rows.some((row) => row.kind === "tag" || row.id === "folder:Projects/Alpha/Résumé")).toBe(false);
    }
  });

  it("uses slash boundaries and visible children for expansion", () => {
    const projected = projectNavigation(buildInput({
      hiddenFolderPaths: ["work/child"], hiddenTagPaths: ["work"],
      folders: [folder("work", "work", [folder("child", "work/child")]), folder("workspace", "workspace")],
      tags: [tag("work", "Work", [tag("work/child", "Child")], true), tag("workspace", "Workspace")],
    }));
    expect(projected.rows.find((row) => row.id === "folder:work")).toMatchObject({ expandable: false, expanded: false });
    expect(projected.rows.find((row) => row.id === "folder:workspace")).toBeDefined();
    expect(projected.rows.find((row) => row.id === "tag:workspace")).toBeDefined();
    expect(projected.rows.find((row) => row.id === "tag:work")).toBeUndefined();
  });

  it("hides every section including headers, preserves its layout on restore, and allows all hidden", () => {
    const input = buildInput();
    const original = projectNavigation(input);
    for (const section of input.sectionOrder) {
      const hidden = projectNavigation({ ...input, hiddenNavSections: [section] });
      expect(hidden.rows.some((row) => row.section === section)).toBe(false);
      expect(hidden.sections.some((row) => row.section === section)).toBe(false);
      const headers = hidden.rows.filter((row) => row.kind === "section");
      expect(headers.map((row) => row.positionInSet)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(headers.every((row) => row.setSize === 6)).toBe(true);
    }
    for (const query of ["", "work"]) {
      const hidden = projectNavigation({ ...input, query, hiddenNavSections: input.sectionOrder });
      expect(hidden.rows).toEqual([]);
      expect(hidden.allSectionsHidden).toBe(true);
      expect(resolveNavigationFocus(original.rows, hidden.rows, "tag:work")).toBeNull();
    }
    expect(projectNavigation({ ...input, hiddenNavSections: [] })).toEqual(original);
  });
});

describe("template navigation projection", () => {
  const templates = [
    { id: "daily", filePath: "Templates/Daily {{date}}.md", label: "Daily {{date}}.md", unavailable: false },
    { id: "lost", filePath: "Missing/Archive.md", label: "Archive.md", unavailable: true },
  ];
  it("keeps registration order, stable menu targets, missing rows, and folder scope semantics", () => {
    const rows = projectNavigation(buildInput({ templates })).rows.filter((row) => row.kind === "template");
    expect(rows.map((row) => row.templateId)).toEqual(["daily", "lost"]);
    expect(rows[1]).toMatchObject({ id: "template:lost", unavailable: true, disabled: false,
      semanticState: "none", menuTarget: { section: "templates", scope: "item", itemId: "lost" },
      parentId: "section:templates", positionInSet: 2, setSize: 2 });
  });
  it("matches filename and path, opens a collapsed section while querying, and respects section hiding", () => {
    const input = buildInput({ templates, query: "MISSING/", sectionCollapsed: { ...buildInput().sectionCollapsed, templates: true } });
    expect(projectNavigation(input).rows.map((row) => row.id)).toEqual(["section:templates", "template:lost"]);
    expect(projectNavigation({ ...input, hiddenNavSections: ["templates"] }).rows).toEqual([]);
    expect(projectNavigation({ ...input, query: "" }).rows.some((row) => row.kind === "template")).toBe(false);
  });
});
