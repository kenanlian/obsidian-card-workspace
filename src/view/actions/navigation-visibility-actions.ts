import type { PartialPluginSettings } from "../../settings";
import { hiddenPathAncestor, normalizeHiddenFolderPaths, normalizeHiddenTagPaths, normalizeHiddenNavSections } from "../../navigation-visibility";
import type { ViewContext } from "../view-context";

export async function hideNavigationEntry(
  context: ViewContext, key: "hiddenFolderPaths" | "hiddenTagPaths" | "hiddenNavSections", value: string,
): Promise<void> {
  const values = [...context.getSettings()[key], value];
  const patch = key === "hiddenFolderPaths" ? { hiddenFolderPaths: normalizeHiddenFolderPaths(values) }
    : key === "hiddenTagPaths" ? { hiddenTagPaths: normalizeHiddenTagPaths(values) }
    : { hiddenNavSections: normalizeHiddenNavSections(values) };
  await saveNavigationRules(context, patch);
}

export async function setTagSourceIgnored(context: ViewContext, path: string, ignored: boolean): Promise<void> {
  const current = context.getSettings().ignoredTagSourceFolders;
  if (!path || hiddenPathAncestor(path, current)) return;
  const paths = ignored ? [...current, path] : current.filter(entry => entry !== path);
  await saveNavigationRules(context, { ignoredTagSourceFolders: normalizeHiddenFolderPaths(paths) });
}

async function saveNavigationRules(context: ViewContext, patch: PartialPluginSettings): Promise<void> {
  try { await context.saveSettings(patch); }
  catch (error) {
    console.warn("Card Workspace: navigation visibility save failed", error);
    context.notify(context.getUiStrings().navigationVisibility.saveFailedNotice);
  }
}
