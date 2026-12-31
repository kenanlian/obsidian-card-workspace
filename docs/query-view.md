# 查询视图 / Query view

## 编辑查询

卡片流顶部的胶囊从左到右依次是卡片、任务和查询。当前视图显示图标，其他两个显示圆点。点击最右侧的按钮即可进入**查询视图**。这里显示条件编辑器和实时匹配文件数。计数发生在全文搜索和任务筛选之前，一篇含有多个任务的笔记只计一次。切换到**卡片视图**或**任务视图**查看结果，三个视图共用文件条件。切换来源时保留当前视图。

在插件设置的「界面外观 → 视图切换器」中，可以为三个视图分别选择主题色。修改后，预览和所有已打开的卡片流会同步更新。点击预览中的圆点可以查看其他配色，不会切换实际视图。

点击「添加条件」，在第一栏选择标签、文件夹，或输入属性名搜索。选择运算符后填写比较值。输入时可用方向键选择建议，按 Enter 确认，按 Esc 收起。选择属性后，运算符和输入控件会随属性类型切换。文件夹旁的树形图标控制是否包含子文件夹。

已填好的条件默认显示为摘要。点击字段、运算符或值可直接编辑对应部分。点击勾号或切换到另一条条件会收起已填好的条件，未填完的草稿保持展开。要同时修改多条条件，点击匹配数旁的「全部展开编辑」，再次点击可返回摘要。编辑时通过「…」复制或删除条件。

条件组用缩进和竖线表示层级，标题中的数字包含下级组的条件。点击箭头折叠后仍可看到组名、逻辑和数量。空组内可以直接添加条件，已有内容的子组通过组标题的「…」添加条件或子组，也可以在这里命名、复制或删除整组。

从导航中选择文件夹、标签或属性值开始。按住 Ctrl/Cmd 点击标签或属性值，或选择「添加到筛选」，要求文件同时满足新增条件和原查询。可撤销或重做编辑，也可选择「另存为卡片盒」。

例如，要查找项目中待跟进的笔记，建立一个「全部满足」组，加入以下三项。

1. 位于 `项目` 文件夹内，包含子文件夹。
2. 嵌套「满足任一」组，包含标签 `#跟进` 或属性 `状态` 等于 `待回复`。
3. 嵌套「排除任一」组，排除带 `#归档` 或 `#取消` 的笔记。任一排除条件命中就会移除该笔记。

### 属性筛选

查询视图优先使用 Obsidian 为属性指定的类型。如果无法读取类型，就根据缓存中的值推断。没有足够信息时按文本处理。

| 属性类型 | 可用条件 |
| --- | --- |
| 文本 | 等于、不等于、包含文本、不包含文本、开头是、结尾是 |
| 列表 | 包含、不包含、包含任一、包含全部、均不包含。按完整列表项匹配，混合类型列表可为每项选择已有的值类型 |
| 数字 | 等于、不等于、大于、大于等于、小于、小于等于，支持负数和小数 |
| 复选框 | 等于或不等于「已勾选」「未勾选」 |
| 日期 | 指定日期或排除某天、早于、晚于、不早于、不晚于 |
| 日期和时间 | 比较日期和具体时刻，可精确到秒 |
| 标签属性 `tags` | 按列表项匹配笔记属性中的标签。要同时匹配正文标签和子标签，选择第一栏的「标签」 |

日期和日期时间都可选昨天、今天、明天、最近 N 天或未来 N 天。范围按本地日历计算，包含今天。文件夹条件可选位于或不位于指定范围，并可包含子文件夹。

所有属性均可检查存在、不存在、为空或非空。「为空」包括属性缺失，数字 `0` 和未勾选的复选框都是非空值。旧查询中仅匹配已有空字段的条件显示为「存在但为空」。如果旧条件的运算符与当前属性类型不符，编辑器会保留它，直到你改选其他运算符。

## 卡片盒与双链

卡片盒有两组可编辑条件。**卡片盒规则**自动保存，影响所有打开这个盒子的卡片流。规则为空时只保留手动加入的成员。保存失败时可重试。

