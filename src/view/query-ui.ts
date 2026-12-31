import { Menu, setIcon } from "obsidian";
import { createContext } from "svelte";
import { normalizePropertyKey, type PropertyScalarRef } from "../property-filter-settings";
import { queryTimestamp } from "../query-date";
import type { QueryCondition, QueryPanelState, QueryPropertyType } from "../query-types";
import { normalizeTagPath } from "./tag-tree";

// Only presentation state is shared across nested groups. Each mounted row
// has a unique token, even when box and temporary trees reuse a query ID.
export const [getQueryEditing, setQueryEditing] = createContext<{
  readonly active: string | null;
  readonly all: boolean;
  select: (row: string | null) => void;
}>();

export function queryIcon(el: HTMLElement, icon: string) {
  el.classList.add("fce-q-icon-wrap");
  setIcon(el, icon);
  return { update(next: string) { setIcon(el, next); } };
}

const presence = ["isEmpty", "notEmpty", "exists", "absent"] as const;
const dates = ["on", "notOn", "before", "after", "onOrBefore", "onOrAfter",
  "today", "yesterday", "tomorrow", "lastDays", "nextDays", ...presence] as const;
const members = ["eq", "neq", "any", "all", "none", ...presence] as const;

export const operators = {
  folder: ["in", "outside"],
  tag: ["has", "lacks", "empty", "notEmpty"],
  text: ["eq", "neq", "contains", "excludes", "starts", "ends", ...presence],
  number: ["eq", "neq", "gt", "gte", "lt", "lte", ...presence],
  checkbox: ["eq", "neq", ...presence],
  date: dates,
  datetime: dates,
  list: members,
  tags: members,
} as const satisfies Record<QueryPropertyType | "folder" | "tag", readonly QueryCondition["operator"][]>;

export const propertyIcons = {
  text: "text", number: "hash", list: "list", checkbox: "check-square",
  date: "calendar", datetime: "calendar-clock", tags: "tags",
};

type Property = QueryPanelState["properties"][number];

export function fieldType(property: Property | undefined, key: string): QueryPropertyType {
  if (key === "tags") return "tags";
  return property?.type ?? (key === "aliases" || key === "cssclasses" ? "list" : "text");
}

export function initialScalar(type: QueryPropertyType, property?: Property): ScalarDraft {
  if (type === "list" && property?.values.length) {
    const first = property.values[0].kind;
    if (first !== "missing" && !property.values.some(v => v.kind === "text")) {
      return { kind: first, value: first === "boolean" ? "true" : "" };
    }
  }
  if (type === "checkbox") return { kind: "boolean", value: "true" };
  return { kind: type === "number" ? "number" : "text", value: "" };
}

type ScalarDraft = { kind: PropertyScalarRef["kind"]; value: string };
export interface ConditionDraft {
  kind: QueryCondition["kind"];
  operator: QueryCondition["operator"];
  key: string;
  value: string;
  includeSubfolders: boolean;
  values: ScalarDraft[];
}

export function draftFor(condition: QueryCondition): ConditionDraft {
  return {
    kind: condition.kind, operator: condition.operator,
    key: condition.kind === "property" ? condition.key : "",
    value: condition.kind === "folder" ? condition.path || "/" :
      condition.kind === "tag" ? condition.tag : "value" in condition ? String(condition.value) : "",
    includeSubfolders: condition.kind !== "folder" || condition.includeSubfolders,
    values: "values" in condition ? condition.values.map(v => ({
      kind: v.kind, value: "value" in v ? String(v.value) : "",
    })) : [{ kind: "text", value: "" }],
  };
}

export function operandKind(operator: QueryCondition["operator"]) {
  switch (operator) {
    case "eq": case "neq": return "single";
    case "any": case "all": case "none": return "multiple";
    case "contains": case "excludes": case "starts": case "ends": return "text";
    case "gt": case "gte": case "lt": case "lte": return "number";
    case "lastDays": case "nextDays": return "days";
    case "on": case "notOn": case "before": case "after": case "onOrBefore": case "onOrAfter": return "calendar";
    default: return "none";
  }
}

/** Carry over a compatible operand, without reusing a hidden value from an earlier edit. */
export function changeOperator(draft: ConditionDraft, operator: QueryCondition["operator"],
  type: QueryPropertyType, property?: Property): Partial<ConditionDraft> {
  const from = operandKind(draft.operator);
  const to = operandKind(operator);
  if (draft.kind !== "property" || from === to) return { operator };
  if (to === "single" || to === "multiple") {
    if (from === "single" || from === "multiple") return { operator, values: draft.values.slice(0, 1) };
    const item = initialScalar(type, property);
    if (from === item.kind) item.value = draft.value;
    return { operator, values: [item] };
  }
  const item = draft.values[0];
  return { operator, value: from === "single" && to === item.kind ? item.value : "" };
}

function scalar({kind, value}: ScalarDraft): PropertyScalarRef | null {
  switch (kind) {
    case "missing": return { kind };
    case "boolean": return { kind, value: value === "true" };
    case "number": return value.trim() && Number.isFinite(Number(value)) ? { kind, value: Number(value) } : null;
    case "text": return value.length ? { kind, value } : null;
  }
}

export function completeCondition(id: string, draft: ConditionDraft): QueryCondition | null {
  const { operator, includeSubfolders } = draft;
  const value = draft.value.trim();
  switch (operator) {
    case "in": case "outside":
      if (value !== "/" && value.split("/").some(part => !part || part === "." || part === "..")) return null;
      return { id, kind: "folder", operator, path: value === "/" ? "" : value, includeSubfolders };
    case "has": case "lacks": {
      const tag = normalizeTagPath(value);
      return tag ? { id, kind: "tag", operator, tag } : null;
    }
    case "empty": case "notEmpty":
      if (draft.kind === "tag") return { id, kind: "tag", operator, tag: "" };
  }

  const key = normalizePropertyKey(draft.key);
  if (!key) return null;
  const kind = "property";
  switch (operator) {
    case "empty": case "notEmpty": case "exists": case "absent": case "isEmpty": case "today": case "tomorrow": case "yesterday":
      return { id, kind, operator, key };
    case "eq": case "neq": case "any": case "all": case "none": {
      const values = draft.values.map(scalar);
      return values.length && values.every(v => v !== null) ? { id, kind, operator, key, values } : null;
    }
    case "contains": case "excludes": case "starts": case "ends":
      return value ? { id, kind, operator, key, value } : null;
    case "gt": case "gte": case "lt": case "lte":
      return value && Number.isFinite(Number(value)) ? { id, kind, operator, key, value: Number(value) } : null;
    case "lastDays": case "nextDays":
      return Number.isSafeInteger(Number(value)) && Number(value) > 0 ? { id, kind, operator, key, value: Number(value) } : null;
    case "on": case "notOn": case "before": case "after": case "onOrBefore": case "onOrAfter":
      return queryTimestamp(value) !== undefined ? { id, kind, operator, key, value } : null;
  }
}

export function queryMenu(trigger: HTMLElement, entries: { title: string; icon: string; run: () => void }[]) {
  const menu = new Menu();
  for (const entry of entries) {
    menu.addItem(item => item.setTitle(entry.title).setIcon(entry.icon).onClick(entry.run));
  }
  const rect = trigger.getBoundingClientRect();
  menu.showAtPosition({ x: rect.left, y: rect.bottom });
}
