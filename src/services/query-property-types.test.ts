import type { App } from "obsidian";
import { describe, expect, it } from "vitest";
import { queryProperties, resolveQueryPropertyType } from "./query-property-types";

describe("query property types", () => {
  const sample = { key: "due", values: [{ kind: "text" as const, value: "2024-02-29" }] };

  it("prefers assigned types over the shape of cached values", () => {
    const host = (metadataTypeManager: unknown) => ({ metadataTypeManager }) as unknown as App;
    expect(resolveQueryPropertyType(host({ getAssignedType: () => "text" }), sample)).toBe("text");
    expect(resolveQueryPropertyType(host({ types: { due: "datetime" } }), sample)).toBe("datetime");
    expect(resolveQueryPropertyType(host({ getAssignedWidget: () => ({ type: "multitext" }) }), sample)).toBe("list");
    expect(resolveQueryPropertyType(host({ getPropertyInfo: () => ({ widget: "checkbox" }) }), sample)).toBe("checkbox");
    expect(resolveQueryPropertyType(host({ properties: { due: { widget: "number" } } }), sample)).toBe("number");
    expect(resolveQueryPropertyType(host({ getAssignedType: () => "multitext" }), { ...sample, key: "tags" })).toBe("tags");
  });

  it("merges the host inventory with partially scanned values without exposing the cache sentinel", () => {
    const app = { metadataTypeManager: { types: { due: "text", amount: "number" },
      properties: { position: {}, done: { widget: "checkbox" } } } } as unknown as App;
    expect(queryProperties(app, [sample])).toEqual([
      { key: "amount", type: "number", values: [] },
      { key: "done", type: "checkbox", values: [] },
      { ...sample, type: "text" },
    ]);
  });

  it("falls back to observed shapes when the registry is absent or unavailable", () => {
    const app = {} as App;
    const broken = { metadataTypeManager: { getAssignedType() { throw new Error(); } } } as unknown as App;
    expect(resolveQueryPropertyType(broken, sample)).toBe("date");
    expect(resolveQueryPropertyType(app, { ...sample, isList: true })).toBe("list");
    expect(resolveQueryPropertyType(app, { key: "items", values: [], isList: true })).toBe("list");
    expect(resolveQueryPropertyType(app, { key: "aliases", values: [] })).toBe("list");
    expect(resolveQueryPropertyType(app, { key: "price", values: [{ kind: "number", value: 0 }] })).toBe("number");
    expect(resolveQueryPropertyType(app, { key: "done", values: [{ kind: "boolean", value: false }] })).toBe("checkbox");
    const text = (value: string) => resolveQueryPropertyType(app, { key: "k", values: [{ kind: "text", value }] });
    expect(text("2024-02-29T23:59:59")).toBe("datetime");
    expect(text("2023-02-29")).toBe("text");
    expect(text("3")).toBe("text");
  });
});
