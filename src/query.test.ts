import type { CachedMetadata, TFile } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import {
  compileQuery, emptyQuery, fromRules, fromSimple, normalizeQuery, queryEffective, queryFolders, queryRelative,
} from "./query";
import type { QueryGroup, QueryNode } from "./query-types";

const file = (path = "A/n.md") => ({ path }) as TFile;
const cache = (frontmatter: Record<string, unknown>, tags: string[] = []) =>
  ({ frontmatter, tags: tags.map(tag => ({ tag })) }) as CachedMetadata;
const group = (operator: QueryGroup["operator"], ...children: QueryNode[]): QueryGroup =>
  ({ ...emptyQuery(), operator, children });
const property = { kind: "property", id: "p", key: "k" } as const;
const folder = { kind: "folder", id: "f", operator: "in", path: "A", includeSubfolders: false } as const;
const tag = { kind: "tag", id: "t", operator: "has", tag: "#Work" } as const;
const now = new Date(2024, 2, 1, 23, 59);
const matches = (node: QueryNode, k: unknown) => compileQuery(group("and", node), now)(file(), cache({ k }));

describe("query migration and validation", () => {
  it("preserves rule identities, names, root scope, conjunction and typed legacy missing", () => {
    const rules = [
      { id: "rules", folder: "", includeSubfolders: false, name: "", tags: [], properties: [] },
      { id: "rule-0/folder", folder: "A", includeSubfolders: true, name: "Work", tags: ["work"],
        properties: [{ key: "k", values: [{ kind: "missing" as const }, { kind: "number" as const, value: 1 }] }] },
    ];
    const query = fromRules(rules);
    expect(query.children).toMatchObject(rules.map(({ id, name }) => ({ operator: "and", id, name, rule: true })));
    expect(JSON.stringify(query)).toBe(JSON.stringify(normalizeQuery(query)));
    expect(fromRules(rules)).toEqual(query);
    const predicate = compileQuery(query);
    const work = ["#Work/project"];
    expect(predicate(file("n.md"), null)).toBe(true);
    expect(predicate(file(), cache({ k: 1 }))).toBe(false);
    expect(predicate(file(), cache({ k: 1 }, work))).toBe(true);
    expect(predicate(file(), cache({ k: "1" }, work))).toBe(false);
    expect(predicate(file(), cache({ k: [] }, work))).toBe(true);
    expect(predicate(file("A/B/n.pdf"), cache({ k: "1" }, work))).toBe(true);
    expect(predicate(file("A1/n.md"), cache({}, work))).toBe(false);
  });

  it("clones authored values and normalizes keys without changing text", () => {
    const source = { tags: ["#Foo"], properties: [{ key: " K ", values: [{ kind: "text" as const, value: " X " }] }] };
    const tree = fromSimple(source);
    const normalized = normalizeQuery(tree)!;
    expect(normalized.children).toMatchObject([{ tag: "foo" }, { key: "k", values: [{ value: " X " }] }]);
    expect(normalized.children[1]).not.toBe(tree.children[1]);
    source.properties[0].values[0].value = "edited";
    expect(tree.children[1]).toMatchObject({ values: [{ value: " X " }] });
  });

  it("rejects the entire tree when a child is invalid or duplicated", () => {
    for (const invalid of [
      tag, { ...folder, path: "../A" }, { ...folder, includeSubfolders: 1 },
      { ...property, operator: "on", value: "2023-02-29" },
      { ...property, operator: "lastDays", value: 0 },
      { ...property, operator: "gt", value: Infinity },
      { ...property, operator: "contains", value: "" },
      { ...property, operator: "any", values: [{ kind: "missing" }, { kind: "boolean", value: 1 }] },
      { ...property, operator: "exists", key: "position" },
      { ...property, operator: "unsupported" },
    ]) expect(normalizeQuery({ ...emptyQuery(), children: [tag, invalid] })).toBeUndefined();
  });
});

