import type { UiLanguage } from "./types";

export interface AppStrings {
  untitledNoteBaseName: string;
  hoverSourceDisplay: string;
  openCardWorkspaceViewCommand: string;
  ribbonTooltip: string;
  showSearchStatusCommand: string;
  recoverSearchIndexCommand: string;
  rebuildSearchIndexCommand: string;
  clearResetSearchIndexCommand: string;
  openInNewWindowDesktopOnly: string;
  searchIndexRequiresRecovery: string;
  searchIndexAutoBuildSuspended: string;
  searchIndexReady: string;
  searchIndexUnavailable: string;
  searchIndexResetFailed: string;
  searchIndexClearedAndRebuilding: string;
  searchIndexUnavailableNotice: string;
  searchIndexLifecycleTitle: string;
  searchIndexStatusLabel: string;
  searchIndexQueryAvailabilityLabel: string;
  searchIndexReadinessLabel: string;
  searchIndexPersistenceLabel: string;
  searchIndexDocumentsLabel: string;
  searchIndexLastOutcomeLabel: string;
  searchIndexLastRestoreLabel: string;
  searchIndexLastBuildLabel: string;
  searchIndexRebuildReasonLabel: string;
  searchIndexLastErrorLabel: string;
  searchBuildHistory: {
    phase: Record<"reading" | "indexing" | "persisting", string>;
    outcome: Record<"running" | "interrupted" | "cancelled" | "failed" | "success", string>;
    processed: string;
    attempts: string;
    started: string;
    lastSuccess: string;
    error: string;
  };
  searchIndexAvailable: string;
  searchIndexBlocked: string;
  searchIndexUnknown: string;
  searchIndexNone: string;
  settingsSchemaUnsupportedNotice: string;
  failedToCopyFile: (reason: string) => string;
  fileNameCannotBeEmpty: string;
  failedToRenameFile: (reason: string) => string;
  failedToDeleteFile: (reason: string) => string;
  failedToMoveFile: (reason: string) => string;
}

