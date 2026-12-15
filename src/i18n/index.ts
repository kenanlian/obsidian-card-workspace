import { iconStrings } from "./icons";
import { mobileStrings } from "./mobile";
import { cardBackgroundStrings } from "./cardBackground";
export { cardBackgroundStrings } from "./cardBackground";
import * as Obsidian from "obsidian";
import { navigationVisibilityStrings } from "./navigationVisibility";

import { appStrings, type AppStrings } from "./app";
import { boxStrings } from "./box";
import { cardItemStrings, type CardItemStrings } from "./cardItem";
import { desktopShellStrings } from "./desktopShell";
import { fileKindStrings } from "./fileKind";
import { folderPickerStrings } from "./folderPicker";
import { linksStrings } from "./links";
import { noteInputStrings } from "./noteInput";
import { noteOpsStrings } from "./noteOps";
import { panelStrings } from "./panel";
import { propertyStrings } from "./property";
import { settingTabStrings, type SettingTabStrings } from "./settingTab";
import { sortGroupStrings } from "./sortGroup";
import { taskStrings } from "./tasks";
import { toolbarStrings, type ToolbarStrings } from "./toolbar";
import type { LocalizedOption, UiLanguage, UiStrings } from "./types";
import { viewStrings } from "./view";

export type { UiLanguage, LocalizedOption, UiStrings } from "./types";
export type { BulkMetadataStrings } from "./bulkMetadata";
export type { AppStrings } from "./app";
export type { BoxStrings } from "./box";
export type { CardItemStrings } from "./cardItem";
export type { DesktopShellStrings } from "./desktopShell";
export type { FileKindStrings } from "./fileKind";
export type { FolderPickerStrings } from "./folderPicker";
export type { LinksStrings } from "./links";
export type { NoteInputStrings } from "./noteInput";
export type { NoteOpsStrings } from "./noteOps";
export type { PanelStrings } from "./panel";
export type { PropertyStrings } from "./property";
export type { SettingTabStrings } from "./settingTab";
export type { SortGroupStrings } from "./sortGroup";
export type { TaskDatePickerStrings, TaskStrings } from "./tasks";
export type { ToolbarStrings } from "./toolbar";
export type { ViewStrings } from "./view";

function safeGetLanguage(): string {
  const maybeGetLanguage = (Obsidian as { getLanguage?: () => string }).getLanguage;
  return typeof maybeGetLanguage === "function" ? maybeGetLanguage() : "en";
}

export function resolveUiLanguage(language: string = safeGetLanguage()): UiLanguage {
  const code = language.toLowerCase();
  if (code.startsWith("zh")) return "zh";
  return code === "ru" || code.startsWith("ru-") ? "ru" : "en";
}

export function isChineseLanguage(language: string = safeGetLanguage()): boolean {
  return resolveUiLanguage(language) === "zh";
}

const EN: UiStrings = {
  icons: iconStrings.en,
  mobile: mobileStrings.en,
  cardBackground: cardBackgroundStrings("en"),
  navigationVisibility: navigationVisibilityStrings.en,
  settingTab: settingTabStrings.en,
  toolbar: toolbarStrings.en,
  sortGroup: sortGroupStrings.en,
  cardItem: cardItemStrings.en,
  folderPicker: folderPickerStrings.en,
  panel: panelStrings.en,
  property: propertyStrings.en,
  fileKind: fileKindStrings.en,
  noteInput: noteInputStrings.en,
  noteOps: noteOpsStrings.en,
  desktopShell: desktopShellStrings.en,
  box: boxStrings.en,
  links: linksStrings.en,
  tasks: taskStrings.en,
  view: viewStrings.en,
  app: appStrings.en,
};

const ZH: UiStrings = {
  icons: iconStrings.zh,
  mobile: mobileStrings.zh,
  cardBackground: cardBackgroundStrings("zh"),
  navigationVisibility: navigationVisibilityStrings.zh,
  settingTab: settingTabStrings.zh,
  toolbar: toolbarStrings.zh,
  sortGroup: sortGroupStrings.zh,
  cardItem: cardItemStrings.zh,
  folderPicker: folderPickerStrings.zh,
  panel: panelStrings.zh,
  property: propertyStrings.zh,
  fileKind: fileKindStrings.zh,
  noteInput: noteInputStrings.zh,
  noteOps: noteOpsStrings.zh,
  desktopShell: desktopShellStrings.zh,
  box: boxStrings.zh,
  links: linksStrings.zh,
  tasks: taskStrings.zh,
  view: viewStrings.zh,
  app: appStrings.zh,
};

