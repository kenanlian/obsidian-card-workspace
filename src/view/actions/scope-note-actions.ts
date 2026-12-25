import { FolderPickerModal } from "../../FolderPickerModal";
import { queryEffective, queryFolders } from "../../query";
import type { QueryGroup } from "../../query-types";
import type { PropertyFilterClause } from "../../property-filter-settings";
import { getBrowseFilter } from "../stream-browse-state";
import { resolveSourceCapabilities } from "../source-capabilities";
import { serializePropertyScalarRef } from "../../property-filter-settings";
import { buildPropertyFacets } from "../property-facets";
import { getFileFrontmatter } from "../metadata-utils";
import { orderPropertyNavigation } from "../property-navigation-projection";
import { resolveNewNoteFolderPath } from "../scope";
import type { ViewContext } from "../view-context";

export interface ScopeNoteActionsDeps {
  context: ViewContext;
  createNote: (folderPath: string, tags: string[], properties: Record<string, string | number | boolean>, boxId?: string) => Promise<void>;
}

// Only positive requirements in a conjunction can be safely copied to a new note.
function inheritedValues(tree: QueryGroup, tags: string[], clauses: PropertyFilterClause[]) {
  const byKey = new Map<string, PropertyFilterClause | null>();
  function visit(group: QueryGroup) {
    if (group.operator !== "and") return;
    for (const node of group.children) {
      if (node.kind === "group") visit(node);
      if (node.kind === "tag" && node.operator === "has" && !tags.includes(node.tag)) tags.push(node.tag);
      if (node.kind === "property" && (node.operator === "eq" || node.operator === "any" || node.operator === "all")
          && node.values.length === 1 && node.values[0].kind !== "missing") {
        byKey.set(node.key, byKey.has(node.key) ? null : { key: node.key, values: node.values });
      }
    }
  }
  visit(tree);
  for (const clause of byKey.values()) {
    if (clause && !clauses.some(item => item.key === clause.key)) clauses.push(clause);
  }
}

/** Capture the committed source and complete filter ordering before any await. */
export class ScopeNoteActions {
  constructor(private readonly deps: ScopeNoteActionsDeps) {}

  createNote(): Promise<void> {
    const { context } = this.deps;
    const scope = context.store.getScope();
    const settings = context.getSettings();
    const folderPath = resolveNewNoteFolderPath(scope, settings.lastFolderPath, settings.boxNewNoteFolderPath);
    const capabilities = resolveSourceCapabilities(scope, context.store.getDrawPaths() !== null);
    const filter = getBrowseFilter(context);
    const tags = capabilities.browseTagFilter ? [...filter.tags] : [];
    const properties: Record<string, string | number | boolean> = Object.create(null) as Record<string, string | number | boolean>;
    if (capabilities.browsePropertyFilter) {
      const clauses = [...filter.properties];
      if (filter.tree) inheritedValues(filter.tree, tags, clauses);
      const facets = buildPropertyFacets(context.store.getBaseCards(), clauses.map((clause) => clause.key), clauses,
        (file) => getFileFrontmatter(context.getApp(), file), context.getUiStrings().property);
      for (const facet of orderPropertyNavigation(facets, settings.navigationSorting)) {
        const selected = new Set(clauses.find((clause) => clause.key === facet.key)?.values.map(serializePropertyScalarRef));
        const ref = facet.values.find((value) => value.ref.kind !== "missing" && selected.has(serializePropertyScalarRef(value.ref)))?.ref;
        if (ref && ref.kind !== "missing" && facet.key !== "tags" && facet.key !== "tag") properties[facet.label] = ref.value;
      }
    }
    if (scope.kind === "folder" && filter.tree && queryEffective(filter.tree)) {
      const folders = queryFolders(filter.tree);
      if (folders?.length !== 1 || folders[0].path !== scope.path) {
        new FolderPickerModal(context.getApp(), folder => {
          void this.deps.createNote(folder.path === "/" ? "" : folder.path, tags, properties)
            .catch((error: unknown) => context.notify(context.getUiStrings().view.folderManagement.createFileFailed(String(error))));
        }, context.getUiStrings().folderPicker.selectFolderTitle).open();
        return Promise.resolve();
      }
    }
    return scope.kind === "box"
      ? this.deps.createNote(folderPath, tags, properties, scope.boxId)
      : this.deps.createNote(folderPath, tags, properties);
  }
}
