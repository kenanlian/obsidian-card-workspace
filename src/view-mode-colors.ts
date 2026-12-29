import type { DefaultViewMode } from "./settings";
import { isTaskDateColor, type TaskDateColor } from "./task-view-settings";

export const VIEW_MODES = ["cards", "tasks", "query"] as const;
export type ViewModeColors = Record<DefaultViewMode, TaskDateColor>;
export const DEFAULT_VIEW_MODE_COLORS: ViewModeColors = { cards: "orange", tasks: "green", query: "purple" };

export function normalizeViewModeColors(value: unknown): ViewModeColors {
  const result = { ...DEFAULT_VIEW_MODE_COLORS };
  if (value && typeof value === "object") {
    for (const mode of VIEW_MODES) {
      const color = (value as Record<string, unknown>)[mode];
      if (isTaskDateColor(color)) result[mode] = color;
    }
  }
  return result;
}

export function viewModeColorStyle(value?: ViewModeColors): string {
  const colors = normalizeViewModeColors(value);
  return VIEW_MODES.map(mode => `--fce-mode-${mode}: var(--color-${colors[mode]});`).join(" ");
}