**临时筛选**作用于规则匹配、手动加入和排除处理后的成员，因此也能隐藏手动加入的文件。导航添加的筛选只修改临时条件。切换来源会清空临时筛选。需要长期保留时，选择「合并到规则」，将临时筛选与原规则按「全部满足」合并。

双链来源显示参考笔记、出链或反链方向和文件数，暂停文件筛选。桌面端可在流标题菜单选择「新建卡片流并关联」，让一个流编辑查询，另一个流显示结果。选择「解除关联」后可独立浏览。[桌面多卡片流说明](multi-card-stream.md)

## Edit a query

The stream toolbar shows cards, tasks and queries from left to right. The active view shows an icon and the other two show dots. Select the rightmost button to open **Query view**. The editor shows a live count of matching files before full-text search and task filters. A note with several tasks counts once. Switch to **Card view** or **Task view** to see results. All three views share file conditions, and navigating to another source keeps the current view.

Under **Interface appearance → View switcher**, choose a theme color for each view. Changes appear immediately in the preview and all open streams. Select a dot in the preview to check another color without switching the active stream.

Choose **Add condition**, then pick a tag or folder field or search for a property by name. Choose an operator and enter a value. Use the arrow keys and Enter to pick a suggestion, or Escape to dismiss the list. The operators and input controls adapt to the selected property type. The folder tree icon toggles subfolders.

Completed conditions appear as summaries. Select a field, operator or value to edit it in place. Select the check mark or another condition to close a completed row. Unfinished drafts stay open. Use **Edit all conditions** beside the file count to work on multiple rows, and select it again to return to summaries. Use the row’s **…** menu while editing to duplicate or delete it.

Indentation and vertical lines show nested groups. Select the arrow to collapse a group and keep its name, logic and total condition count visible. Empty groups have buttons for adding conditions and groups. Once a nested group has content, use **…** in its header to add more conditions or groups, name it, duplicate it or delete it.

Start with a folder, tag or property value in navigation. Ctrl/Cmd-click a tag or property value, or choose **Add to filter**, to require both the existing query and the new condition. Undo or redo edits as needed. Choose **Save as card box** to reuse the query.

For example, to find project notes that need follow-up, create a **Match all** group with three entries.

1. Include the `Projects` folder and its subfolders.
2. Nest a **Match any** group matching the tag `#follow-up` or the property `status` equal to `waiting`.
3. Nest a **Match none** group containing `#archived` and `#cancelled`. Either tag excludes the note.

### Property filters

Query view uses the type assigned in Obsidian when available. Otherwise it infers a type from cached values and defaults to text if there is too little information.

| Property type | Conditions |
| --- | --- |
| Text | Equals, does not equal, contains, does not contain, starts with, ends with |
| List | Contains or excludes a whole item, or matches any, all or none of the selected items. Mixed lists let you choose among the observed item types |
| Number | Equal, unequal, greater, less, at least or at most. Negative numbers and decimals are supported |
| Checkbox | Equals or does not equal Checked or Unchecked |
| Date | On, not on, before, after, on or before, on or after |
| Date & time | Compare a date and a specific time down to the second |
| Tags property (`tags`) | Matches whole list items in frontmatter. Choose the separate Tag field to include inline tags and nested tags |

Both date types also support yesterday, today, tomorrow, the last N days and the next N days. Both ranges use local calendar days and include today. Folder conditions can include or exclude a folder, optionally including subfolders.

Every property supports existence and emptiness checks. Empty includes absent properties. Zero and unchecked boxes count as populated. Older conditions that require a present but empty property appear as “Exists but is empty”. An existing operator that no longer fits the property type remains visible until you choose a different one.

## Card boxes and linked notes

Each box has two editable groups. **Card box rules** save automatically and affect every stream showing that box. Empty rules leave only manual members. Retry if saving fails.

**Temporary filters** narrow the membership after rules, manual additions and exclusions have been applied. They can hide manually added files. Navigation filters edit this section only. Switching sources clears it. To make a filter permanent, choose **Merge into rules** to combine it with the saved rules using AND.

For linked notes, the editor shows the reference note, direction and file count while file filters are paused. On desktop, [link streams in one pane](multi-card-stream.md) to edit a query in one stream and see the results alongside it.
