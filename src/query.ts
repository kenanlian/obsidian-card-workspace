import type { CachedMetadata, TFile } from "obsidian";
import {
  normalizePropertyFilterClauses, normalizePropertyKey, normalizePropertyScalarRef, serializePropertyScalarRef,
  type PropertyFilterClause, type PropertyScalarRef,
} from "./property-filter-settings";
import type { QueryCondition, QueryGroup, QueryNode } from "./query-types";
import { resolveCardFileKind } from "./view/file-kind";
import { getTagEntriesFromCache } from "./view/metadata-utils";
import { extractPropertyScalars } from "./view/property-metadata";
import { normalizeTagPath, tagPathMatchesFilter } from "./view/tag-tree";
import type { Rule } from "./view/types";

type Folder = { path: string; includeSubfolders: boolean };
type Property = Extract<QueryCondition, { kind: "property" }>;

let sequence = 0;
export function newQueryId(): string {
  return `q-${Date.now().toString(36)}-${++sequence}`;
}

export function emptyQuery(): QueryGroup {
  return { kind: "group", id: newQueryId(), operator: "and", children: [] };
}

export function fromSimple(
  filter: { tags: string[]; properties: PropertyFilterClause[] },
  folder?: Folder,
): QueryGroup {
  const children: QueryNode[] = [];
  if (folder) children.push({
    kind: "folder", id: "folder", operator: "in", path: folder.path,
    includeSubfolders: folder.includeSubfolders,
  });
  filter.tags.forEach((tag, i) => children.push({
    kind: "tag", id: `tag-${i}`, operator: "has", tag: normalizeTagPath(tag),
  }));
  normalizePropertyFilterClauses(filter.properties).forEach(({ key, values }, i) => children.push({
    kind: "property", id: `property-${i}`, key, operator: "any",
    values,
  }));
  return { kind: "group", id: "browse", operator: "and", children };
}

export function fromRules(rules: readonly Rule[]): QueryGroup {
  // Reserve authored identities before assigning deterministic migration ids.
  const ids = new Set(rules.map(rule => rule.id));
  function unique(id: string): string {
    while (ids.has(id)) id += "-";
    ids.add(id);
    return id;
  }
  const children = rules.map((rule, index) => {
    const group = fromSimple(rule, { path: rule.folder, includeSubfolders: rule.includeSubfolders });
    for (const child of group.children) child.id = unique(`rule-${index}/${child.id}`);
    return { ...group, id: rule.id, name: rule.name, rule: true };
  });
  return { kind: "group", id: unique("rules"), operator: "or", children };
}

// Compare calendar days as UTC day numbers. Only the supplied clock is read
// in local time, so a daylight saving transition never changes a window size.
const DAY = 86400000;
function isoDay(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(value);
  if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)) return date.getTime() / DAY;
}

/** Reject the entire tree on invalid input. Dropping one AND or NOT child
 * could unexpectedly add files to a saved box. */
