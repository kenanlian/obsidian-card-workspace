# 查询视图 / Query view

## 编辑查询

在卡片流顶部悬停或点击当前视图图标，选择**查询视图**。手机和平板轻点图标即可。这里显示条件编辑器和实时匹配文件数。计数发生在全文搜索和任务筛选之前，一篇含有多个任务的笔记只计一次。切换到**卡片视图**或**任务视图**查看结果，三个视图共用文件条件。切换来源时保留当前视图。

点击「添加条件」，在第一栏选择标签、文件夹，或输入属性名搜索。选择运算符后填写比较值。输入时可用方向键选择建议，按 Enter 确认，按 Esc 收起。点击值左侧的类型图标可切换文本、数字或布尔值。文件夹旁的树形图标控制是否包含子文件夹。

从导航中选择文件夹、标签或属性值开始。按住 Ctrl/Cmd 点击标签或属性值，或选择「添加到筛选」，要求文件同时满足新增条件和原查询。可撤销或重做编辑，也可选择「另存为卡片盒」。

例如，要查找项目中待跟进的笔记，建立一个「满足以下所有条件」组，加入以下三项。

1. 位于 `项目` 文件夹内，包含子文件夹。
2. 嵌套「满足以下任一条件」组，包含标签 `#跟进` 或属性 `状态` 等于 `待回复`。
3. 嵌套「不满足以下任何条件」组，排除带 `#归档` 或 `#取消` 的笔记。任一排除条件命中就会移除该笔记。

文件夹条件可选范围内或范围外。标签可检查有无指定标签或标签列表是否为空。属性可检查字段有无、值是否为空、等于或不等于，以及是否匹配任一、全部或零个所选值。文本、数字和布尔值分别匹配。文本还支持包含、不包含、前缀和后缀，数字支持大小比较，日期支持指定日期、之前或之后（可含当天）、昨天、今天、明天、最近或未来 N 天。两个 N 天范围都包含今天。

## 卡片盒与双链

卡片盒有两组可编辑条件。**卡片盒规则**自动保存，影响所有打开这个盒子的卡片流。规则为空时只保留手动加入的成员。保存失败时可重试。

**临时筛选**作用于规则匹配、手动加入和排除处理后的成员，因此也能隐藏手动加入的文件。导航添加的筛选只修改临时条件。切换来源会清空临时筛选。需要长期保留时，选择「合并到规则」，将临时筛选与原规则按「满足以下所有条件」合并。

双链来源显示参考笔记、出链或反链方向和文件数，暂停文件筛选。桌面端可在流标题菜单选择「新建卡片流并关联」，让一个流编辑查询，另一个流显示结果。选择「解除关联」后可独立浏览。[桌面多卡片流说明](multi-card-stream.md)

## Edit a query

Hover over or tap the current view icon in the stream toolbar and choose **Query view**. The editor shows a live count of matching files before full-text search and task filters. A note with several tasks counts once. Switch to **Card view** or **Task view** to see results. All three views share file conditions, and navigating to another source keeps the current view.

Choose **Add condition**, then pick a tag or folder field or search for a property by name. Choose an operator and enter a value. Use the arrow keys and Enter to pick a suggestion, or Escape to dismiss the list. The icon beside a value switches its type. The folder tree icon toggles subfolders.

Start with a folder, tag or property value in navigation. Ctrl/Cmd-click a tag or property value, or choose **Add to filter**, to require both the existing query and the new condition. Undo or redo edits as needed. Choose **Save as card box** to reuse the query.

For example, to find project notes that need follow-up, create a **All of the following are true** group with three entries.

1. Include the `Projects` folder and its subfolders.
2. Nest a **Any of the following are true** group matching the tag `#follow-up` or the property `status` equal to `waiting`.
3. Nest a **None of the following are true** group containing `#archived` and `#cancelled`. Either tag excludes the note.

Folder conditions can include or exclude a location. Check for a particular tag, its absence, or an empty or populated tag list. Properties support presence, absence, empty or populated values, equality, inequality and matching any, all or none of a set. Text, numbers and booleans are distinct. Text supports contains, excludes, starts with and ends with. Numbers support ordered comparisons. Dates support an exact day, before or after with optional inclusion of the boundary, yesterday, today, tomorrow and the last or next N days. Both N-day ranges include today.

## Card boxes and linked notes

Each box has two editable groups. **Card box rules** save automatically and affect every stream showing that box. Empty rules leave only manual members. Retry if saving fails.

**Temporary filters** narrow the membership after rules, manual additions and exclusions have been applied. They can hide manually added files. Navigation filters edit this section only. Switching sources clears it. To make a filter permanent, choose **Merge into rules** to combine it with the saved rules using AND.

For linked notes, the editor shows the reference note, direction and file count while file filters are paused. On desktop, [link streams in one pane](multi-card-stream.md) to edit a query in one stream and see the results alongside it.