export const appStrings: Record<UiLanguage, AppStrings> = {
  en: {
    searchBuildHistory: {
      processed: "Processed", attempts: "Unfinished builds", started: "Started",
      lastSuccess: "Last successful build", error: "Build error",
      phase: { reading: "Reading", indexing: "Indexing", persisting: "Saving" },
      outcome: { running: "Running", interrupted: "Possibly interrupted", cancelled: "Cancelled", failed: "Failed", success: "Completed" },
    },
    untitledNoteBaseName: "Untitled",
    hoverSourceDisplay: "Card Workspace",
    openCardWorkspaceViewCommand: "Open Card Workspace view",
    ribbonTooltip: "Open Card Workspace",
    showSearchStatusCommand: "Show Card Workspace local search index lifecycle status",
    recoverSearchIndexCommand: "Recover Card Workspace local search index lifecycle",
    rebuildSearchIndexCommand: "Rebuild Card Workspace local search index from notes",
    clearResetSearchIndexCommand: "Clear and reset Card Workspace local search index state",
    openInNewWindowDesktopOnly: "Open in new window is available on desktop only.",
    searchIndexRequiresRecovery: "Card Workspace search index requires recovery.",
    searchIndexAutoBuildSuspended:
      "Automatic search index rebuilds paused. Select Rebuild index in the card toolbar to retry.",
    searchIndexReady: "Card Workspace search index is ready.",
    searchIndexUnavailable: "Card Workspace local search index is unavailable.",
    searchIndexResetFailed: "Card Workspace local search index reset failed.",
    searchIndexClearedAndRebuilding: "Card Workspace local search index cleared. Rebuilding from notes...",
    searchIndexUnavailableNotice: "Card Workspace local search index lifecycle is not initialized yet.",
    searchIndexLifecycleTitle: "Card Workspace local search index lifecycle",
    searchIndexStatusLabel: "Status",
    searchIndexQueryAvailabilityLabel: "Query availability",
    searchIndexReadinessLabel: "Readiness",
    searchIndexPersistenceLabel: "Persistence",
    searchIndexDocumentsLabel: "Documents",
    searchIndexLastOutcomeLabel: "Last outcome",
    searchIndexLastRestoreLabel: "Last restore",
    searchIndexLastBuildLabel: "Last build",
    searchIndexRebuildReasonLabel: "Rebuild reason",
    searchIndexLastErrorLabel: "Last error",
    searchIndexAvailable: "available",
    searchIndexBlocked: "blocked",
    searchIndexUnknown: "unknown",
    searchIndexNone: "none",
    settingsSchemaUnsupportedNotice:
      "Card Workspace settings were saved by a newer version of the plugin. This version will not overwrite them. Please update the Card Workspace plugin to read them.",
    failedToCopyFile: (reason: string) => `Failed to copy file: ${reason}`,
    fileNameCannotBeEmpty: "File name cannot be empty",
    failedToRenameFile: (reason: string) => `Failed to rename file: ${reason}`,
    failedToDeleteFile: (reason: string) => `Failed to delete file: ${reason}`,
    failedToMoveFile: (reason: string) => `Failed to move file: ${reason}`,
  },
  zh: {
    searchBuildHistory: {
      processed: "已处理文件", attempts: "未完成次数", started: "开始时间",
      lastSuccess: "上次成功构建", error: "构建错误",
      phase: { reading: "读取", indexing: "索引", persisting: "持久化" },
      outcome: { running: "进行中", interrupted: "可能被中断", cancelled: "已取消", failed: "失败", success: "成功" },
    },
    untitledNoteBaseName: "未命名",
    hoverSourceDisplay: "Card Workspace",
    openCardWorkspaceViewCommand: "打开 Card Workspace 视图",
    ribbonTooltip: "打开 Card Workspace",
    showSearchStatusCommand: "显示 Card Workspace 本地搜索索引生命周期状态",
    recoverSearchIndexCommand: "恢复 Card Workspace 本地搜索索引生命周期",
    rebuildSearchIndexCommand: "从笔记重建 Card Workspace 本地搜索索引",
    clearResetSearchIndexCommand: "清除并重置 Card Workspace 本地搜索索引状态",
    openInNewWindowDesktopOnly: "仅桌面版支持在新窗口打开。",
    searchIndexRequiresRecovery: "Card Workspace 搜索索引需要恢复。",
    searchIndexAutoBuildSuspended:
      "搜索索引自动重建已暂停。可在卡片工具栏点击「重建索引」重试。",
    searchIndexReady: "Card Workspace 搜索索引已就绪。",
    searchIndexUnavailable: "Card Workspace 本地搜索索引不可用。",
    searchIndexResetFailed: "Card Workspace 本地搜索索引重置失败。",
    searchIndexClearedAndRebuilding: "Card Workspace 本地搜索索引已清除，正在根据笔记重建...",
    searchIndexUnavailableNotice: "Card Workspace 本地搜索索引生命周期尚未初始化。",
    searchIndexLifecycleTitle: "Card Workspace 本地搜索索引生命周期",
    searchIndexStatusLabel: "状态",
    searchIndexQueryAvailabilityLabel: "查询可用性",
    searchIndexReadinessLabel: "就绪状态",
    searchIndexPersistenceLabel: "持久化",
    searchIndexDocumentsLabel: "文档数",
    searchIndexLastOutcomeLabel: "上次结果",
    searchIndexLastRestoreLabel: "上次恢复",
    searchIndexLastBuildLabel: "上次构建",
    searchIndexRebuildReasonLabel: "重建原因",
    searchIndexLastErrorLabel: "最近错误",
    searchIndexAvailable: "可用",
    searchIndexBlocked: "已阻止",
    searchIndexUnknown: "未知",
    searchIndexNone: "无",
    settingsSchemaUnsupportedNotice:
      "Card Workspace 的设置文件由更新版本的插件创建。当前版本不会覆盖该文件，请更新 Card Workspace 插件后再使用。",
    failedToCopyFile: (reason: string) => `复制文件失败：${reason}`,
    fileNameCannotBeEmpty: "文件名不能为空",
    failedToRenameFile: (reason: string) => `重命名文件失败：${reason}`,
    failedToDeleteFile: (reason: string) => `删除文件失败：${reason}`,
    failedToMoveFile: (reason: string) => `移动文件失败：${reason}`,
  },
  ru: {
    searchBuildHistory: {
      processed: "Обработано", attempts: "Незавершённые построения", started: "Время начала",
      lastSuccess: "Последнее успешное построение", error: "Ошибка построения",
      phase: { reading: "Чтение", indexing: "Индексирование", persisting: "Сохранение" },
      outcome: { running: "В процессе", interrupted: "Возможно, прервано", cancelled: "Отменено", failed: "Ошибка", success: "Завершено" },
    },
    untitledNoteBaseName: "Без названия",
    hoverSourceDisplay: "Card Workspace",
    openCardWorkspaceViewCommand: "Открыть панель Card Workspace",
    ribbonTooltip: "Открыть Card Workspace",
    showSearchStatusCommand: "Показать состояние локального поискового индекса Card Workspace",
    recoverSearchIndexCommand: "Восстановить локальный поисковый индекс Card Workspace",
    rebuildSearchIndexCommand: "Перестроить локальный поисковый индекс Card Workspace по заметкам",
    clearResetSearchIndexCommand: "Очистить и сбросить локальный поисковый индекс Card Workspace",
    openInNewWindowDesktopOnly: "Открытие в новом окне доступно только на компьютере.",
    searchIndexRequiresRecovery: "Поисковый индекс Card Workspace требует восстановления.",
    searchIndexAutoBuildSuspended:
      "Card Workspace прекратил автоматически перестраивать поисковый индекс, потому что прошлые попытки не завершились. Карточки и навигация работают; чтобы повторить, выполните команду «Перестроить локальный поисковый индекс Card Workspace по заметкам».",
    searchIndexReady: "Поисковый индекс Card Workspace готов.",
    searchIndexUnavailable: "Локальный поисковый индекс Card Workspace недоступен.",
    searchIndexResetFailed: "Не удалось сбросить локальный поисковый индекс Card Workspace.",
    searchIndexClearedAndRebuilding: "Локальный поисковый индекс Card Workspace очищен. Перестраивается по заметкам...",
    searchIndexUnavailableNotice: "Локальный поисковый индекс Card Workspace ещё не инициализирован.",
    searchIndexLifecycleTitle: "Локальный поисковый индекс Card Workspace",
    searchIndexStatusLabel: "Состояние",
    searchIndexQueryAvailabilityLabel: "Доступность запросов",
    searchIndexReadinessLabel: "Готовность",
    searchIndexPersistenceLabel: "Сохранение на диск",
    searchIndexDocumentsLabel: "Документов",
    searchIndexLastOutcomeLabel: "Последний результат",
    searchIndexLastRestoreLabel: "Последнее восстановление",
    searchIndexLastBuildLabel: "Последнее построение",
    searchIndexRebuildReasonLabel: "Причина перестроения",
    searchIndexLastErrorLabel: "Последняя ошибка",
    searchIndexAvailable: "доступно",
    searchIndexBlocked: "заблокировано",
    searchIndexUnknown: "неизвестно",
    searchIndexNone: "нет",
    settingsSchemaUnsupportedNotice:
      "Настройки Card Workspace сохранены более новой версией плагина. Эта версия не будет их перезаписывать. Обновите плагин Card Workspace.",
    failedToCopyFile: (reason: string) => `Не удалось скопировать файл: ${reason}`,
    fileNameCannotBeEmpty: "Имя файла не может быть пустым",
    failedToRenameFile: (reason: string) => `Не удалось переименовать файл: ${reason}`,
    failedToDeleteFile: (reason: string) => `Не удалось удалить файл: ${reason}`,
    failedToMoveFile: (reason: string) => `Не удалось переместить файл: ${reason}`,
  },
};