export function normalizeQuery(raw: unknown): QueryGroup | undefined {
  const ids = new Set<string>();
  function parse(input: unknown, depth: number): QueryNode | undefined {
    if (depth > 128 || !input || typeof input !== "object" || Array.isArray(input)) return;
    const data = input as Record<string, unknown>;
    const { kind, id, operator, value } = data;
    if (typeof id !== "string" || !id.trim() || ids.has(id)) return;
    ids.add(id);
    if (kind === "group") {
      if (operator !== "and" && operator !== "or" && operator !== "not") return;
      if (!Array.isArray(data.children)) return;
      const group: QueryGroup = { kind, id, operator, children: [] };
      if (data.name !== undefined) {
        if (typeof data.name !== "string") return;
        group.name = data.name;
      }
      if (data.rule !== undefined) {
        if (typeof data.rule !== "boolean") return;
        group.rule = data.rule;
      }
      for (const entry of data.children) {
        const child = parse(entry, depth + 1);
        if (!child) return;
        group.children.push(child);
      }
      return group;
    }
    if (kind === "folder") {
      const { path, includeSubfolders } = data;
      if (operator !== "in" && operator !== "outside") return;
      if (typeof path !== "string" || typeof includeSubfolders !== "boolean") return;
      if (path && path.split("/").some(part => !part || part === "." || part === "..")) return;
      return { kind, id, operator, path, includeSubfolders };
    }
    if (kind === "tag") {
      if (typeof data.tag !== "string") return;
      const tag = normalizeTagPath(data.tag);
      if (operator === "empty" || operator === "notEmpty"
        || (tag && (operator === "has" || operator === "lacks"))) return { kind, id, operator, tag };
      return;
    }
    const key = normalizePropertyKey(data.key);
    if (kind !== "property" || !key) return;
    switch (operator) {
      case "exists": case "absent": case "empty": case "notEmpty":
      case "today": case "yesterday": case "tomorrow":
        return { kind, id, key, operator };
      case "eq": case "neq": case "any": case "all": case "none": {
        if (!Array.isArray(data.values) || !data.values.length) return;
        const values: PropertyScalarRef[] = [];
        for (const item of data.values) {
          const ref = normalizePropertyScalarRef(item);
          if (!ref) return;
          values.push(ref);
        }
        return { kind, id, key, operator, values };
      }
      case "contains": case "excludes": case "starts": case "ends":
        if (typeof value === "string" && value.length) return { kind, id, key, operator, value };
        return;
      case "gt": case "gte": case "lt": case "lte":
        if (typeof value === "number" && Number.isFinite(value)) return { kind, id, key, operator, value };
        return;
      case "lastDays": case "nextDays":
        if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return { kind, id, key, operator, value };
        return;
      case "on": case "before": case "after": case "onOrBefore": case "onOrAfter":
        if (typeof value === "string" && isoDay(value) !== undefined) return { kind, id, key, operator, value };
        return;
    }
  }
  const tree = parse(raw, 0);
  return tree?.kind === "group" ? tree : undefined;
}

export function queryNeedsMetadata(tree: QueryGroup): boolean {
  return tree.children.some(child => child.kind === "group" ? queryNeedsMetadata(child) : child.kind !== "folder");
}

export function queryEffective(tree: QueryGroup): boolean {
  return tree.children.some(child => child.kind !== "group" || queryEffective(child));
}

export function queryRelative(tree: QueryGroup): boolean {
  return tree.children.some(child => child.kind === "group" ? queryRelative(child)
    : ["today", "yesterday", "tomorrow", "lastDays", "nextDays"].includes(child.operator));
}

/** A positive folder bounds an AND. Every effective OR branch must be
 * bounded independently. A negated group gives no positive bound. */
export function queryFolders(tree: QueryGroup): Folder[] | null {
  if (tree.operator === "not") return null;
  const folders: Folder[] = [];
  for (const child of tree.children) {
    if (child.kind === "group" && !queryEffective(child)) continue;
    const scope = child.kind === "group" ? queryFolders(child)
      : child.kind === "folder" && child.operator === "in"
        ? [{ path: child.path, includeSubfolders: child.includeSubfolders }] : null;
    if (tree.operator === "and") {
      if (scope) return scope;
    } else if (!scope) return null;
    else folders.push(...scope);
  }
  return folders.length ? folders : null;
}

class Candidate {
  private tags?: ReturnType<typeof getTagEntriesFromCache>;
  private properties?: Map<string, PropertyScalarRef[]>;

  constructor(readonly file: TFile, private cache: CachedMetadata | null) {}

  getTags() {
    return this.tags ??= getTagEntriesFromCache(this.cache);
  }

  values(key: string) {
    this.properties ??= new Map(extractPropertyScalars(
      resolveCardFileKind(this.file) === "markdown" ? this.cache?.frontmatter ?? null : null,
    ).map(entry => [entry.key, entry.values]));
    return this.properties.get(key);
  }
}

