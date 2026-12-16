import type { UiLanguage } from "./types";

export interface NoteInputStrings {
  visibilityNames: Record<"title" | "folder" | "boxes" | "tags" | "properties" | "template", string>;
  visibilityDesc: string;
  title: string;
  boxes: string;
  boxesEmpty: string;
  noChoiceMatches: string;
  addTags: string;
  addProperty: string;
  appendNote: string;
  sourcePropertiesHint: string;
  targetModeChanged: string;
  missingBox: string;
  unreadableClipboard: string;
  attachmentCopyUnavailable: string;
  unresolvedDraftAttachment: string;
  closedAttachmentFailure: (paths: string[]) => string;
  partialAttachmentSave: (paths: string[], reason: string) => string;
  savedBoxFailure: (path: string) => string;
  templates: string;
  templatesEmpty: string;
  newTemplate: string;
  setAsTemplate: string;
  editTemplate: string;
  targetFolder: string;
  dateFormat: string;
  timeFormat: string;
  templateInsertPosition: string;
  insertBodyStart: string;
  deleteTemplate: string;
  templateName: string;
  templateNameDesc: string;
  renameTemplate: string;
  invalidTemplateName: string;
  targetFolderDesc: string;
  templateStorageFolder: string;
  templateStorageFolderDesc: string;
  invalidTemplateFolder: string;
  initialTemplateTitle: string;
  initialTemplateBody: string;
  editTitleRequired: string;
  apply: string;
  applying: string;
  templateUnavailable: string;
  templateMultipleCursorMarkers: (path: string) => string;
  templateNotFound: string;
  targetFolderRequired: string;
  targetFolderNotFound: string;
  targetConflict: string;
  templateTargetConflict: string;
  targetChanged: string;
  pendingSaveUnavailable: string;
  dateFormatUnavailable: string;
  targetNoteMissing: string;
  invalidFilename: string;
  create: string;
  cancel: string;
  quickInput: string;
  quickInputCommand: string;
  quickInputHeading: string;
  quickInputTemplateName: string;
  quickInputTemplateDesc: string;
  chooseTemplate: string;
  noTemplate: string;
  replaceDraftTitle: string;
  replaceDraftBody: string;
  replaceDraft: string;
  quickInputFolderName: string;
  quickInputFolderDesc: string;
  quickInputDuplicateTitleName: string;
  quickInputDuplicateTitleDesc: string;
  duplicateTitleOptions: Record<"append" | "number" | "ask", string>;
  quickInputPositionName: string;
  quickInputPositionDesc: string;
  duplicateTitleHeading: string;
  duplicateTitleBody: (path: string, position: string) => string;
  createNumberedNote: string;
  chooseFolderPlaceholder: string;
  chooseBoxesPlaceholder: string;
  navigateChoices: string;
  toggleChoice: string;
  finishChoosing: string;
  quickInputWidthName: string;
  quickInputHeightName: string;
  quickInputDimensionDesc: (min: number, max: number, defaultValue: number) => string;
  quickInputCornerRadiusName: string;
  quickInputCornerRadiusDesc: string;
  quickInputColorName: string;
  quickInputColorDesc: string;
  colorRandom: string;
  colorAccent: string;
  colorPrimary: string;
  colorSecondary: string;
  colorNames: Record<"red" | "orange" | "yellow" | "green" | "cyan" | "blue" | "purple" | "pink", string>;
  destinationLocation: string;
  destinationTemplate: string;
  destinationUnavailable: string;
  insertStart: string;
  insertEnd: string;
  rootFolder: string;
  inputPlaceholder: string;
  send: string;
  sending: string;
  nativeEditorUnavailable: string;
  invalidQuickInputConfig: string;
  openQuickInputFailed: string;
  nativeFrameUnsupported: string;
  desktopUnavailable: string;
  pinWindow: string;
  globalShortcutName: string;
  globalShortcutDesc: string;
  clearShortcut: string;
  shortcutInactive: string;
  shortcutActive: (keys: string) => string;
  shortcutInvalid: string;
  shortcutConflict: string;
  shortcutSaveFailed: string;
  createFailed: (reason: string) => string;
  sendFailed: (reason: string) => string;
  saveTemplateFailed: (reason: string) => string;
  sent: (path: string) => string;
  noteCreated: (path: string) => string;
  noteOpened: (path: string) => string;
}

