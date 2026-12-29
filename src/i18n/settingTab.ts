import type { UiLanguage } from "./types";

export type SettingsPageId = "appearance" | "cards-preview" | "navigation" | "opening-dragging" | "notes-templates" | "tasks" | "quick-input" | "default-icons";

export interface SettingTabStrings {
  pages: Record<SettingsPageId, { name: string; desc: string }>;
  groups: Record<"text" | "style" | "content" | "references" | "images" | "hover" | "sections" | "entries" | "opening" | "dragging" | "newNotes" | "templateFiles" | "automatic" | "copy" | "duplicates" | "saving" | "fields" | "window" | "shortcut" | "tasks" | "taskDisplay" | "taskColors" | "viewColors", string>;
  viewModePreview: string;
  viewModePreviewDesc: string;
  taskColorNames: Record<"created" | "done" | "due" | "overdue", string>;
  taskColorsDesc: string;
  back: string;
  fileVisibilityName: string;
  deviceOnly: string;
  mobileHeadingName: string;
  mobileHeadingDesc: string;
  mobileCardsDesc: string;
  mobileInputDesc: string;
  zeroPreview: string;
  templateDestination: (path: string) => string;
  fileVisibilityDesc: Record<"documents" | "supported" | "all", string>;
  fileVisibilityOptions: Record<"documents" | "supported" | "all", string>;
  behaviorHeading: string;
  appearanceHeading: string;
  defaultCardOpenBehaviorName: string;
  defaultCardOpenBehaviorDesc: string;
  locateLinkCardOnOpenName: string;
  locateLinkCardOnOpenDesc: string;
  dragInsertActionName: string;
  dragInsertActionDesc: string;
  enableHeadingDragInsertName: string;
  enableHeadingDragInsertDesc: string;
  newNoteTemplateName: string;
  newNoteTemplateDesc: string;
  boxNewNoteFolderName: string;
  boxNewNoteFolderDesc: string;
  cardCornerRadiusName: string;
  cardCornerRadiusDesc: string;
  uiFontSizeName: string;
  uiFontSizeDesc: string;
  uiDensityName: string;
  uiDensityDesc: string;
  cardStyleName: string;
  cardStyleDesc: string;
  cardImageModeName: string;
  cardImageModeDesc: string;
  cardImageFitName: string;
  cardImageFitDesc: string;
  imageOff: string;
  imageRight: string;
  imageInline: string;
  imageContain: string;
  imageCover: string;
  skipLeadingTagsName: string;
  skipLeadingTagsDesc: string;
  previewLinesName: string;
  previewLinesDesc: (min: number, max: number) => string;
  backlinkSnippetCountName: string;
  backlinkSnippetCountDesc: string;
  allReferenceSnippets: string;
  searchPreviewSnippetCountName: string;
  searchPreviewSnippetCountDesc: string;
  hoverPreviewWidthName: string;
  hoverPreviewHeightName: string;
  hoverPreviewDimensionDesc: (min: number, max: number, defaultValue: number) => string;
  showNavItemCountsName: string;
  showNavItemCountsDesc: string;
  enhancedTaskEditingName: string;
  enhancedTaskEditingDesc: string;
  autoCreatedDateName: string;
  autoCreatedDateDesc: string;
  autoDoneDateName: string;
  autoDoneDateDesc: string;
  taskDateButtonsName: string;
  taskDateButtonsDesc: string;
  taskDateButtonsOptions: Record<"compact" | "full", string>;
  taskDateButtonStyleName: string;
  taskDateButtonStyleDesc: string;
  taskDateButtonStyleOptions: Record<"chips" | "dots", string>;
  taskDateHideSourceName: string;
  taskDateHideSourceDesc: string;
  taskCompletedStyleName: string;
  taskCompletedStyleDesc: string;
  taskCompletedStyles: Record<"none" | "strikethrough" | "muted", string>;
  taskCardShowFileName: string;
  taskCardShowFileDesc: string;
}

