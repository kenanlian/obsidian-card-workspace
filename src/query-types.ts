import type { PropertyScalarRef } from "./property-filter-settings";

export type QueryPropertyType = "text" | "list" | "number" | "checkbox" | "date" | "datetime" | "tags";

export interface QueryGroup {
  id: string;
  kind: "group";
  operator: "and" | "or" | "not";
  children: QueryNode[];
  name?: string;
  rule?: boolean;
}
export type QueryNode = QueryGroup | QueryCondition;
export type QueryCondition = { id: string } & (
  | { kind: "folder"; operator: "in" | "outside"; path: string; includeSubfolders: boolean }
  | { kind: "tag"; operator: "has" | "lacks" | "empty" | "notEmpty"; tag: string }
  | { kind: "property"; key: string } & (
    | { operator: "exists" | "absent" | "empty" | "isEmpty" | "notEmpty" }
    | { operator: "eq" | "neq" | "any" | "all" | "none"; values: PropertyScalarRef[] }
    | { operator: "contains" | "excludes" | "starts" | "ends"; value: string }
    | { operator: "gt" | "gte" | "lt" | "lte"; value: number }
    | { operator: "on" | "notOn" | "before" | "after" | "onOrBefore" | "onOrAfter"; value: string }
    | { operator: "today" | "yesterday" | "tomorrow" }
    | { operator: "lastDays" | "nextDays"; value: number }
  )
);
export type QuerySection = "browse" | "box";
export interface QueryPanelState {
  browse: QueryGroup;
  box?: QueryGroup;
  links?: { path: string; direction: "backlinks" | "outgoing" };
  count: number;
  total: number;
  manualCount: number;
  folders: string[];
  tags: string[];
  properties: { key: string; type: QueryPropertyType; values: PropertyScalarRef[] }[];
  canUndo: boolean;
  canRedo: boolean;
  saving: "saved" | "pending" | "error";
}
export type QueryAction = { action: "edit"; section: QuerySection; tree: QueryGroup } |
  { action: "undo" | "redo" | "retry" | "merge" | "saveAsBox" };