export const noteInputStrings: Record<UiLanguage, NoteInputStrings> = {
  en: {
    visibilityNames: { title: "Show title", folder: "Show folder selector", boxes: "Show card box selector", tags: "Show add tags", properties: "Show add property", template: "Show template selector" },
    visibilityDesc: "These switches apply to new quick input windows. Hidden controls do not disable their capabilities.",
    title: "Title", boxes: "Card boxes", boxesEmpty: "No card boxes yet", noChoiceMatches: "No matches",
    addTags: "Add tags", addProperty: "Add property", appendNote: "Append",
    sourcePropertiesHint: "Native property editing is unavailable for this draft. Edit the YAML source here.",
    targetModeChanged: "The target changed between create and append. Check the send button and send again.",
    attachmentCopyUnavailable: "The attachment could not be copied. Wait a moment and copy the selection again.",
    unresolvedDraftAttachment: "This draft link has no attached file. Copy the image from its source or remove the link.",
    unreadableClipboard: "The clipboard did not provide a readable file. Copy the image or file and paste again.",
    closedAttachmentFailure: paths => `The draft closed before sending finished. Check the note and these attachment paths: ${paths.join(", ")}.`,
    partialAttachmentSave: (paths, reason) => `Attachment files may already be saved at ${paths.join(", ")}. Send again to retry. ${reason}`,
    missingBox: "A selected card box is unavailable. Select card boxes again.",
    savedBoxFailure: (path) => `Saved to ${path}, but adding the note to card boxes failed. Send again to retry adding it.`,
    templates: "Templates", templatesEmpty: "No templates registered", newTemplate: "New template", setAsTemplate: "Set as template",
    editTemplate: "Edit template", targetFolder: "New note folder",
    dateFormat: "Date format", timeFormat: "Time format", deleteTemplate: "Delete template",
    templateInsertPosition: "Insert position in an existing note", insertBodyStart: "Start of body (after properties)",
    templateName: "Template name", templateNameDesc: "Shown in navigation and template choices. This name is not used as the filename of created notes.",
    renameTemplate: "Rename template", invalidTemplateName: "Enter a template name.",
    targetFolderDesc: "Notes created with this template are saved in this folder. Leave empty for the vault root.",
    templateStorageFolder: "Template storage folder",
    templateStorageFolderDesc: "Stores all template files. Applying a different folder moves existing templates there, preserving their filenames and content. Conflicting files are never overwritten. A missing folder is created automatically.",
    invalidTemplateFolder: "Enter a valid, non-hidden vault folder path.",
    initialTemplateTitle: "Edit the template title here, use {{date}} and {{time}} for the current date and time",
    initialTemplateBody: "> Edit the template body here. `{{date}}` and `{{time}}` show the current date and time using this template's format settings.\n> To use a different format at a specific position, write `{{date:YYYY-MMMM-DD}}` or `{{time:HH:mm}}`.\n> To choose where typing starts, write `{{cursor}}` at that spot. Use at most one cursor marker in the body. When you use the template, the marker disappears and the cursor takes its place.",
    editTitleRequired: "Edit the template title before using this template.", apply: "Apply", applying: "Applying…",
    templateUnavailable: "Template unavailable", templateNotFound: "The registered Markdown template is missing.",
    templateMultipleCursorMarkers: (path) => `"${path}" can have only one {{cursor}} marker in its template body. Remove the extra markers.`,
    targetFolderRequired: "Choose a fixed destination folder for this template first.",
    targetFolderNotFound: "The destination folder is missing.", targetConflict: "The target path is occupied by another file or folder.",
    targetChanged: "The target changed after an uncertain save. Check the note before sending this draft again.",
    pendingSaveUnavailable: "The editor with this draft's unsaved insertion is no longer available. Check the target note before resending.",
    dateFormatUnavailable: "The host date formatter is unavailable.", targetNoteMissing: "The target note is missing.",
    templateTargetConflict: "The target note cannot be the template itself.", invalidFilename: "Enter a valid Markdown filename.",
    create: "Create", cancel: "Cancel",
    quickInput: "Quick input", quickInputCommand: "Open quick input", quickInputHeading: "Quick input",
    quickInputTemplateName: "Default quick input template",
    quickInputTemplateDesc: "New drafts use this template's title, content, properties and save folder. Choose No template to start blank.",
    chooseTemplate: "Choose a template…", noTemplate: "No template",
    replaceDraftTitle: "Replace draft content?",
    replaceDraftBody: "Choosing a template replaces this draft's title, content, properties and save folder. Your current edits will be discarded.",
    replaceDraft: "Replace",
    quickInputFolderName: "Quick input folder",
    quickInputFolderDesc: "New notes are saved here unless a draft picks another folder. Leave empty for the vault root. Without a title, each send creates a separate note, e.g. quick-note 2026-10-17 14-30-05.md.",
    quickInputDuplicateTitleName: "When the title already exists",
    quickInputDuplicateTitleDesc: "Applies when a draft's title matches an existing note in its save folder. Appending adds only the draft body; the note keeps its own properties.",
    duplicateTitleOptions: { append: "Append to the existing note", number: "Create a new note with a number", ask: "Ask each time" },
    quickInputPositionName: "Append position",
    quickInputPositionDesc: "Where an appended draft body goes in the existing note.",
    duplicateTitleHeading: "A note with this title exists",
    duplicateTitleBody: (path, position) => `"${path}" already exists. Append adds this draft's body to the ${position.toLowerCase()}; draft properties are not added.`,
    createNumberedNote: "Create numbered note",
    chooseFolderPlaceholder: "Choose a save folder…", chooseBoxesPlaceholder: "Choose card boxes…",
    navigateChoices: "to navigate", toggleChoice: "to toggle", finishChoosing: "to finish",
    quickInputWidthName: "Quick input width", quickInputHeightName: "Quick input height",
    quickInputDimensionDesc: (min, max, defaultValue) =>
      `Size in pixels (${min}–${max}; default ${defaultValue}) for each new draft. Resizing a draft only affects that draft; it shrinks to fit the window.`,
    quickInputCornerRadiusName: "Quick input corner radius",
    quickInputCornerRadiusDesc: "Adjust the corner radius of the entire quick input window.",
    quickInputColorName: "Quick input frame color",
    quickInputColorDesc: "Random picks a different theme color for each new draft.",
    colorRandom: "Random", colorAccent: "Accent color",
    colorPrimary: "Theme primary background", colorSecondary: "Theme secondary background",
    colorNames: { red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", cyan: "Cyan", blue: "Blue", purple: "Purple", pink: "Pink" },
    destinationLocation: "Location", destinationTemplate: "Template", destinationUnavailable: "Destination unavailable",
    insertStart: "Start of note", insertEnd: "End of note", rootFolder: "Vault root",
    inputPlaceholder: "Write a note…", send: "Send", sending: "Sending…",
    nativeEditorUnavailable: "The native Markdown editor is unavailable in this Obsidian version.",
    invalidQuickInputConfig: "The quick input save folder or title is unavailable.",
    openQuickInputFailed: "Could not open quick input.",
    nativeFrameUnsupported: "Quick input requires the Obsidian or hidden window frame. Change Settings → Appearance → Window frame style, then fully restart Obsidian.",
    desktopUnavailable: "Quick input desktop capabilities are unavailable.",
    pinWindow: "Keep this window on top",
    globalShortcutName: "Global quick input shortcut",
    globalShortcutDesc: "Unset by default. Press a combination or enter an Electron accelerator (e.g. Control+Shift+Q), then Apply. Opens a new window from any app without restoring the main window.",
    clearShortcut: "Clear", shortcutInactive: "No shortcut registered",
    shortcutActive: (keys) => `Registered: ${keys}`,
    shortcutInvalid: "Invalid shortcut. Use a modifier and a supported key.",
    shortcutConflict: "Shortcut unavailable or already in use. Previous binding retained.",
    shortcutSaveFailed: "Could not save. Active bindings are shown above; Apply retries saving. The previous binding is released after a successful save.",
    createFailed: (reason) => `Could not create the note: ${reason}`,
    sendFailed: (reason) => `Could not send. Your draft is kept: ${reason}`,
    saveTemplateFailed: (reason) => `Could not save template settings: ${reason}`,
    sent: (path) => `Sent to ${path}`, noteCreated: (path) => `Created ${path}`, noteOpened: (path) => `Opened ${path}`,
  },
  zh: {
    visibilityNames: { title: "显示标题", folder: "显示文件夹选择", boxes: "显示卡片盒选择", tags: "显示标签添加", properties: "显示属性添加", template: "显示模板选择" },
    visibilityDesc: "以下开关仅影响之后打开的快速输入窗口。隐藏入口不关闭相应能力。",
    title: "标题", boxes: "卡片盒", boxesEmpty: "尚未创建卡片盒", noChoiceMatches: "没有匹配项",
    addTags: "添加标签", addProperty: "添加属性", appendNote: "追加",
    sourcePropertiesHint: "此草稿无法使用原生属性编辑，请在此处编辑 YAML 源码。",
    targetModeChanged: "目标已在新建与追加之间变化，请确认发送按钮后再次发送。",
    attachmentCopyUnavailable: "附件未能复制。请稍等片刻，然后再次复制选中内容。",
    unresolvedDraftAttachment: "此草稿链接缺少附件。请从原处重新复制图片，或移除该链接。",
    unreadableClipboard: "剪贴板未提供可读取的文件。请复制图片或文件后重新粘贴。",
    closedAttachmentFailure: paths => `草稿已关闭，发送未完成。请检查笔记和这些附件路径：${paths.join("、")}。`,
    partialAttachmentSave: (paths, reason) => `附件可能已保存在 ${paths.join("、")}。请再次发送以重试。${reason}`,
    missingBox: "所选卡片盒已失效，请重新选择。",
    savedBoxFailure: (path) => `已保存到 ${path}，但加入卡片盒失败。再次发送只重试加入卡片盒，不会重复写入笔记。`,
    templates: "模板", templatesEmpty: "尚未注册模板", newTemplate: "新建模板", setAsTemplate: "设置为模板",
    editTemplate: "编辑模板", targetFolder: "新建笔记文件夹", dateFormat: "日期格式", timeFormat: "时间格式", deleteTemplate: "删除模板",
    templateInsertPosition: "同名笔记插入位置", insertBodyStart: "正文开头（属性之后）",
    templateName: "模板名称", templateNameDesc: "用于在导航区和模板选择中显示，不作为使用模板创建的笔记文件名。",
    renameTemplate: "重命名模板", invalidTemplateName: "请输入模板名称。",
    targetFolderDesc: "使用此模板创建的笔记将保存在此文件夹中，留空表示仓库根目录。",
    templateStorageFolder: "模板存储文件夹",
    templateStorageFolderDesc: "所有模板文件保存在此文件夹中。应用新的文件夹后，现有模板会自动迁移过去，保留原文件名和正文，不覆盖同名文件。文件夹不存在时会自动创建。",
    invalidTemplateFolder: "请输入有效的非隐藏仓库文件夹路径。",
    initialTemplateTitle: "请在此处编辑模板标题，支持通过{{date}}和{{time}}来显示当前日期和时间",
    initialTemplateBody: "> 请在此处编辑模板正文。`{{date}}` 和 `{{time}}` 显示当前日期和时间，格式沿用模板设置。\n> 如需在某个位置使用其他格式，可写 `{{date:YYYY-MMMM-DD}}` 或 `{{time:HH:mm}}`。\n> 在希望开始输入的位置写入 `{{cursor}}`。正文最多使用一个光标标记。使用模板时，标记会消失，光标会停在原处。",
    editTitleRequired: "请先编辑模板标题，再使用此模板。", apply: "应用", applying: "应用中…",
    templateUnavailable: "模板不可用",
    templateMultipleCursorMarkers: (path) => `“${path}”的模板正文只能使用一个 {{cursor}} 标记。请删除多余的标记。`,
    templateNotFound: "已注册的 Markdown 模板文件不存在。", targetFolderRequired: "请先为此模板选择固定目标文件夹。",
    targetFolderNotFound: "目标文件夹不存在。", targetConflict: "目标路径已被其他文件或文件夹占用。",
    targetChanged: "保存结果不确定后，目标笔记又有变化。请先检查笔记，再重新发送草稿。",
    pendingSaveUnavailable: "包含本次未保存内容的编辑器已不可用。请先检查目标笔记，再重新发送。",
    dateFormatUnavailable: "无法使用宿主日期格式化能力。", targetNoteMissing: "目标笔记不存在。",
    templateTargetConflict: "目标笔记不能是模板文件本身。", invalidFilename: "请输入有效的 Markdown 文件名。",
    create: "创建", cancel: "取消", quickInput: "快速输入", quickInputCommand: "打开快速输入",
    quickInputHeading: "快速输入",
    quickInputTemplateName: "快速输入默认模板",
    quickInputTemplateDesc: "新草稿自动使用模板的标题、正文、属性和保存文件夹。默认不使用模板。",
    chooseTemplate: "选择模板…", noTemplate: "不使用模板",
    replaceDraftTitle: "替换草稿内容？",
    replaceDraftBody: "选择模板会替换草稿的标题、正文、属性和保存文件夹，当前编辑将被丢弃。",
    replaceDraft: "替换",
    quickInputFolderName: "快速输入文件夹",
    quickInputFolderDesc: "新笔记默认保存在此文件夹，草稿中可另选。留空表示仓库根目录。不填写标题时，每次发送都会新建一篇独立笔记，文件名如 quick-note 2026-10-17 14-30-05.md。",
    quickInputDuplicateTitleName: "标题与已有笔记同名时",
    quickInputDuplicateTitleDesc: "草稿标题与保存位置中的已有笔记同名时生效。追加只写入草稿正文，目标笔记保留自己的属性。",
    duplicateTitleOptions: { append: "追加到该笔记", number: "新建笔记并在名称后加数字", ask: "每次询问" },
    quickInputPositionName: "追加位置",
    quickInputPositionDesc: "追加时，草稿正文写入已有笔记的位置。",
    duplicateTitleHeading: "已存在同名笔记",
    duplicateTitleBody: (path, position) => `“${path}”已存在。追加会把本次正文写入${position}，草稿中的属性不会写入。`,
    createNumberedNote: "新建编号笔记",
    chooseFolderPlaceholder: "选择保存位置…", chooseBoxesPlaceholder: "选择卡片盒…",
    navigateChoices: "移动", toggleChoice: "选择/取消", finishChoosing: "完成",
    quickInputWidthName: "快速输入窗口宽度", quickInputHeightName: "快速输入窗口高度",
    quickInputDimensionDesc: (min, max, defaultValue) =>
      `每个新草稿的尺寸，单位为像素（${min}–${max}，默认 ${defaultValue}）。拖拽调整只影响当前草稿，会随窗口大小收缩。`,
    quickInputCornerRadiusName: "快速输入窗口圆角",
    quickInputCornerRadiusDesc: "调整整个快速输入窗口的圆角程度。",
    quickInputColorName: "快速输入边框颜色",
    quickInputColorDesc: "选择“随机”时，每个新草稿使用一种与上次不同的主题颜色。",
    colorRandom: "随机", colorAccent: "强调色",
    colorPrimary: "主题主背景", colorSecondary: "主题次背景",
    colorNames: { red: "红色", orange: "橙色", yellow: "黄色", green: "绿色", cyan: "青色", blue: "蓝色", purple: "紫色", pink: "粉色" },
    destinationLocation: "位置", destinationTemplate: "模板", destinationUnavailable: "目标不可用",
    insertStart: "笔记开头", insertEnd: "笔记末尾", rootFolder: "仓库根目录", inputPlaceholder: "记录笔记…", send: "发送", sending: "发送中…",
    nativeEditorUnavailable: "当前 Obsidian 版本无法使用原生 Markdown 编辑器。",
    invalidQuickInputConfig: "快速输入的保存位置或标题不可用。", openQuickInputFailed: "无法打开快速输入。",
    nativeFrameUnsupported: "快速输入需要 Obsidian 框架或隐藏框架。请在“设置 → 外观 → 窗口框架样式”中手动切换，然后完全重启 Obsidian。",
    desktopUnavailable: "快速输入所需的桌面能力不可用。",
    pinWindow: "此窗口置顶",
    globalShortcutName: "快速输入全局快捷键",
    globalShortcutDesc: "默认未设置。按下组合键或输入 Electron 快捷键格式（如 Control+Shift+Q），然后点击应用。可从任意软件打开新窗口，不主动恢复主窗口。",
    clearShortcut: "清除", shortcutInactive: "未注册快捷键",
    shortcutActive: (keys) => `已注册：${keys}`,
    shortcutInvalid: "快捷键无效，请使用修饰键与受支持的按键。",
    shortcutConflict: "快捷键不可用或已被占用，原有绑定保持不变。",
    shortcutSaveFailed: "保存失败。上方显示当前生效的绑定；点击应用重试保存，成功后才释放原有绑定。",
    createFailed: (reason) => `无法创建笔记：${reason}`, sendFailed: (reason) => `无法发送，草稿已保留：${reason}`,
    saveTemplateFailed: (reason) => `无法保存模板设置：${reason}`, sent: (path) => `已发送到 ${path}`, noteCreated: (path) => `已创建 ${path}`, noteOpened: (path) => `已打开 ${path}`,
  },
  ru: {
    visibilityNames: { title: "Показывать заголовок", folder: "Показывать выбор папки", boxes: "Показывать выбор колоды", tags: "Показывать добавление тегов", properties: "Показывать добавление свойств", template: "Показывать выбор шаблона" },
    visibilityDesc: "Переключатели действуют на новые окна быстрого ввода. Скрытие элементов не отключает сами функции.",
    title: "Заголовок", boxes: "Колоды", boxesEmpty: "Колод пока нет", noChoiceMatches: "Ничего не найдено",
    addTags: "Добавить теги", addProperty: "Добавить свойство", appendNote: "Дописать",
    sourcePropertiesHint: "Для этого черновика встроенный редактор свойств недоступен. Измените исходный YAML здесь.",
    targetModeChanged: "Режим изменился между созданием и дописыванием. Проверьте кнопку отправки и отправьте ещё раз.",
    attachmentCopyUnavailable: "Не удалось скопировать вложение. Подождите немного и скопируйте выделенное снова.",
    unresolvedDraftAttachment: "У ссылки в черновике нет файла. Скопируйте изображение из источника или удалите ссылку.",
    unreadableClipboard: "В буфере обмена нет читаемого файла. Скопируйте изображение или файл и вставьте снова.",
    closedAttachmentFailure: paths => `Черновик закрылся до окончания отправки. Проверьте заметку и пути вложений: ${paths.join(", ")}.`,
    partialAttachmentSave: (paths, reason) => `Вложения, возможно, уже сохранены: ${paths.join(", ")}. Отправьте ещё раз, чтобы повторить. ${reason}`,
    missingBox: "Выбранная колода недоступна. Выберите колоды заново.",
    savedBoxFailure: (path) => `Сохранено в ${path}, но добавить заметку в колоды не удалось. Отправьте ещё раз, чтобы повторить добавление.`,
    templates: "Шаблоны", templatesEmpty: "Шаблонов пока нет", newTemplate: "Новый шаблон", setAsTemplate: "Сделать шаблоном",
    editTemplate: "Изменить шаблон", targetFolder: "Папка для новых заметок",
    dateFormat: "Формат даты", timeFormat: "Формат времени", deleteTemplate: "Удалить шаблон",
    templateInsertPosition: "Место вставки в существующую заметку", insertBodyStart: "Начало текста (после свойств)",
    templateName: "Название шаблона", templateNameDesc: "Показывается в навигации и списке шаблонов. Не используется как имя файла создаваемых заметок.",
    renameTemplate: "Переименовать шаблон", invalidTemplateName: "Введите название шаблона.",
    targetFolderDesc: "Заметки по этому шаблону сохраняются в эту папку. Если пусто — во «Все заметки».",
    templateStorageFolder: "Папка шаблонов",
    templateStorageFolderDesc: "Здесь хранятся все файлы шаблонов. При смене папки существующие шаблоны переносятся с сохранением имён и содержимого. Одноимённые файлы не перезаписываются. Отсутствующая папка создаётся автоматически.",
    invalidTemplateFolder: "Укажите корректный путь к нескрытой папке хранилища.",
    initialTemplateTitle: "Измените здесь заголовок шаблона, используйте {{date}} и {{time}} для текущих даты и времени",
    initialTemplateBody: "> Измените здесь текст шаблона. `{{date}}` и `{{time}}` показывают текущие дату и время в формате из настроек шаблона.\n> Чтобы задать другой формат в нужном месте, напишите `{{date:YYYY-MMMM-DD}}` или `{{time:HH:mm}}`.\n> Чтобы указать, где начинать ввод, напишите в этом месте `{{cursor}}`. В тексте допускается только одна такая метка. При использовании шаблона метка исчезнет, а на её месте окажется курсор.",
    editTitleRequired: "Сначала измените заголовок шаблона.", apply: "Применить", applying: "Применение…",
    templateUnavailable: "Шаблон недоступен", templateNotFound: "Зарегистрированный файл шаблона Markdown отсутствует.",
    templateMultipleCursorMarkers: (path) => `В тексте шаблона «${path}» может быть только одна метка {{cursor}}. Удалите лишние.`,
    targetFolderRequired: "Сначала выберите для этого шаблона постоянную папку назначения.",
    targetFolderNotFound: "Папка назначения отсутствует.", targetConflict: "Путь назначения занят другим файлом или папкой.",
    targetChanged: "После сохранения с неизвестным результатом заметка изменилась. Проверьте её, прежде чем отправлять черновик снова.",
    pendingSaveUnavailable: "Редактор с несохранённой вставкой из этого черновика больше недоступен. Проверьте заметку перед повторной отправкой.",
    dateFormatUnavailable: "Форматирование дат в приложении недоступно.", targetNoteMissing: "Целевая заметка отсутствует.",
    templateTargetConflict: "Целевой заметкой не может быть сам шаблон.", invalidFilename: "Введите корректное имя файла Markdown.",
    create: "Создать", cancel: "Отмена",
    quickInput: "Быстрый ввод", quickInputCommand: "Открыть быстрый ввод", quickInputHeading: "Быстрый ввод",
    quickInputTemplateName: "Шаблон быстрого ввода по умолчанию",
    quickInputTemplateDesc: "Новые черновики берут из шаблона заголовок, текст, свойства и папку сохранения. Выберите «Без шаблона», чтобы начинать с пустого.",
    chooseTemplate: "Выберите шаблон…", noTemplate: "Без шаблона",
    replaceDraftTitle: "Заменить содержимое черновика?",
    replaceDraftBody: "Выбор шаблона заменит заголовок, текст, свойства и папку черновика. Текущие правки будут потеряны.",
    replaceDraft: "Заменить",
    quickInputFolderName: "Папка быстрого ввода",
    quickInputFolderDesc: "Новые заметки сохраняются сюда, если в черновике не выбрана другая папка. Если пусто — во «Все заметки». Без заголовка каждая отправка создаёт отдельную заметку, например quick-note 2026-10-17 14-30-05.md.",
    quickInputDuplicateTitleName: "Если заголовок уже занят",
    quickInputDuplicateTitleDesc: "Действует, когда заголовок черновика совпадает с именем заметки в папке сохранения. При дописывании добавляется только текст черновика; свойства заметки не меняются.",
    duplicateTitleOptions: { append: "Дописать в существующую заметку", number: "Создать новую заметку с номером", ask: "Спрашивать каждый раз" },
    quickInputPositionName: "Куда дописывать",
    quickInputPositionDesc: "Место в существующей заметке, куда добавляется текст черновика.",
    duplicateTitleHeading: "Заметка с таким названием уже есть",
    duplicateTitleBody: (path, position) => `«${path}» уже существует. При дописывании текст черновика добавится сюда: ${position.toLowerCase()}; свойства черновика не добавляются.`,
    createNumberedNote: "Создать с номером",
    chooseFolderPlaceholder: "Выберите папку сохранения…", chooseBoxesPlaceholder: "Выберите колоды…",
    navigateChoices: "перемещение", toggleChoice: "отметить", finishChoosing: "готово",
    quickInputWidthName: "Ширина окна быстрого ввода", quickInputHeightName: "Высота окна быстрого ввода",
    quickInputDimensionDesc: (min, max, defaultValue) =>
      `Размер в пикселях (${min}–${max}; по умолчанию ${defaultValue}) для каждого нового черновика. Изменение размера мышью влияет только на текущий черновик; окно уменьшается под размер экрана.`,
    quickInputCornerRadiusName: "Скругление углов окна быстрого ввода",
    quickInputCornerRadiusDesc: "Радиус скругления всего окна быстрого ввода.",
    quickInputColorName: "Цвет рамки быстрого ввода",
    quickInputColorDesc: "«Случайный» выбирает для каждого нового черновика другой цвет темы.",
    colorRandom: "Случайный", colorAccent: "Акцентный цвет",
    colorPrimary: "Основной фон темы", colorSecondary: "Вторичный фон темы",
    colorNames: { red: "Красный", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", cyan: "Голубой", blue: "Синий", purple: "Фиолетовый", pink: "Розовый" },
    destinationLocation: "Расположение", destinationTemplate: "Шаблон", destinationUnavailable: "Назначение недоступно",
    insertStart: "Начало заметки", insertEnd: "Конец заметки", rootFolder: "Все заметки",
    inputPlaceholder: "Напишите заметку…", send: "Отправить", sending: "Отправка…",
    nativeEditorUnavailable: "Встроенный редактор Markdown недоступен в этой версии Obsidian.",
    invalidQuickInputConfig: "Папка сохранения или заголовок быстрого ввода недоступны.",
    openQuickInputFailed: "Не удалось открыть быстрый ввод.",
    nativeFrameUnsupported: "Для быстрого ввода нужна рамка окна Obsidian или скрытая. Измените «Настройки → Оформление → Стиль рамки окна» и полностью перезапустите Obsidian.",
    desktopUnavailable: "Настольные функции быстрого ввода недоступны.",
    pinWindow: "Поверх всех окон",
    globalShortcutName: "Глобальное сочетание клавиш быстрого ввода",
    globalShortcutDesc: "По умолчанию не задано. Нажмите сочетание или введите в формате Electron (например, Control+Shift+Q), затем нажмите «Применить». Открывает новое окно из любой программы, не разворачивая главное.",
    clearShortcut: "Очистить", shortcutInactive: "Сочетание не назначено",
    shortcutActive: (keys) => `Назначено: ${keys}`,
    shortcutInvalid: "Неверное сочетание. Используйте клавишу-модификатор и поддерживаемую клавишу.",
    shortcutConflict: "Сочетание недоступно или уже занято. Оставлено прежнее.",
    shortcutSaveFailed: "Не удалось сохранить. Выше показаны действующие сочетания; «Применить» повторит сохранение. Прежнее освободится после успешного сохранения.",
    createFailed: (reason) => `Не удалось создать заметку: ${reason}`,
    sendFailed: (reason) => `Не удалось отправить. Черновик сохранён: ${reason}`,
    saveTemplateFailed: (reason) => `Не удалось сохранить настройки шаблона: ${reason}`,
    sent: (path) => `Отправлено в ${path}`, noteCreated: (path) => `Создано: ${path}`, noteOpened: (path) => `Открыто: ${path}`,
  },
};
