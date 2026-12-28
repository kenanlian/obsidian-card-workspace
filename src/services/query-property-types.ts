import type { App } from "obsidian";
import { normalizePropertyKey, type PropertyScalarRef } from "../property-filter-settings";
import { queryTimestamp } from "../query-date";
import type { QueryPanelState, QueryPropertyType } from "../query-types";

// The public App contract does not expose the Properties registry on all hosts.
interface PropertyManager {
  getAssignedType?(key: string): unknown;
  getAssignedWidget?(key: string): unknown;
  getPropertyInfo?(key: string): { widget?: unknown; type?: unknown } | null;
  properties?: Record<string, { widget?: unknown; type?: unknown }>;
  types?: Record<string, unknown>;
  on?(event: "changed", callback: () => void): void;
  off?(event: "changed", callback: () => void): void;
}

function manager(app: App) {
  return (app as App & { metadataTypeManager?: PropertyManager }).metadataTypeManager;
}

export function watchPropertyTypes(app: App, changed: () => void): (() => void) | undefined {
  try {
    const host = manager(app);
    if (!host?.on || !host.off) return;
    host.on("changed", changed);
    return () => host.off?.("changed", changed);
  } catch { return; }
}

function widgetType(raw: unknown): QueryPropertyType | undefined {
  const name = raw && typeof raw === "object" && "type" in raw ? raw.type : raw;
  switch (name) {
    case "multitext": case "list": case "aliases": case "cssclasses": return "list";
    case "text": case "number": case "checkbox": case "date": case "datetime": return name;
  }
}

interface PropertySample {
  key: string;
  values: readonly PropertyScalarRef[];
  isList?: boolean;
}

export function resolveQueryPropertyType(app: App, property: PropertySample): QueryPropertyType {
  const { key, values } = property;
  if (key === "tags") return "tags";
  try {
    const host = manager(app);
    const assigned = widgetType(host?.types?.[key]) ?? widgetType(host?.getAssignedType?.(key));
    if (assigned) return assigned;
    const info = host?.getPropertyInfo?.(key) ?? host?.properties?.[key];
    const inferred = widgetType(info?.widget) ?? widgetType(info?.type) ?? widgetType(host?.getAssignedWidget?.(key));
    if (inferred) return inferred;
  } catch { /* The registry can be unavailable while the vault is loading. */ }

  if (property.isList || key === "aliases" || key === "cssclasses") return "list";
  if (!values.length) return "text";
  if (values.every(v => v.kind === "number")) return "number";
  if (values.every(v => v.kind === "boolean")) return "checkbox";
  if (values.every(v => v.kind === "text" && queryTimestamp(v.value) !== undefined)) {
    return values.some(v => v.kind === "text" && v.value.length > 10) ? "datetime" : "date";
  }
  return "text";
}

// The idle metadata scan may not have reached a property yet. Include keys
// already known to the host without walking any files or touching the vault.
export function queryProperties(app: App, catalog: readonly PropertySample[]): QueryPanelState["properties"] {
  const entries = new Map(catalog.map(item => [item.key, item]));
  try {
    const host = manager(app);
    for (const raw of [...Object.keys(host?.properties ?? {}), ...Object.keys(host?.types ?? {})]) {
      const key = normalizePropertyKey(raw);
      if (key && !entries.has(key)) entries.set(key, { key, values: [] });
    }
  } catch { /* A cached catalog alone is enough to edit queries. */ }
  return [...entries.values()].map(item => ({
    key: item.key, type: resolveQueryPropertyType(app, item), values: [...item.values],
  })).sort((a, b) => a.key.localeCompare(b.key));
}