describe("query planning", () => {
  it("ignores empty groups and implements NOT as none", () => {
    const empty = group("not", group("or"), emptyQuery());
    expect(queryEffective(empty)).toBe(false);
    expect(compileQuery(empty)(file(), null)).toBe(true);
    const query = group("not", empty, folder, tag);
    expect(queryEffective(query)).toBe(true);
    expect(compileQuery(query)(file(), null)).toBe(false);
    expect(compileQuery(query)(file("B/n.md"), cache({}, ["#work/a"]))).toBe(false);
    expect(compileQuery(query)(file("B/n.md"), cache({}, ["#worker"]))).toBe(true);
  });

  it("bounds only when a positive folder is guaranteed", () => {
    const b = { ...folder, path: "B", includeSubfolders: true };
    expect(queryFolders(group("or", group("and", tag, folder), emptyQuery(), b))).toEqual([
      { path: "A", includeSubfolders: false }, { path: "B", includeSubfolders: true },
    ]);
    expect(queryFolders(group("or", folder, tag))).toBeNull();
    expect(queryFolders(group("or", folder, group("not", b)))).toBeNull();
    expect(queryFolders(group("and", { ...folder, operator: "outside" }))).toBeNull();
  });

  it("shares one extraction per kind and short circuits folder misses", () => {
    const tags = vi.fn(() => cache({}, ["#work/project"]).tags);
    const frontmatter = vi.fn(() => ({ K: false }));
    const metadata = { get tags() { return tags(); }, get frontmatter() { return frontmatter(); } } as CachedMetadata;
    const query = group("and", folder, tag, { ...tag, operator: "notEmpty" },
      { ...property, operator: "exists" }, { ...property, operator: "notEmpty" });
    expect(compileQuery(query)(file("A/B/n.md"), metadata)).toBe(false);
    expect(compileQuery(query)(file(), metadata)).toBe(true);
    expect(tags).toHaveBeenCalledTimes(1);
    expect(frontmatter).toHaveBeenCalledTimes(1);
  });
});

describe("property semantics", () => {
  it("distinguishes absent keys, empty values, false and zero", () => {
    const query = (operator: "exists" | "absent" | "empty" | "notEmpty") =>
      compileQuery(group("and", { ...property, operator }));
    expect(query("absent")(file(), null)).toBe(true);
    expect(query("empty")(file(), null)).toBe(false);
    for (const k of [null, [], " "]) {
      expect(query("exists")(file(), cache({ k }))).toBe(true);
      expect(query("empty")(file(), cache({ k }))).toBe(true);
    }
    for (const k of [false, 0]) expect(query("notEmpty")(file(), cache({ k }))).toBe(true);
  });

  it("includes absent fields in new empty filters, preserving the old present-only operator", () => {
    const empty = compileQuery(group("and", { ...property, operator: "isEmpty" }));
    expect(empty(file(), null)).toBe(true);
    expect(empty(file(), cache({ k: [] }))).toBe(true);
    expect(empty(file(), cache({ k: false }))).toBe(false);
    expect(empty(file(), cache({ k: 0 }))).toBe(false);
    expect(compileQuery(group("and", { ...property, operator: "empty" }))(file(), null)).toBe(false);
  });

  it("compares local timestamps, including seconds, and uses calendar days for relative filters", () => {
    const value = "2024-03-01T09:30";
    const at = { ...property, operator: "on", value } as const;
    const saved = group("and", at);
    expect(normalizeQuery(saved)).toEqual(saved);
    expect(matches(at, value + ":00")).toBe(true);
    expect(matches(at, value + ":01")).toBe(false);
    expect(matches({ ...at, operator: "notOn" }, value + ":01")).toBe(true);
    expect(matches({ ...at, operator: "after" }, value + ":01")).toBe(true);
    expect(matches({ ...at, operator: "before" }, "2024-03-01T09:29:59")).toBe(true);
    expect(matches({ ...at, operator: "onOrAfter" }, value + ":00.000")).toBe(true);
    expect(matches({ ...at, operator: "onOrBefore" }, value + ":01")).toBe(false);
    expect(matches({ ...property, operator: "today" }, "2024-03-01T23:59:59")).toBe(true);
    expect(matches({ ...property, operator: "lastDays", value: 2 }, "2024-02-29T00:00:00")).toBe(true);
    for (const invalid of ["2024-02-30T10:00", "2024-03-01T24:00", "2024-03-01T20:60", "2024-03-01T09:30:70"]) {
      expect(normalizeQuery(group("and", { ...at, value: invalid }))).toBeUndefined();
      expect(matches({ ...at, operator: "notOn" }, invalid)).toBe(false);
    }
  });

  it("checks exact typed membership across lists and rejects missing for negative operators", () => {
    const values = [{ kind: "number" as const, value: 1 }, { kind: "boolean" as const, value: false }];
    expect(matches({ ...property, operator: "all", values }, [1, false, 2])).toBe(true);
    expect(matches({ ...property, operator: "all", values }, ["1", false])).toBe(false);
    for (const operator of ["none", "neq"] as const) {
      expect(matches({ ...property, operator, values }, ["1", "false"])).toBe(true);
      expect(matches({ ...property, operator, values }, [1, "x"])).toBe(false);
      expect(matches({ ...property, operator, values }, null)).toBe(false);
    }
    expect(matches({ ...property, operator: "excludes", value: "a" }, ["a", "b"])).toBe(false);
    expect(matches({ ...property, operator: "excludes", value: "a" }, null)).toBe(false);
    expect(matches({ ...property, operator: "contains", value: "A" }, "abc")).toBe(false);
    expect(matches({ ...property, operator: "gt", value: 2 }, "3")).toBe(false);
    expect(matches({ ...property, operator: "gte", value: 2 }, [0, 2])).toBe(true);
  });

  it("counts local calendar days inclusively across leap day and month boundaries", () => {
    const last = { ...property, operator: "lastDays", value: 2 } as const;
    const next = { ...property, operator: "nextDays", value: 2 } as const;
    expect(queryRelative(group("or", group("not", last)))).toBe(true);
    expect(queryRelative(group("and", { ...property, operator: "before", value: "2024-02-29" }))).toBe(false);
    expect(matches(last, "2024-02-28")).toBe(false);
    expect(matches(last, "2024-02-29")).toBe(true);
    expect(matches(last, "2024-03-01")).toBe(true);
    expect(matches(next, "2024-03-01")).toBe(true);
    expect(matches(next, "2024-03-02")).toBe(true);
    expect(matches(next, "2024-03-03")).toBe(false);
    expect(matches({ ...property, operator: "before", value: "2024-03-01" }, "2024-02-30")).toBe(false);
  });
});