const RU: UiStrings = {
  icons: iconStrings.ru,
  mobile: mobileStrings.ru,
  cardBackground: cardBackgroundStrings("ru"),
  navigationVisibility: navigationVisibilityStrings.ru,
  settingTab: settingTabStrings.ru,
  toolbar: toolbarStrings.ru,
  sortGroup: sortGroupStrings.ru,
  cardItem: cardItemStrings.ru,
  folderPicker: folderPickerStrings.ru,
  panel: panelStrings.ru,
  property: propertyStrings.ru,
  fileKind: fileKindStrings.ru,
  noteInput: noteInputStrings.ru,
  noteOps: noteOpsStrings.ru,
  desktopShell: desktopShellStrings.ru,
  box: boxStrings.ru,
  links: linksStrings.ru,
  tasks: taskStrings.ru,
  view: viewStrings.ru,
  app: appStrings.ru,
};

export function getUiStrings(language: string = safeGetLanguage()): UiStrings {
  return { en: EN, zh: ZH, ru: RU }[resolveUiLanguage(language)];
}

export function getSettingTabStrings(language: string = safeGetLanguage()): SettingTabStrings {
  return getUiStrings(language).settingTab;
}

export function getToolbarStrings(language: string = safeGetLanguage()): ToolbarStrings {
  return getUiStrings(language).toolbar;
}

export function getCardItemStrings(language: string = safeGetLanguage()): CardItemStrings {
  return getUiStrings(language).cardItem;
}

export function getAppStrings(language: string = safeGetLanguage()): AppStrings {
  return getUiStrings(language).app;
}

function pick(language: string, en: string, zh: string, ru: string): string {
  return { en, zh, ru }[resolveUiLanguage(language)];
}

export function getDefaultCardOpenBehaviorOptions(
  language: string = safeGetLanguage(),
): LocalizedOption[] {
  return [
    { value: "smart", label: pick(language, "Current pane / current tab", "当前窗格 / 当前标签页", "Текущая панель / вкладка") },
    { value: "new-tab", label: pick(language, "Open in new tab", "在新标签页中打开", "В новой вкладке") },
    { value: "split-right", label: pick(language, "Open to the right", "在右侧分栏打开", "Справа") },
    { value: "new-window", label: pick(language, "Open in new window", "在新窗口中打开", "В новом окне") },
  ];
}

export function getDragInsertActionOptions(
  language: string = safeGetLanguage(),
): LocalizedOption[] {
  return [
    { value: "ask", label: pick(language, "Ask every time", "每次弹框确认", "Спрашивать каждый раз") },
    { value: "wiki", label: pick(language, "Insert wiki link", "插入 wiki link", "Вставить вики-ссылку") },
    { value: "embed", label: pick(language, "Insert embed link", "插入嵌入 link", "Вставить встроенную ссылку") },
    { value: "content", label: pick(language, "Insert card content", "插入卡片内容", "Вставить содержимое карточки") },
    { value: "title-content", label: pick(language, "Insert card title & content", "插入卡片标题&内容", "Вставить название и содержимое") },
  ];
}

export function getNewNoteTemplateOptions(
  language: string = safeGetLanguage(),
): LocalizedOption[] {
  return [
    { value: "tags-frontmatter", label: pick(language, "Start with a tags property", "带 tags 属性", "Со свойством tags") },
    { value: "blank", label: pick(language, "Start blank", "完全空白", "Пустая") },
  ];
}

export function getCardCornerRadiusOptions(
  language: string = safeGetLanguage(),
): LocalizedOption[] {
  return [
    { value: "compact", label: pick(language, "Compact", "紧凑", "Слабое") },
    { value: "medium", label: pick(language, "Softer", "柔和", "Мягкое") },
    { value: "rounded", label: pick(language, "Rounded", "圆角", "Круглое") },
  ];
}

export function getUiFontSizeOptions(
  language: string = safeGetLanguage(),
): LocalizedOption[] {
  return [
    { value: "small", label: pick(language, "Small", "小", "Мелкий") },
    { value: "default", label: pick(language, "Default", "默认", "Обычный") },
    { value: "large", label: pick(language, "Large", "大", "Крупный") },
    { value: "x-large", label: pick(language, "Extra large", "特大", "Очень крупный") },
  ];
}

export function getUiDensityOptions(
  language: string = safeGetLanguage(),
): LocalizedOption[] {
  return [
    { value: "compact", label: pick(language, "Compact", "紧凑", "Компактно") },
    { value: "default", label: pick(language, "Default", "默认", "Обычная") },
    { value: "comfortable", label: pick(language, "Comfortable", "宽松", "Просторно") },
  ];
}

export function getCardStyleOptions(
  language: string = safeGetLanguage(),
): LocalizedOption[] {
  return [
    { value: "default", label: pick(language, "Default cards", "默认卡片", "Обычные карточки") },
    { value: "outline", label: pick(language, "Minimal outline", "极简边框", "Тонкий контур") },
    { value: "list", label: pick(language, "List", "列表", "Список") },
    { value: "flat", label: pick(language, "Flat", "扁平", "Плоские") },
    { value: "accent-bar", label: pick(language, "Accent bar", "左侧强调条", "Полоса слева") },
  ];
}
