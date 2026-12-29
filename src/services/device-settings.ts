import type { PersistedSettingsV3, PreferencesSettings } from "./SettingsStore";

export const DEVICE_PREFERENCE_KEYS = [
  "sort", "linksSort", "group", "taskSort", "taskGroup", "includeSubfolders", "defaultView", "backlinkSnippetCount",
  "cardCornerRadius", "uiFontSize", "uiDensity", "cardStyle", "previewLines", "skipLeadingTags", "searchPreviewSnippetCount", "taskCardShowFile",
  "cardImageMode", "cardImageFit", "showNavItemCounts", "navSectionOrder", "hiddenNavSections", "visiblePropertyKeys",
  "hoverPreviewWidth", "hoverPreviewHeight", "quickInputWidth", "quickInputHeight", "quickInputColor", "quickInputGlobalShortcut",
] as const satisfies readonly (keyof PreferencesSettings)[];
export interface DeviceSettingsRecord {
  version: 1;
  preferences: Partial<PreferencesSettings>;
  workspace: PersistedSettingsV3["workspace"];
}
export function pickDeviceSettings(document: PersistedSettingsV3): DeviceSettingsRecord {
  return { version: 1, preferences: Object.fromEntries(DEVICE_PREFERENCE_KEYS.map(key => [key, document.preferences[key]])), workspace: document.workspace };
}
export function overlayDeviceSettings(document: PersistedSettingsV3, record: unknown): PersistedSettingsV3 {
  if (!record || typeof record !== "object" || !("version" in record) || record.version !== 1) return document;
  const local = record as DeviceSettingsRecord;
  const preferences = { ...document.preferences };
  for (const key of DEVICE_PREFERENCE_KEYS) {
    if (local.preferences?.[key] !== undefined) Object.assign(preferences, { [key]: local.preferences[key] });
  }
  const workspace = { ...document.workspace, ...local.workspace };
  // A complete local workspace with no tree represents a cleared query.
  if (local.workspace && typeof local.workspace === "object" && !local.workspace.filterTree) delete workspace.filterTree;
  return { ...document, preferences, workspace };
}
/** Preserve original device defaults in the shared document on every write. */
export function sharedSettings(document: PersistedSettingsV3, original: PersistedSettingsV3): PersistedSettingsV3 {
  const preferences = { ...document.preferences };
  for (const key of DEVICE_PREFERENCE_KEYS) Object.assign(preferences, { [key]: original.preferences[key] });
  return { ...document, preferences, workspace: original.workspace };
}
