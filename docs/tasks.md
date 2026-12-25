# Tasks / 任务

Use the **Card view** / **Task view** switch next to the source title in the stream toolbar. The same switch is available on phones. Folders, card boxes, outgoing links and backlinks share one mode, remembered on this device. Switching sources keeps the current mode. Tasks may initially show their reading state.

Folders and linked-note sources share task sort and grouping. Each card box keeps its own task sort and grouping, defaulting to **Due date** / **Ascending** and **None**. Linked-note sources show all tasks in their associated Markdown notes, rather than only tasks near a link. Their tag and property browse filters stay paused.

The first time a folder or card box enters task view, the stream shows **Reading tasks...** until every Markdown file in that source has been checked. The list then appears all at once. Files with no checkbox tasks are skipped and not read. Later notes that join the same source are picked up without returning to that reading state. **No tasks here yet.** means the source has no tasks. **No tasks match the current search or filters.** means tag filters, property filters, or the task filter removed all of them.

## What a task card shows

Each card is one root checkbox task. Nested checkbox tasks appear under it as subtasks, and the footer counts them as completed/total, announced as **1 of 3 subtasks complete**. A card without subtasks has no footer unless **Show source note on task cards** is on. A list item that is not a checkbox is omitted. A checkbox nested under a plain bullet stays under the nearest checkbox ancestor, or becomes its own card when there is no checkbox above it. Only Markdown files contribute tasks.

Only a lowercase `[x]` counts as complete. `[ ]`, `[X]`, `[-]`, `[/]`, and other custom statuses count as incomplete. The list marker may be `-`, `*`, `+`, or a number, including inside a blockquote. Checking an incomplete task on a card writes `[x]`. Unchecking writes `[ ]`. Each checkbox controls its own line.

The card text is plain. Inline Markdown markers are removed, and a link shows its visible label. Dates and a trailing block id (`^block-id`) are left in the note and omitted from the text. **Show source note on task cards**, off by default, adds the note's name at the bottom of each card; clicking it opens the note. This setting is stored on each device. Clicking the task text, or pressing Enter or Space on it, opens that line. Ctrl/Cmd-click or middle-click opens a new tab, and so do **Open task** and **Open task in new tab** in the context menu. **Copy task text** copies the plain text and reports **Task text copied.** or **Could not copy the task text.**

The cursor moves to the line only when that line still contains the text from the last read. If it does not, the note still opens and the cursor stays where the editor puts it.

## Sort, group, filter, pins, and bulk

**Sort & group** in task view uses task fields. **Sort by** offers **Due date**, **Created date**, **Completed date**, **File**, and **Task text**. **Order** is **Ascending** or **Descending**. The default is **Due date**, **Ascending**. Tasks with no date for the chosen field stay last in either order. Equal values keep file order, then line order.

**Group by** offers **None**, **File**, **Status**, **Tag**, **Wiki link**, **Due date**, **Created date**, and **Completed date**. **Status** splits into **Incomplete** and **Completed**. **Due date** uses **Overdue**, **Today**, **Tomorrow**, **This week**, **Later**, and **No due date**. Tomorrow stays its own group even when it falls in the next week. **This week** follows Obsidian’s first day of the week. **Created date** and **Completed date** use the same **Day**, **Week**, **Two weeks**, **Month**, **Year**, and **Relative periods** choices as card time grouping, including Monday weeks and the two-week periods anchored to 5 January 1970. Tasks without that date land in **No created date** or **No completed date**. Those two date groupings follow **Ascending** or **Descending** only when you are also sorting by the same date; every other grouping keeps its fixed order. **Collapse all** and **Expand all** apply once groups exist.

Tag and property filters still select files before tasks are listed. The search box placeholder becomes **Filter tasks**. It matches the task text, any nested subtask’s text, or the file title, as a case-insensitive substring, and highlights those spans. It does not query the full-text index, and an index that is still building does not block it or show the index status. Grouping stays in place while a filter is typed. Leaving task view keeps the text in the card box and treats it as an ordinary full-text search: a ready index runs that search, and an index that is not ready blocks a non-empty query the same way card search does.

Pins are not applied in task view, and task cards have no pin control. Saved pins are left as they are and apply again in card view. The task toolbar shows **Task status**, **Task dates**, **Copy results**, **Sort & group**, and **Search**, alongside source navigation. On phones and compact tablets, copy and sort/group are in **More actions**. Note creation, card box management, link controls and bulk actions return when switching to note cards. Entering task view leaves bulk mode. Active tag and property filter chips remain visible and removable because they still select source notes.