type Predicate = (candidate: Candidate) => boolean;

function compileProperty(condition: Property, today: number): Predicate {
  const { operator } = condition;
  const key = normalizePropertyKey(condition.key) ?? "";
  switch (operator) {
    case "exists": return file => file.values(key) !== undefined;
    case "absent": return file => file.values(key) === undefined;
    case "empty": return file => file.values(key)?.length === 0;
    case "notEmpty": return file => !!file.values(key)?.length;
    case "eq": case "neq": case "any": case "none": case "all": {
      const expected = new Set(condition.values.map(serializePropertyScalarRef));
      const missing = expected.has(serializePropertyScalarRef({ kind: "missing" }));
      return file => {
        const values = file.values(key);
        if (!values?.length) return missing && operator !== "neq" && operator !== "none"
          && (operator !== "all" || expected.size === 1);
        const contains = (ref: PropertyScalarRef) => expected.has(serializePropertyScalarRef(ref));
        if (operator === "all") return values.filter(contains).length === expected.size;
        return values.some(contains) !== (operator === "neq" || operator === "none");
      };
    }
    case "contains": case "excludes": case "starts": case "ends": {
      const text = condition.value;
      return file => {
        const values = file.values(key);
        if (!values?.length) return false;
        const matches = values.some(ref => ref.kind === "text" && (
          operator === "starts" ? ref.value.startsWith(text)
            : operator === "ends" ? ref.value.endsWith(text) : ref.value.includes(text)
        ));
        return operator === "excludes" ? !matches && values.some(ref => ref.kind === "text") : matches;
      };
    }
    case "gt": case "gte": case "lt": case "lte": {
      const limit = condition.value;
      return file => !!file.values(key)?.some(ref => ref.kind === "number" && (
        operator === "gt" ? ref.value > limit : operator === "gte" ? ref.value >= limit
          : operator === "lt" ? ref.value < limit : ref.value <= limit
      ));
    }
  }
  const target = "value" in condition && typeof condition.value === "string" ? isoDay(condition.value) : today;
  return file => !!file.values(key)?.some(ref => {
    if (ref.kind !== "text" || target === undefined) return false;
    const day = isoDay(ref.value);
    if (day === undefined) return false;
    switch (operator) {
      case "before": return day < target;
      case "after": return day > target;
      case "onOrBefore": return day <= target;
      case "onOrAfter": return day >= target;
      case "yesterday": return day === today - 1;
      case "tomorrow": return day === today + 1;
      case "lastDays": return day <= today && day > today - condition.value;
      case "nextDays": return day >= today && day < today + condition.value;
      default: return day === target;
    }
  });
}

export function compileQuery(tree: QueryGroup, now = new Date()): (file: TFile, cache: CachedMetadata | null) => boolean {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY;
  function compile(node: QueryNode): Predicate | undefined {
    const { operator } = node;
    switch (node.kind) {
      case "group": {
        const children = node.children.map(compile).filter((p): p is Predicate => !!p);
        if (!children.length) return;
        if (operator === "and") return file => children.every(matches => matches(file));
        return file => children.some(matches => matches(file)) !== (operator === "not");
      }
      case "folder": {
        const prefix = node.path ? node.path + "/" : "";
        return ({ file }) => {
          const inside = file.path.startsWith(prefix) && (node.includeSubfolders || !file.path.includes("/", prefix.length));
          return inside === (operator === "in");
        };
      }
      case "tag": {
        const tag = normalizeTagPath(node.tag);
        if (operator === "empty") return file => !file.getTags().length;
        if (operator === "notEmpty") return file => !!file.getTags().length;
        return file => file.getTags().some(entry => tagPathMatchesFilter(entry.normalized, tag)) === (operator === "has");
      }
      case "property": return compileProperty(node, today);
    }
  }
  const matches = compile(tree);
  return matches ? (file, cache) => matches(new Candidate(file, cache)) : () => true;
}