export const settingTabStrings: Record<UiLanguage, SettingTabStrings> = {
  en: {
    pages: {
      "appearance": {
        "name": "Interface appearance",
        "desc": "Fonts, spacing, card styles and colors"
      },
      "cards-preview": {
        "name": "Cards and previews",
        "desc": "File types, summaries, images and hover previews"
      },
      "navigation": {
        "name": "Navigation",
        "desc": "Sections, item counts and hidden entries"
      },
      "opening-dragging": {
        "name": "Opening and insertion",
        "desc": "Card opening, link locations and editor insertion"
      },
      "notes-templates": {
        "name": "New notes and templates",
        "desc": "Initial content, destinations and template storage"
      },
      "tasks": { name: "Tasks", desc: "Task cards, editing and date colors" },
      "quick-input": {
        "name": "Quick input",
        "desc": "Saving rules, input fields, window and shortcut"
      },
      "default-icons": {
        "name": "Default icons",
        "desc": "Icons for navigation entries and file cards"
      }
    },
    groups: {
      "text": "Text and spacing",
      "style": "Card style",
      "content": "Displayed content",
      "references": "References and search",
      "images": "Images",
      "hover": "Hover preview",
      "sections": "Visible sections",
      "entries": "Navigation entries",
      "opening": "Card opening",
      "dragging": "Content insertion",
      "newNotes": "New notes",
      "templateFiles": "Template files",
      "automatic": "Automatic dates", "copy": "Copy tasks", "duplicates": "Same title",
      "saving": "New drafts",
      "fields": "Input fields",
      "window": "Window appearance",
      "shortcut": "Shortcut",
      "tasks": "Editor enhancements", "taskDisplay": "Task cards", "taskColors": "Date colors", "viewColors": "View switcher"
    },
    viewModePreview: "View switcher preview",
    viewModePreviewDesc: "Select a dot to preview its color without changing the current view.",
    taskColorNames: { created: "Created date color", done: "Completed date color", due: "Due date color", overdue: "Overdue color" },
    taskColorsDesc: "Choose a theme color. Applies to task cards and editor date buttons.",
    back: "Back",
    fileVisibilityName: "Show file types",
    deviceOnly: "This device only",
    mobileHeadingName: "Insert or copy a section",
    mobileHeadingDesc: "Choose a Markdown heading from the card menu to insert or copy that section.",
    mobileCardsDesc: "File types, text, images and search snippets",
    mobileInputDesc: "Drafts, saving rules, fields and appearance",
    zeroPreview: "Body text is hidden. Turn off card images for titles only, or choose Below title for a gallery.",
    templateDestination: path => `Default template folder · ${path}`,
    fileVisibilityDesc: { documents: "Show Markdown, Base, Canvas and Excalidraw files.", supported: "Show notes, canvases, PDFs, images, audio, video and formats registered by plugins. Refresh after changing plugins.", all: "Show every file in the vault. Some files open in external apps." },
    fileVisibilityOptions: { documents: "Notes and canvases", supported: "Supported by Obsidian", all: "All files" },
    behaviorHeading: "Behavior",
    appearanceHeading: "Appearance",
    defaultCardOpenBehaviorName: "Default card open behavior",
    defaultCardOpenBehaviorDesc:
      "Choose what happens when you click a card directly. Other actions remain available in the card menu.",
    locateLinkCardOnOpenName: "Jump to link location when opening a link card",
    locateLinkCardOnOpenDesc: "Jump to the previewed link in a backlink or outgoing note. This may change the saved cursor position.",
    dragInsertActionName: "Card drag insert behavior",
    dragInsertActionDesc: "Choose what happens when a card is dropped into a Markdown editor.",
    enableHeadingDragInsertName: "Enable section drag insertion",
    enableHeadingDragInsertDesc: "Choose a heading section when dropping a Markdown card. Uses the selected drag insert behavior; whole-note insertion stays available.",
    newNoteTemplateName: "New note content",
    boxNewNoteFolderName: "Folder for new notes in card boxes",
    boxNewNoteFolderDesc: "Notes created from a card box are saved here and added as manual members of that card box. Defaults to the vault root. Leave empty or enter / for the root.",
    newNoteTemplateDesc:
      "Choose what the toolbar's create-note action writes into a new note: an empty tags property, or nothing at all.",
    cardCornerRadiusName: "Card corner radius",
    cardCornerRadiusDesc: "Adjust how square or rounded each card border feels in the panel.",
    uiFontSizeName: "Font size",
    uiFontSizeDesc: "Scale text in the cards, toolbar, and navigation pane relative to Obsidian's interface font size.",
    uiDensityName: "Density",
    uiDensityDesc: "Adjust spacing between and inside cards, and the height of navigation rows and the search box.",
    cardStyleName: "Card style",
    cardStyleDesc: "Choose how each card is framed: default cards, a minimal outline, list rows separated by lines, flat color blocks, or a left accent bar.",
    cardImageModeName: "Card images",
    cardImageModeDesc: "Show image files and the first supported local image in each note.",
    cardImageFitName: "Image fit",
    cardImageFitDesc: "Show the whole image or crop it to fill the image area.",
    imageOff: "Off", imageRight: "Right thumbnail", imageInline: "Below title",
    imageContain: "Show whole image", imageCover: "Crop to fill",
    skipLeadingTagsName: "Skip leading tags",
    skipLeadingTagsDesc: "Skip tag-only lines at the start of a note in card previews, leaving more room for the body.",
    previewLinesName: "Body preview lines",
    backlinkSnippetCountName: "Backlink snippets",
    backlinkSnippetCountDesc: "Show 1, 2, 3, or all reference contexts by default. Remaining contexts can be expanded in each card.",
    allReferenceSnippets: "All",
    searchPreviewSnippetCountName: "Search hit snippets",
    searchPreviewSnippetCountDesc: "Choose the number of body hit snippets shown by default during search. Each snippet occupies two lines. Remaining snippets can be expanded in each card.",
    hoverPreviewWidthName: "Card hover preview width",
    hoverPreviewHeightName: "Card hover preview height",
    hoverPreviewDimensionDesc: (min, max, defaultValue) =>
      `Size in pixels (${min}–${max}; default ${defaultValue}). Applies to page previews opened from cards; shrinks to fit the window. Requires the Page preview core plugin.`,
    previewLinesDesc: (min, max) => `Show ${min}–${max} lines of body text. At 0, images still follow the card image setting.`,
    showNavItemCountsName: "Show item counts in navigation",
    showNavItemCountsDesc:
      "Show how many cards each folder and tag contributes in the navigation pane. Folder counts follow the include-subfolders toggle, and tag counts include child tags.",
    enhancedTaskEditingName: "Enhanced task editing",
    enhancedTaskEditingDesc: "Manage created, completed and due dates in Live Preview. Also apply enabled automatic dates in the editor.",
    autoCreatedDateName: "Add created date to new tasks",
    autoCreatedDateDesc: "Write today’s date to the note when the plugin command creates or converts a task. Other editor actions require enhanced task editing.",
    autoDoneDateName: "Add completion date when checking off tasks",
    autoDoneDateDesc: "Checking a task on a card writes today’s date unless already set. Unchecking removes it. In the editor this requires enhanced task editing.",
    taskDateButtonsName: "Task date buttons",
    taskDateButtonsDesc: "Compact shows unset dates only on the hovered or current line. Full always shows all three buttons.",
    taskDateButtonsOptions: { compact: "Compact", full: "Full" },
    taskDateButtonStyleName: "Task date button style",
    taskDateButtonStyleDesc: "Chips look like the date chips on task cards and show the date when task date text is hidden. Dots keep one small dot per date. Both use the date colors configured below.",
    taskDateButtonStyleOptions: { chips: "Chips", dots: "Dots" },
    taskDateHideSourceName: "Hide task date text",
    taskDateHideSourceDesc: "In Live Preview, hide task date text and show dates only through the date buttons at the end of the line. The line being edited still shows the text. The note itself is unchanged.",
    taskCompletedStyleName: "Completed task appearance",
    taskCompletedStyleDesc: "Choose the text style for completed tasks on task cards.",
    taskCompletedStyles: { none: "No style", strikethrough: "Strikethrough", muted: "Muted text" },
    taskCardShowFileName: "Show source note on task cards",
    taskCardShowFileDesc: "Show the note each task comes from at the bottom of its task card. Subtask progress is shown either way.",
  },
  zh: {
    pages: {
      "appearance": {
        "name": "界面外观",
        "desc": "字体、间距、卡片样式与颜色"
      },
      "cards-preview": {
        "name": "卡片与预览",
        "desc": "文件类型、正文、图片与悬浮预览"
      },
      "navigation": {
        "name": "导航栏",
        "desc": "分区显示、条目数量与隐藏规则"
      },
      "opening-dragging": {
        "name": "打开与插入",
        "desc": "点击打开、链接定位与编辑器插入"
      },
      "notes-templates": {
        "name": "新建与模板",
        "desc": "新建内容、保存位置与模板文件夹"
      },
      "tasks": { name: "任务", desc: "任务卡片、自动日期与编辑器增强" },
      "quick-input": {
        "name": "快速输入",
        "desc": "保存规则、输入字段、窗口与快捷键"
      },
      "default-icons": {
        "name": "默认图标",
        "desc": "导航条目与各类文件卡片的图标"
      }
    },
    groups: {
      "text": "文字与间距",
      "style": "卡片样式",
      "content": "显示内容",
      "references": "引用与搜索",
      "images": "图片",
      "hover": "悬浮预览",
      "sections": "分区显示",
      "entries": "条目显示",
      "opening": "点击打开",
      "dragging": "内容插入",
      "newNotes": "新建笔记",
      "templateFiles": "模板文件",
      "automatic": "自动日期", "copy": "复制任务", "duplicates": "同名笔记",
      "saving": "新建草稿",
      "fields": "输入字段",
      "window": "窗口外观",
      "shortcut": "快捷键",
      "tasks": "编辑器增强", "taskDisplay": "任务卡片", "taskColors": "日期颜色", "viewColors": "视图切换器"
    },
    viewModePreview: "切换器预览",
    viewModePreviewDesc: "点击圆点预览对应视图的颜色，不会切换当前视图。",
    taskColorNames: { created: "创建日期颜色", done: "完成日期颜色", due: "截止日期颜色", overdue: "逾期颜色" },
    taskColorsDesc: "选择主题颜色，同时应用于任务卡片和编辑器日期按钮。",
    back: "返回",
    fileVisibilityName: "显示文件类型",
    deviceOnly: "仅此设备",
    mobileHeadingName: "按章节插入或复制",
    mobileHeadingDesc: "在卡片菜单中选择 Markdown 笔记的标题，插入或复制对应章节。",
    mobileCardsDesc: "文件类型、正文、图片与搜索片段",
    mobileInputDesc: "草稿、保存规则、输入字段与外观",
    zeroPreview: "正文已隐藏。在“图片显示位置”中选择“关闭”可仅看标题，选择“标题下方内联图片”可浏览画廊。",
    templateDestination: path => `默认模板的保存位置：${path}`,
    fileVisibilityDesc: { documents: "显示 Markdown、Base、Canvas 和 Excalidraw 文件。", supported: "显示笔记、画布、PDF、图片、音视频及插件支持的文件。更改插件后请刷新。", all: "显示仓库中的所有文件，部分文件可能由外部应用打开。" },
    fileVisibilityOptions: { documents: "仅笔记与画布", supported: "Obsidian 支持的文件", all: "所有文件" },
    behaviorHeading: "行为",
    appearanceHeading: "外观",
    defaultCardOpenBehaviorName: "卡片默认打开方式",
    defaultCardOpenBehaviorDesc: "选择点击卡片时的打开方式。仍可从卡片菜单选择其他方式。",
    locateLinkCardOnOpenName: "打开链接卡片时定位到引用处",
    locateLinkCardOnOpenDesc: "打开反链或出链卡片时跳到预览中的链接位置，可能影响光标位置的恢复。",
    dragInsertActionName: "拖拽插入方式",
    dragInsertActionDesc: "选择将卡片拖入 Markdown 编辑器时的处理方式。",
    enableHeadingDragInsertName: "启用章节拖拽插入",
    enableHeadingDragInsertDesc: "拖入 Markdown 卡片时选择标题章节，沿用当前拖拽插入方式，并保留整篇笔记入口。",
    newNoteTemplateName: "新建笔记内容",
    boxNewNoteFolderName: "卡片盒新建笔记保存位置",
    boxNewNoteFolderDesc: "从卡片盒新建的笔记保存在此文件夹，并手动加入该卡片盒。默认为仓库根目录；留空或填写 / 使用根目录。",
    newNoteTemplateDesc: "选择工具栏“创建笔记”生成的笔记内容：带一个空的 tags 属性，或完全空白。",
    cardCornerRadiusName: "卡片圆角",
    cardCornerRadiusDesc: "调整面板中每张卡片边框的方正或圆润程度。",
    uiFontSizeName: "字体大小",
    uiFontSizeDesc: "以 Obsidian 界面字号为基准，缩放卡片、工具栏和导航栏中的文字。",
    uiDensityName: "紧凑程度",
    uiDensityDesc: "调整卡片之间与卡片内部的间距，以及导航行和搜索框的高度。",
    cardStyleName: "卡片样式",
    cardStyleDesc: "选择卡片的外框：默认卡片、极简边框、以分隔线区分的列表、扁平色块，或左侧强调条。",
    cardImageModeName: "图片显示位置",
    cardImageModeDesc: "显示图片文件和笔记正文中的第一张受支持的本地图片。",
    cardImageFitName: "图片显示方式",
    cardImageFitDesc: "完整显示图片，或裁切铺满图片区域。",
    imageOff: "关闭", imageRight: "右侧缩略图", imageInline: "标题下方内联图片",
    imageContain: "完整显示", imageCover: "裁切铺满",
    skipLeadingTagsName: "跳过顶部标签",
    skipLeadingTagsDesc: "卡片预览跳过笔记开头仅包含标签的行，为正文留出更多空间。",
    previewLinesName: "正文预览行数",
    backlinkSnippetCountName: "反链引用片段数",
    backlinkSnippetCountDesc: "默认显示 1、2、3 条或全部引用上下文，可在每张卡片中展开其余引用。",
    allReferenceSnippets: "全部",
    searchPreviewSnippetCountName: "搜索命中片段数",
    searchPreviewSnippetCountDesc: "搜索时默认显示多少个正文命中片段，每个片段占两行，可在每张卡片中展开其余命中片段。",
    hoverPreviewWidthName: "预览宽度",
    hoverPreviewHeightName: "预览高度",
    hoverPreviewDimensionDesc: (min, max, defaultValue) =>
      `尺寸单位为像素（${min}–${max}，默认 ${defaultValue}）。适用于从卡片打开的页面预览，会随窗口大小收缩。需启用核心插件“页面预览”。`,
    previewLinesDesc: (min, max) => `显示 ${min}–${max} 行正文。设为 0 时隐藏正文，图片仍按下方设置显示。`,
    showNavItemCountsName: "显示条目数量",
    showNavItemCountsDesc:
      "在导航栏中显示每个文件夹和标签包含的卡片数量。文件夹计数会跟随“包含子文件夹”开关变化，标签计数包含其子标签。",
    enhancedTaskEditingName: "增强任务编辑",
    enhancedTaskEditingDesc: "在实时预览中用行末按钮管理创建、完成和截止日期。已开启的自动日期规则也将在编辑器中生效。",
    autoCreatedDateName: "自动添加创建日期",
    autoCreatedDateDesc: "用插件命令新建或转换任务时，将今天的创建日期写入笔记。用回车或复选框新建任务时，需同时开启增强任务编辑。",
    autoDoneDateName: "自动添加完成日期",
    autoDoneDateDesc: "在卡片中勾选任务时，将今天的完成日期写入笔记，已有日期会保留。取消勾选会移除日期。在编辑器中需同时开启增强任务编辑。",
    taskDateButtonsName: "任务日期按钮",
    taskDateButtonsDesc: "紧凑：未设置的日期仅在当前行或悬停时显示。完整：始终显示全部三个按钮。",
    taskDateButtonsOptions: { compact: "紧凑", full: "完整" },
    taskDateButtonStyleName: "任务日期按钮样式",
    taskDateButtonStyleDesc: "标签：与任务卡片上的日期标签一致，隐藏任务日期文本时直接显示日期。圆点：每个日期一个小圆点。两种样式均使用下方设置的日期颜色。",
    taskDateButtonStyleOptions: { chips: "标签", dots: "圆点" },
    taskDateHideSourceName: "隐藏任务日期文本",
    taskDateHideSourceDesc: "在实时预览中隐藏任务日期文本，只通过行末的日期按钮显示日期。正在编辑的行仍显示文本，笔记原文不受影响。",
    taskCompletedStyleName: "已完成任务效果",
    taskCompletedStyleDesc: "选择任务卡片中已完成任务的文字效果。",
    taskCompletedStyles: { none: "无样式", strikethrough: "删除线", muted: "字体变淡" },
    taskCardShowFileName: "显示所属笔记",
    taskCardShowFileDesc: "在任务卡片底部显示任务所在的笔记。子任务进度始终显示。",
  },
  ru: {
    pages: {
      "appearance": { name: "Внешний вид", desc: "Шрифты, отступы, стили и цвета карточек" },
      "cards-preview": { name: "Карточки и предпросмотр", desc: "Типы файлов, краткое содержимое, изображения и предпросмотр при наведении" },
      "navigation": { name: "Навигация", desc: "Разделы, счётчики и скрытые пункты" },
      "opening-dragging": { name: "Открытие и вставка", desc: "Открытие карточек, переход по ссылкам и вставка в редактор" },
      "notes-templates": { name: "Новые заметки и шаблоны", desc: "Начальное содержимое, папки назначения и хранение шаблонов" },
      "tasks": { name: "Задачи", desc: "Карточки задач, редактирование и цвета дат" },
      "quick-input": { name: "Быстрый ввод", desc: "Правила сохранения, поля ввода, окно и сочетание клавиш" },
      "default-icons": { name: "Значки по умолчанию", desc: "Значки пунктов навигации и карточек файлов" }
    },
    groups: {
      "text": "Текст и отступы",
      "style": "Стиль карточек",
      "content": "Отображаемое содержимое",
      "references": "Ссылки и поиск",
      "images": "Изображения",
      "hover": "Предпросмотр при наведении",
      "sections": "Видимые разделы",
      "entries": "Пункты навигации",
      "opening": "Открытие карточек",
      "dragging": "Вставка содержимого",
      "newNotes": "Новые заметки",
      "templateFiles": "Файлы шаблонов",
      "automatic": "Автоматические даты", "copy": "Копирование задач", "duplicates": "Совпадение названий",
      "saving": "Новые черновики",
      "fields": "Поля ввода",
      "window": "Вид окна",
      "shortcut": "Сочетание клавиш",
      "tasks": "Расширения редактора", "taskDisplay": "Карточки задач", "taskColors": "Цвета дат", "viewColors": "Переключатель видов"
    },
    viewModePreview: "Предпросмотр переключателя",
    viewModePreviewDesc: "Нажмите на точку, чтобы увидеть цвет, не меняя текущий вид.",
    taskColorNames: { created: "Цвет даты создания", done: "Цвет даты выполнения", due: "Цвет срока", overdue: "Цвет просроченных" },
    taskColorsDesc: "Выберите цвет темы. Применяется к карточкам задач и кнопкам дат в редакторе.",
    back: "Назад",
    fileVisibilityName: "Показывать типы файлов",
    deviceOnly: "Только на этом устройстве",
    mobileHeadingName: "Вставка или копирование раздела",
    mobileHeadingDesc: "В меню карточки выберите заголовок Markdown для вставки или копирования раздела.",
    mobileCardsDesc: "Типы файлов, текст, изображения и результаты поиска",
    mobileInputDesc: "Черновики, сохранение, поля и внешний вид",
    zeroPreview: "Текст скрыт. Отключите изображения для показа одних заголовков или выберите «Под заголовком» для галереи.",
    templateDestination: path => `Папка шаблона по умолчанию · ${path}`,
    fileVisibilityDesc: { documents: "Показывать файлы Markdown, Base, Canvas и Excalidraw.", supported: "Также показывать PDF, изображения, аудио, видео и форматы плагинов. После изменения плагинов обновите список.", all: "Показывать все файлы хранилища. Часть файлов открывается во внешних приложениях." },
    fileVisibilityOptions: { documents: "Заметки и холсты", supported: "Поддерживаемые Obsidian", all: "Все файлы" },
    behaviorHeading: "Поведение",
    appearanceHeading: "Внешний вид",
    defaultCardOpenBehaviorName: "Как открывать карточку",
    defaultCardOpenBehaviorDesc: "Что происходит при щелчке по карточке. Действия из контекстного меню доступны отдельно.",
    locateLinkCardOnOpenName: "Переходить к месту ссылки при открытии карточки",
    locateLinkCardOnOpenDesc: "Перейти к ссылке из предпросмотра обратной или исходящей ссылки. Сохранённая позиция курсора может измениться.",
    dragInsertActionName: "Что вставлять при перетаскивании",
    dragInsertActionDesc: "Что происходит, когда карточку перетаскивают в редактор Markdown.",
    enableHeadingDragInsertName: "Вставка разделов перетаскиванием",
    enableHeadingDragInsertDesc: "При перетаскивании карточки Markdown можно выбрать раздел по заголовку. Используется выбранный способ вставки; вставить всю заметку по-прежнему можно.",
    newNoteTemplateName: "Содержимое новой заметки",
    boxNewNoteFolderName: "Папка для новых заметок из колод",
    boxNewNoteFolderDesc: "Заметки, созданные из колоды, сохраняются сюда и добавляются в эту колоду вручную. По умолчанию — «Все заметки». Для этого оставьте поле пустым или введите /.",
    newNoteTemplateDesc: "Что кнопка создания на панели записывает в новую заметку: пустое свойство tags или ничего.",
    cardCornerRadiusName: "Скругление углов карточек",
    cardCornerRadiusDesc: "Насколько скруглены края карточек на панели.",
    uiFontSizeName: "Размер шрифта",
    uiFontSizeDesc: "Масштаб текста в карточках, панели инструментов и навигации относительно шрифта интерфейса Obsidian.",
    uiDensityName: "Плотность",
    uiDensityDesc: "Отступы между карточками и внутри них, высота строк навигации и поля поиска.",
    cardStyleName: "Стиль карточек",
    cardStyleDesc: "Оформление карточки: обычное, тонкий контур, строки списка с разделителями, плоские цветные блоки или полоса слева.",
    cardImageModeName: "Изображения на карточках",
    cardImageModeDesc: "Показывать файлы изображений и первое поддерживаемое локальное изображение заметки.",
    cardImageFitName: "Подгонка изображения",
    cardImageFitDesc: "Показывать изображение целиком или обрезать по размеру области.",
    imageOff: "Выключено", imageRight: "Миниатюра справа", imageInline: "Под заголовком",
    imageContain: "Показывать целиком", imageCover: "Заполнить с обрезкой",
    skipLeadingTagsName: "Пропускать теги в начале",
    skipLeadingTagsDesc: "Не показывать в предпросмотре строки из одних тегов в начале заметки, чтобы осталось больше места для текста.",
    previewLinesName: "Строк предпросмотра",
    backlinkSnippetCountName: "Фрагментов обратных ссылок по умолчанию",
    backlinkSnippetCountDesc: "Показывать по умолчанию 1, 2, 3 или все фрагменты с упоминаниями. Остальные можно развернуть на карточке.",
    allReferenceSnippets: "Все",
    searchPreviewSnippetCountName: "Фрагментов с совпадениями на карточке",
    searchPreviewSnippetCountDesc: "Сколько найденных фрагментов текста показывать при поиске. Каждый занимает две строки. Остальные можно развернуть на карточке.",
    hoverPreviewWidthName: "Ширина предпросмотра при наведении",
    hoverPreviewHeightName: "Высота предпросмотра при наведении",
    hoverPreviewDimensionDesc: (min, max, defaultValue) =>
      `Размер в пикселях (${min}–${max}; по умолчанию ${defaultValue}). Для предпросмотра страниц из карточек; уменьшается под размер окна. Нужен основной плагин «Предпросмотр страницы».`,
    previewLinesDesc: (min, max) => `Число строк текста (${min}–${max}). При 0 текст скрыт, изображения зависят от настроек ниже.`,
    showNavItemCountsName: "Показывать счётчики в навигации",
    showNavItemCountsDesc: "Показывать, сколько карточек в каждой папке и теге. Счётчики папок учитывают переключатель вложенных папок, счётчики тегов включают вложенные теги.",
    enhancedTaskEditingName: "Расширенное редактирование задач",
    enhancedTaskEditingDesc: "Управляйте датами создания, выполнения и срока в живом предпросмотре. В редакторе также действуют включённые автоматические даты.",
    autoCreatedDateName: "Добавлять дату создания новым задачам",
    autoCreatedDateDesc: "Команда создания задачи записывает сегодняшнюю дату в заметку. Для других действий редактора включите расширенное редактирование задач.",
    autoDoneDateName: "Добавлять дату выполнения при отметке задачи",
    autoDoneDateDesc: "Отметка задачи на карточке добавляет дату выполнения, если её ещё нет. Снятие отметки удаляет дату. В редакторе требуется расширенное редактирование задач.",
    taskDateButtonsName: "Кнопки дат задач",
    taskDateButtonsDesc: "«Компактно» показывает незаданные даты только в строке под курсором или текущей. «Полностью» всегда показывает все три кнопки.",
    taskDateButtonsOptions: { compact: "Компактно", full: "Полностью" },
    taskDateButtonStyleName: "Стиль кнопок дат",
    taskDateButtonStyleDesc: "«Метки» выглядят как даты на карточках задач и показывают дату, когда её текст скрыт. «Точки» — по маленькой точке на дату. Цвета настраиваются ниже.",
    taskDateButtonStyleOptions: { chips: "Метки", dots: "Точки" },
    taskDateHideSourceName: "Скрывать текст дат в задачах",
    taskDateHideSourceDesc: "В режиме живого предпросмотра даты видны только на кнопках в конце строки. В редактируемой строке текст остаётся. Сама заметка не меняется.",
    taskCompletedStyleName: "Вид выполненных задач",
    taskCompletedStyleDesc: "Оформление текста выполненных задач на карточках.",
    taskCompletedStyles: { none: "Без стиля", strikethrough: "Зачёркнутый", muted: "Приглушённый" },
    taskCardShowFileName: "Показывать заметку-источник на карточках задач",
    taskCardShowFileDesc: "Показывать внизу карточки, из какой заметки задача. Прогресс подзадач отображается в любом случае.",
  },
};
