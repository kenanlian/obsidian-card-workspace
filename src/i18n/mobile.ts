export interface MobileStrings {
  localStorageUnavailable: string; cacheUnavailable: string;
  discardTitle: string; discard: string; keepEditing: string; wait: string;
  insertInto: (path: string) => string; noTarget: string; copy: string; staleTarget: string; selectText: string;
  bulkSelect: string; moveEarlier: string; moveLater: string;
}
export const mobileStrings: Record<"en" | "zh" | "ru", MobileStrings> = {
  en: {
    localStorageUnavailable: "Device settings could not be saved. Changes remain in this session.",
    cacheUnavailable: "Vault local identity unavailable. Persistent caches are disabled for this session.",
    discardTitle: "Discard this draft?", discard: "Discard", keepEditing: "Keep editing", wait: "Sending. Please wait.",
    insertInto: path => `Insert into ${path}`, noTarget: "No valid Markdown editor target", copy: "Copy", staleTarget: "The editor target changed. Return to the note and open cards again.", selectText: "Select and copy this text",
    bulkSelect: "Select cards", moveEarlier: "Move earlier", moveLater: "Move later",
  },
  zh: {
    localStorageUnavailable: "设备设置保存失败，修改仍保留在当前会话中。", cacheUnavailable: "无法保存仓库本地身份，本次会话已关闭持久缓存。",
    discardTitle: "放弃此草稿？", discard: "放弃", keepEditing: "继续编辑", wait: "正在发送，请稍候。",
    insertInto: path => `插入到 ${path}`, noTarget: "没有有效的 Markdown 编辑器目标", copy: "复制", staleTarget: "目标编辑器已变化，请回到笔记后重新打开卡片页面。", selectText: "请选择并复制以下文本",
    bulkSelect: "选择卡片", moveEarlier: "向前移动", moveLater: "向后移动",
  },
  ru: {
    localStorageUnavailable: "Не удалось сохранить настройки устройства. Изменения действуют в этом сеансе.",
    cacheUnavailable: "Не удалось определить локальный идентификатор хранилища. Постоянный кэш в этом сеансе отключён.",
    discardTitle: "Удалить этот черновик?", discard: "Удалить", keepEditing: "Продолжить редактирование", wait: "Идёт отправка. Подождите.",
    insertInto: path => `Вставить в ${path}`, noTarget: "Нет подходящего редактора Markdown для вставки", copy: "Копировать", staleTarget: "Редактор изменился. Вернитесь к заметке и снова откройте карточки.", selectText: "Выделите и скопируйте этот текст",
    bulkSelect: "Выбрать карточки", moveEarlier: "Переместить раньше", moveLater: "Переместить позже",
  },
};