describe("leaf comparisons", () => {
  it("matches normalized tags and handles empty tag sets", () => {
    const test = (operator: "has" | "lacks" | "empty" | "notEmpty") =>
      compileQuery(group("and", { ...tag, operator }));
    const project = cache({}, ["#work/project"]);
    expect(test("has")(file(), project)).toBe(true);
    expect(test("lacks")(file(), project)).toBe(false);
    expect(test("lacks")(file(), null)).toBe(true);
    expect(test("empty")(file(), null)).toBe(true);
    expect(test("notEmpty")(file(), project)).toBe(true);
  });

  it("handles exclusions at folder and vault-root boundaries", () => {
    const outside = compileQuery(group("and", { ...folder, operator: "outside" }));
    expect(outside(file(), null)).toBe(false);
    expect(outside(file("A/nested/n.md"), null)).toBe(true);
    const root = compileQuery(group("and", { ...folder, operator: "outside", path: "" }));
    expect(root(file(), null)).toBe(true);
    expect(root(file("n.md"), null)).toBe(false);
  });

  it("preserves text case and order, and compares only numbers numerically", () => {
    expect(matches({ ...property, operator: "eq", values: [{ kind: "text", value: "Ab" }] }, "ab")).toBe(false);
    expect(matches({ ...property, operator: "starts", value: "Ab" }, ["x", "Abc"])).toBe(true);
    expect(matches({ ...property, operator: "ends", value: "Ab" }, "Abc")).toBe(false);
    expect(matches({ ...property, operator: "lt", value: 0 }, -1)).toBe(true);
    expect(matches({ ...property, operator: "lte", value: 0 }, 0)).toBe(true);
    expect(matches({ ...property, operator: "lte", value: 0 }, false)).toBe(false);
  });

  it("compares each absolute and relative day boundary", () => {
    const days = ["2024-02-29", "2024-03-01", "2024-03-02"];
    const absolute = (operator: "on" | "before" | "after" | "onOrBefore" | "onOrAfter") =>
      days.map(day => matches({ ...property, operator, value: "2024-03-01" }, day));
    expect(absolute("on")).toEqual([false, true, false]);
    expect(absolute("before")).toEqual([true, false, false]);
    expect(absolute("after")).toEqual([false, false, true]);
    expect(absolute("onOrBefore")).toEqual([true, true, false]);
    expect(absolute("onOrAfter")).toEqual([false, true, true]);
    const relative = (operator: "yesterday" | "today" | "tomorrow") =>
      days.map(day => matches({ ...property, operator }, day));
    expect(relative("yesterday")).toEqual([true, false, false]);
    expect(relative("today")).toEqual([false, true, false]);
    expect(relative("tomorrow")).toEqual([false, false, true]);
  });
});