## Dates on a card

Each task row has three date chips: **Created date** (➕, a plus icon), **Completed date** (✅, a check icon), and **Due date** (📅, a calendar icon). An unset chip is a faint icon only. A set chip is filled and shows a short date, with the year when it is not this year. By default, dates use blue for created, green for completed, yellow for due, and red for an overdue open task. In **Settings → Card Workspace → Tasks → Date colors**, each of these four colors can independently use red, orange, yellow, green, cyan, blue, purple or pink. These theme colors adapt to light and dark themes, and also apply to editor chips and dots. A completed task keeps its green completion date; its other dates fade. The date buttons in the editor use the same icons and colours. Every chip stays visible on desktop, phone and tablet, including unset subtask dates. Each task has a left-aligned date row below its text, following that task’s indentation; long date rows wrap within the card.

Click a chip to edit it. The picker is a month calendar with **Previous month**, **Next month**, **Today**, **Tomorrow**, **Next Monday**, and **Clear**. **Next Monday** is the Monday after today, so a Monday itself resolves seven days ahead. **Clear** is unavailable when the date is unset. Click outside or press Escape to close without saving. Clicking the same chip again closes the picker. Phones open it as a bottom sheet; other devices open a popover beside the chip. A failed save keeps the picker open and shows **Could not save the date. Try again.**

The write looks for the line that was indexed. If that line number now holds different text, the same line text is used when it occurs exactly once. If the text is gone, or it occurs more than once, the card reports **This task changed in the note. The list is refreshing.** A line that is no longer a checkbox reports **This line is no longer a task.** A missing note reports **The note for this task no longer exists.** Any other failure reports **Could not update the task.**

Checking a task card follows **Add completion date when checking off tasks**. When that setting is on, checking a task with no completion date writes today’s ✅ date, and unchecking removes the completion dates on that line. The setting row stays visible when **Enhanced task editing** is off, because task cards use it either way. It starts off.

## Editing tasks in a note

Task editing settings are in **Settings → Card Workspace → Tasks**. **Add created date to new tasks** and **Add completion date when checking off tasks** stay visible either way. **Task date buttons**, **Task date button style**, and **Hide task date text** appear only while **Enhanced task editing** is on. **Show source note on task cards** is under **Task cards** and works independently.

**Insert task or convert lines to tasks** is an editor command. Run it from the command palette, assign a hotkey, or insert it through Obsidian’s core Slash commands plugin. It converts the cursor line, or every line touched by the selection, in one undo step. A selection that ends at the start of a line does not include that line. A blank line becomes `- [ ] `, with the cursor after the checkbox. An existing list marker gains a checkbox. Other text is prefixed with `- [ ] `, after any indent or blockquote. Headings, code fences, table rows, horizontal rules, and lines that are already tasks are left alone.

**Add created date to new tasks** makes that command append today’s created date (➕) when it creates or converts a task that does not already have one. The cursor stays before the date. The command remains available when **Enhanced task editing** is off.

While **Enhanced task editing** is also on, tasks created by other editor actions get the same date: pressing Enter in a task list, typing a checkbox such as `- [ ]`, or running a checkbox command. The date is appended immediately in the same undo step as creating the checkbox, even for an empty task. Your typing stays before the date, and Enter on an automatically dated empty task still ends the list. Only lines that became tasks at the caret count. Tasks that already existed, tasks moved or rejoined from existing lines, and lines in frontmatter, fenced code, or display math are left alone. Undo, redo, paste, a drop into the editor, a remote or sync change, a change that is not added to editor history, and a change touching more than 20 lines do not create a dated task. If the note is switched in the same tab while the caret is still on the new task, that task keeps no date.

**Enhanced task editing**, **Add created date to new tasks** and **Add completion date when checking off tasks** are off by default. Saved choices are preserved. Task streams suggest disabled options below the toolbar for both new and existing users. Close the tip for this visit, or choose **Don’t show again** to hide it for this vault on this device. Enabling all three options also hides the tip.

