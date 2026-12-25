import type { UiLanguage } from "./types";

export interface NavigationVisibilityStrings {
  heading: string;
  description: string;
  sections: { favorites: string; folders: string; tags: string; properties: string; boxes: string; templates: string; links: string };
  manageSources: string;
  sourceDescription: string;
  ignoreMatches: string;
  ignoreTags: string;
  restoreTags: string;
  inheritedIgnore: (parent: string) => string;
  hideFolder: string;
  hideTag: string;
  hideSection: string;
  manageFolders: string;
  manageTags: string;
  manage: string;
  search: string;
  hideMatches: string;
  restoreMatches: string;
  restoreAll: string;
  missing: string;
  inherited: (parent: string) => string;
  hidden: string;
  empty: string;
  allHidden: string;
  saveFailed: string;
  saveFailedNotice: string;
}

export const navigationVisibilityStrings: Record<UiLanguage, NavigationVisibilityStrings> = {
  en: {
    manageSources: "Ignore tags from selected folders", ignoreMatches: "Ignore matching folders",
    sourceDescription: "Tags found only in these folders and their subfolders stay out of the tag list. Counts and filters still include their notes.",
    ignoreTags: "Ignore tags from this folder", restoreTags: "Stop ignoring tags from this folder",
    inheritedIgnore: parent => `Tags ignored via ${parent}`,
    heading: "Navigation", description: "Hide navigation entries only. Cards, search, filters, and existing favorites stay available.",
    sections: { favorites: "Show Favorites", folders: "Show Folders", tags: "Show Tags", properties: "Show Properties", boxes: "Show Card boxes", templates: "Show Templates", links: "Show Links" },
    hideFolder: "Hide this folder", hideTag: "Hide this tag", hideSection: "Hide this section",
    manageFolders: "Hidden folders", manageTags: "Hidden tags", manage: "Manage", search: "Search all vault entries…",
    hideMatches: "Hide matching entries", restoreMatches: "Restore matching entries", restoreAll: "Restore all",
    missing: "Not currently found in the vault", inherited: (parent) => `Hidden by ${parent}. Restore the parent first.`,
    hidden: "Hide in navigation", empty: "No matching entries", allHidden: "All navigation sections are hidden. Restore them in Card Workspace settings.",
    saveFailedNotice: "Could not save navigation visibility. Retry from Navigation settings.",
    saveFailed: "Could not save navigation settings. Your draft is kept; try Done again.",
  },
  zh: {
    manageSources: "忽略指定文件夹的标签", ignoreMatches: "忽略匹配项",
    sourceDescription: "仅在这些文件夹及其子文件夹中出现的标签不会显示在标签列表中。标签计数和筛选结果仍包含其中的笔记。",
    ignoreTags: "忽略此文件夹的标签", restoreTags: "取消忽略此文件夹的标签",
    inheritedIgnore: parent => `已忽略标签（继承自「${parent}」）`,
    heading: "导航", description: "仅隐藏导航条目；卡片、搜索、筛选和已有收藏仍可使用。",
    sections: { favorites: "显示收藏", folders: "显示文件夹", tags: "显示标签", properties: "显示属性", boxes: "显示卡片盒", templates: "显示模板", links: "显示链接" },
    hideFolder: "隐藏此文件夹", hideTag: "隐藏此标签", hideSection: "隐藏此分区",
    manageFolders: "隐藏的文件夹", manageTags: "隐藏的标签", manage: "管理", search: "搜索全库条目…",
    hideMatches: "隐藏匹配项", restoreMatches: "恢复匹配项", restoreAll: "全部恢复",
    missing: "当前在仓库中未找到", inherited: (parent) => `因 ${parent} 隐藏，请先恢复父项。`,
    hidden: "在导航中隐藏", empty: "没有匹配的条目", allHidden: "所有导航分区均已隐藏，请从 Card Workspace 插件设置中恢复。",
    saveFailedNotice: "无法保存导航可见性，请从插件的导航设置中重试。",
    saveFailed: "无法保存导航设置。草稿已保留，请再次点击“完成”重试。",
  },
  ru: {
    manageSources: "Игнорировать теги из выбранных папок", ignoreMatches: "Игнорировать найденные папки",
    sourceDescription: "Теги, встречающиеся только в этих папках и их подпапках, не отображаются в списке. Подсчёт и фильтрация по тегам по-прежнему учитывают эти заметки.",
    ignoreTags: "Игнорировать теги из этой папки", restoreTags: "Учитывать теги из этой папки",
    inheritedIgnore: parent => `Теги игнорируются по правилу папки «${parent}»`,
    heading: "Навигация", description: "Скрываются только пункты навигации. Карточки, поиск, фильтры и уже добавленное избранное остаются доступны.",
    sections: { favorites: "Показывать «Избранное»", folders: "Показывать «Папки»", tags: "Показывать «Теги»", properties: "Показывать «Свойства»", boxes: "Показывать «Колоды»", templates: "Показывать «Шаблоны»", links: "Показывать «Ссылки»" },
    hideFolder: "Скрыть эту папку", hideTag: "Скрыть этот тег", hideSection: "Скрыть этот раздел",
    manageFolders: "Скрытые папки", manageTags: "Скрытые теги", manage: "Управление", search: "Поиск по всему хранилищу…",
    hideMatches: "Скрыть найденное", restoreMatches: "Вернуть найденное", restoreAll: "Вернуть всё",
    missing: "Сейчас отсутствует в хранилище", inherited: (parent) => `Скрыто из-за «${parent}». Сначала верните родительский элемент.`,
    hidden: "Скрыть в навигации", empty: "Ничего не найдено", allHidden: "Все разделы навигации скрыты. Верните их в настройках Card Workspace.",
    saveFailedNotice: "Не удалось сохранить видимость навигации. Повторите в настройках навигации.",
    saveFailed: "Не удалось сохранить настройки навигации. Черновик сохранён, нажмите «Готово» ещё раз.",
  },
};
