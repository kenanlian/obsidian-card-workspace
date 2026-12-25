/** Labels shared by the desktop stream surface and its host menus. */
export interface StreamUiStrings {
  moveAt: string; sides: Record<"left" | "right" | "top" | "bottom", string>;
  dragStream: string;
  switcher: string;
  create: string;
  link: string;
  unlink: string;
  linked: string;
  reopen: string;
  current: string;
  collapsed: string;
  expand: string;
  pending: string;
  maximize: string;
  restore: string;
  collapse: string;
  duplicate: string;
  rename: string;
  close: string;
  moveToPane: string;
  copyToPane: string;
  moveLeft: string;
  moveRight: string;
  toggleNavigation: string;
  resize: string;
  resizeHelp: string;
  empty: string;
  unsupported: string;
  recovery: string;
}
const EN: StreamUiStrings = {
  moveAt: "Move stream to…", sides: {left:"Left",right:"Right",top:"Above",bottom:"Below"},
  dragStream: "Drag to move stream", switcher: "Card streams", create: "New card stream", reopen: "Reopen closed stream", current: "Current target",
  link: "New linked card stream", unlink: "Unlink stream", linked: "Linked streams",
  collapsed: "Collapsed", expand: "Expand stream", pending: "Loading…",
  maximize: "Maximize stream", restore: "Restore streams", collapse: "Collapse stream", duplicate: "Duplicate stream",
  rename: "Rename stream", close: "Close stream", moveToPane: "Move to a new pane", copyToPane: "Copy to a new pane",
  moveLeft: "Move left", moveRight: "Move right",
  toggleNavigation: "Toggle source navigation", resize: "Resize stream", resizeHelp: "Use arrow keys to resize; hold Shift for larger steps.",
  empty: "Create a stream to start browsing cards.", unsupported: "This saved workspace was created by a newer version.", recovery: "Open a recovery stream",
};
const ZH: StreamUiStrings = {
  moveAt: "移动到…", sides: {left:"左侧",right:"右侧",top:"上方",bottom:"下方"},
  dragStream: "拖动以移动卡片流", switcher: "卡片流", create: "新建卡片流", reopen: "重新打开已关闭的卡片流", current: "当前目标",
  link: "新建卡片流并关联", unlink: "解除关联", linked: "已关联的卡片流",
  collapsed: "已折叠", expand: "展开卡片流", pending: "加载中…",
  maximize: "最大化卡片流", restore: "还原卡片流", collapse: "折叠卡片流", duplicate: "复制卡片流",
  rename: "重命名卡片流", close: "关闭卡片流", moveToPane: "移至新窗格", copyToPane: "复制到新窗格",
  moveLeft: "向左移", moveRight: "向右移",
  toggleNavigation: "切换来源导航", resize: "调整分屏大小", resizeHelp: "使用方向键调整大小；按住 Shift 可加大步长。",
  empty: "创建卡片流，开始浏览卡片。", unsupported: "此工作区由较新版本保存。", recovery: "打开恢复卡片流",
};
const RU: StreamUiStrings = {
  moveAt: "Переместить ленту…", sides: {left:"Влево",right:"Вправо",top:"Выше",bottom:"Ниже"},
  dragStream: "Перетащите, чтобы переместить ленту", switcher: "Ленты карточек", create: "Новая лента карточек", reopen: "Открыть закрытую ленту", current: "Текущая цель",
  link: "Новая связанная лента карточек", unlink: "Отвязать ленту", linked: "Связанные ленты карточек",
  collapsed: "Свёрнута", expand: "Развернуть ленту", pending: "Загрузка…",
  maximize: "Увеличить ленту", restore: "Восстановить ленты", collapse: "Свернуть ленту", duplicate: "Дублировать ленту",
  rename: "Переименовать ленту", close: "Закрыть ленту", moveToPane: "Переместить в новую панель", copyToPane: "Копировать в новую панель",
  moveLeft: "Сдвинуть влево", moveRight: "Сдвинуть вправо",
  toggleNavigation: "Показать или скрыть навигацию", resize: "Изменить размер ленты", resizeHelp: "Меняйте размер клавишами со стрелками; с Shift шаг больше.",
  empty: "Создайте ленту, чтобы просматривать карточки.", unsupported: "Это рабочее пространство сохранено более новой версией.", recovery: "Открыть ленту восстановления",
};
export function getStreamUiStrings(language: string): StreamUiStrings {
  const code = language.toLowerCase();
  if (code.startsWith("zh")) return ZH;
  return code.startsWith("ru") ? RU : EN;
}