新用户默认关闭“增强任务编辑”、“自动添加创建日期”和“自动添加完成日期”，已有设置会保留。只要有未开启的选项，任务视图的工具栏下方就会提示前往**设置 → Card Workspace → 任务**。点击 × 仅关闭本次提示，选择**不再提示**会在当前设备的这个仓库中永久隐藏提示。三项全部开启后提示自动消失。

**Enhanced task editing** adds date controls. In Live Preview it adds **Task dates** buttons at the end of each task line for **Created date**, **Completed date**, and **Due date**. Source mode and reading view keep the Markdown text and do not show the buttons. **Task date buttons** chooses **Compact** or **Full**. **Compact** shows an unset date only on the hovered line, the line with the caret, or a focused button. **Full** always shows all three. **Task date button style** chooses **Chips** (the default) or **Dots**. **Chips** look like the task-card chips. While **Hide task date text** is on they also show the short date, except on the line being edited, which shows the date text itself. **Dots** keep one small dot per date: outlined when unset and filled when set, in the same colours as the chips. A due date before today is marked overdue while the task is open, and a due date of today is marked due today. The buttons use the same calendar, including the phone bottom sheet. They are not drawn inside frontmatter, fenced code, or `$$` display math.

**Add completion date when checking off tasks** is off by default. In the editor it also requires enhanced task editing. Checking a task in the editor adds today’s completion date (✅) in the same undo step, and unchecking removes the completion dates on that line. A line that already has a completion date, including one written by the Tasks plugin, is left as it is, so the two plugins do not stack a second ✅ date for the same check. The editor does not add or remove a completion date for undo, redo, paste, a drop into the editor, a remote or sync change, a change that is not added to editor history, a change that touches more than 20 lines or inserts or removes a line break, or a click that changes more than the status character. Typing or deleting the status is still recognized. Date buttons do not themselves trigger another completion-date edit.

**Hide task date text** is off by default. In Live Preview it hides valid task dates, together with the space before them, so the date buttons at the end of the line are the only place the dates show; a button's tooltip gives its date. The line that holds the caret or a selection still shows the date text, so it can be edited directly. Invalid dates stay visible. The underlying Markdown is unchanged.

## How dates are stored

Dates use the Obsidian Tasks emoji syntax and stay in the Markdown line:

```markdown
- [ ] Write the notes ➕ 2026-11-14 📅 2026-11-20
- [x] Ship the build ✅ 2026-11-14
  - [ ] Nested subtask
- [-] Cancelled, counted as incomplete
```

A created date is ➕, a completion date is ✅, and a due date is written as 📅. A due date written as 📆 or 🗓 is still read as due, and editing it rewrites that token as 📅. The date is `YYYY-MM-DD`. The first valid date of each kind is the one the card and the buttons use. Other Tasks fields, such as priority, recurrence, start, and scheduled, stay in the task text and are not separate chips. Disabling Card Workspace leaves every character in the note. The task stream, the command, the buttons, and the automatic completion date stop with the plugin.

## Limits

Checkbox tasks inside frontmatter, fenced code, or display math do not get Live Preview buttons. Parent and child checkboxes stay independent. A physical phone or tablet still needs its own check for navigation mode switching, the bottom-sheet calendar, touch chips, and Live Preview buttons. A resized desktop window does not stand in for that.

## Filter and copy task results / 筛选与复制任务

**Task status** selects All, Incomplete or Completed immediately. **Task dates** opens a draft form (a bottom sheet on phones): choose Created, Completed or Due date, then a calendar week, reporting period or custom inclusive date range and press Apply. Start and end date buttons use the same calendar as task-card dates, but selecting a boundary only updates the draft. Escape first closes an open calendar. Cancel, Escape with no calendar open, and clicking outside the form discard the draft. The active chips reopen or remove individual conditions; Clear task filters leaves text, tag and property filters intact. Conditions belong to one view, survive source and mode switches, and reset when that view closes. Other views remain independent.

Status and dates apply to each task independently. Unmatched rows disappear; matching descendants attach to the closest retained ancestor or become independent cards. Promoted cards sort and group using their own fields. Missing dates do not match a date range; note timestamps are never substituted. Text filtering runs against the retained task tree. Subtask progress and task-group totals count retained tasks.

Calendar weeks follow Obsidian's first day of the week. Reporting periods use a deadline weekday configured inside the date form, initially Thursday. Thursday deadlines mean Friday through Thursday, including both days. Current period contains today, so its end may be in the future; Previous period is the preceding seven days. Relative ranges advance at local midnight and after waking; custom ranges stay fixed. Changing the saved weekday does not change another view's already applied filter.

