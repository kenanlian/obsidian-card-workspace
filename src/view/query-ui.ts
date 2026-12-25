import { Menu, setIcon } from "obsidian";
import { normalizePropertyKey, type PropertyScalarRef } from "../property-filter-settings";
import type { QueryCondition } from "../query-types";
import { normalizeTagPath } from "./tag-tree";

export function queryIcon(el: HTMLElement, icon: string) {
  setIcon(el, icon);
  return { update(next: string) { setIcon(el, next); } };
}

export const operators = {
  folder: ["in", "outside"],
  tag: ["has", "lacks", "empty", "notEmpty"],
  property: ["eq", "neq", "exists", "absent", "empty", "notEmpty", "any", "all", "none"],
} as const;

export const comparisons = {
  text: ["contains", "excludes", "starts", "ends"],
  number: ["gt", "gte", "lt", "lte"],
  date: ["on", "before", "after", "onOrBefore", "onOrAfter",
    "today", "yesterday", "tomorrow", "lastDays", "nextDays"],
} as const;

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
    case "empty": case "notEmpty": case "exists": case "absent": case "today": case "tomorrow": case "yesterday":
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
    case "on": case "before": case "after": case "onOrBefore": case "onOrAfter":
      return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString().startsWith(value) ? { id, kind, operator, key, value } : null;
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
