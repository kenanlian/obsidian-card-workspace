import type { AppStrings } from "./app";
import type { BoxStrings } from "./box";
import type { CardItemStrings } from "./cardItem";
import type { DesktopShellStrings } from "./desktopShell";
import type { FileKindStrings } from "./fileKind";
import type { FolderPickerStrings } from "./folderPicker";
import type { LinksStrings } from "./links";
import type { NoteOpsStrings } from "./noteOps";
import type { PanelStrings } from "./panel";
import type { PropertyStrings } from "./property";
import type { SettingTabStrings } from "./settingTab";
import type { SortGroupStrings } from "./sortGroup";
import type { ToolbarStrings } from "./toolbar";
import type { ViewStrings } from "./view";

export type UiLanguage = "en" | "zh" | "ru";

export interface LocalizedOption<TValue extends string = string> {
  value: TValue;
  label: string;
}

export interface UiStrings {
  icons: import("./icons").IconStrings;
  mobile: import("./mobile").MobileStrings;
  cardBackground: ReturnType<typeof import("./cardBackground").cardBackgroundStrings>;
  navigationVisibility: import("./navigationVisibility").NavigationVisibilityStrings;
  settingTab: SettingTabStrings;
  toolbar: ToolbarStrings;
  sortGroup: SortGroupStrings;
  cardItem: CardItemStrings;
  folderPicker: FolderPickerStrings;
  panel: PanelStrings;
  property: PropertyStrings;
  fileKind: FileKindStrings;
  noteInput: import("./noteInput").NoteInputStrings;
  noteOps: NoteOpsStrings;
  desktopShell: DesktopShellStrings;
  box: BoxStrings;
  links: LinksStrings;
  tasks: import("./tasks").TaskStrings;
  view: ViewStrings;
  app: AppStrings;
}