The task menu copies that task with its matching descendants. The copy button beside a group heading copies the complete group; the toolbar's Copy results action copies all groups (under More on compact devices). Both ordinary and sticky group headings support copying. Collapse and scrolling never reduce copied results. Group and task order are preserved. Plain text uses one task per line; unordered lists use `- `; task lists use the original checkbox character. Children use two-space indentation and groups are separated by a blank line. No source-note information is added.

**Settings → Card Workspace → Tasks → Copy tasks → Preserve original task information** defaults off and applies to all three formats. Off copies readable task descriptions without task dates or inline Markdown. On preserves inline Markdown and dates; trailing block IDs are always removed, and list prefixes are rebuilt for the chosen format. Clipboard failure opens selectable text for manual copying. All formats use text-only clipboard data; formatting in email and Word depends on the receiving application.

**任务状态**单选后立即生效；**任务日期**在浮层中配置，手机使用底部面板。选择创建、完成或截止日期，以及自然周、汇报周期或自定义起止日期后点击“应用”。起止日期均包含；取消、Esc 或点击外部会放弃草稿。条件标签可修改或移除，清除任务筛选不影响文字、标签和属性筛选。每个视图独立保存临时条件，切换来源和模式时沿用，关闭后重置。

筛选逐条作用于父子任务；不匹配节点隐藏，匹配后代向最近保留的祖先收拢，没有匹配祖先时提升为独立卡片。缺少对应日期的任务不匹配，笔记时间不作为替代。默认周四汇报截止对应周五至周四的七天，相邻周期不重叠；实际起止日期始终显示。

单任务复制包含匹配子任务；组标题右侧的“更多”和右键标题栏共用菜单，可选择不同格式复制整组；工具栏可复制所有结果。折叠和虚拟滚动不会减少复制范围，排序、分组及缩进保留。三种格式为普通文本、无序列表、任务列表，只写入文本剪贴板，不附来源信息。“保留任务原文信息”默认关闭，开启后所有格式保留行内 Markdown 和日期，但始终移除块 ID。

Acceptance on real devices: check the status menu, date sheet with the keyboard open, draft cancellation, chip removal and the group More/context menu. With all groups collapsed, verify Copy results equals the expanded output. Paste all formats into email and Word, including non-ASCII text and nested tasks; verify manual copying when clipboard permission is denied. Test two independently filtered views and verify the reporting period advances after crossing midnight or waking on another day.

Task group headers have a **More group actions** button to the right of the count. Clicking it, right-clicking anywhere on the group header, or pressing the context-menu key (Shift+F10) on its buttons opens the same group menu. It currently offers the three copy formats for that group, including tasks hidden by group collapse. The menu is also available on sticky group headers.


### Inline tag and wiki-link groups / 任务行标签与链接分组

Task grouping supports the tags and `[[wiki links]]` on each root task's own line.
A task with multiple values appears once in each matching group; its subtasks stay attached.
Link aliases and heading/block references share the destination note group. Tasks without a value appear last.
Copying all groups preserves each group's complete contents, including repeated tasks.

任务可按当前任务行中的标签或链接分组，多值任务会出现在各个所属组，子任务保留在父卡片内。
链接别名、标题和块引用归入目标笔记所在组；无标签或链接的任务排在最后。复制全部保留各组的完整内容。

With enhanced editing and automatic creation dates enabled, new checkboxes receive their created date immediately, even when empty. The caret remains before the date;
Enter on an automatically dated empty task still exits the list. Existing tasks and pasted tasks are not backfilled.

同时开启增强任务编辑和自动添加创建日期后，复选框出现时立即添加创建日期，空任务也适用，无需回车；光标留在日期之前，自动加日期的空任务仍可回车退出列表。
已有任务和粘贴任务不会补写日期。

The switch next to the source title indicates the current view, including on phones.
In Settings → Tasks, completed-task text can use no style (default), strikethrough, or muted colour.
The default due colour is yellow; saved colour choices are preserved.

在卡片流顶部、来源标题旁，用「卡片视图／任务视图」开关切换。手机也在这里切换，当前视图在开关上高亮。设置 → 任务中可选择完成效果：无样式（默认）、删除线或字体变淡。
截止日期默认黄色，已有颜色设置保持不变。
