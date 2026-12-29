# Desktop card streams and linked browsing

On desktop, one Card Workspace pane can retain several card streams with one shared source navigation. Phones and tablets keep the existing single-stream interface.

## Create and identify streams

A pane keeps the original two-column layout: source navigation on the left, card streams on the right. Each stream's own toolbar shows its title; clicking the title opens the stream menu. There is no separate stream list or workspace bar.

**New card stream** opens the vault root with the global subfolder preference and makes it the current target. The action is available in navigation, in each stream’s title menu, in an empty pane, and from the command palette.

To open a particular source or duplicate a stream:

- Middle-click any navigation row. Ctrl/Cmd-click does the same on folders, card boxes, links and favorites. On tags and property values, Ctrl/Cmd-click still adds a filter, so use middle-click there.
- Choose **Open in a new card stream** from a navigation context menu. Tags and property values open over the entire vault, including subfolders, with only the chosen condition.
- **Duplicate stream** copies the stream's browsing conditions and reading position.

Creating or duplicating a stream adds a 300 px column to the right of the target and selects it. Existing streams keep their displayed widths. The first stream in an empty pane fills the available area. Use **Move stream to…** to choose a stream or group and a side. Groups are labeled with the titles of their members.

Ordinary new streams start from the source's default arrangement with an empty search and filters. Repeated sources are allowed; default titles add a number to tell copies apart, and **Rename stream** changes only the stream's display name.

## Select, collapse and compare

Clicking or focusing inside a stream makes it the current target. With several streams, the current stream has a lightly tinted drag strip with three accent-colored dots above its toolbar. The other stream titles are muted. Navigation always controls the current stream in that pane. Moving keyboard focus into navigation or another Obsidian pane does not change the target. Choosing a stream from the menu or a command scrolls it into view.

The stream menu lists every stream (a check marks the current one) and offers:

- **Maximize stream** shows only that stream across the whole stream area. **Restore streams** returns to the previous layout. While maximized, selecting another stream maximizes that one instead.
- **Collapse stream** shrinks it to a title strip, vertical between columns or horizontal between rows. Clicking the strip expands and selects it; right-clicking opens its menu.
- **Move stream to…** places the stream along any of the four sides of a stream or group. When several streams are tiled, drag anywhere on the thin three-dot strip above a toolbar to move that stream. You can also drag the title or a collapsed strip. At a shared edge, the outermost band selects the entire group; moving slightly inward selects a smaller group or stream. The shaded preview shows the resulting position. Release to place it, or press Escape to cancel.
- **Close stream** removes it without deleting notes or card boxes. Toolbars also show a close button when the pane has more than one stream.

For example, to put A and B above a full-width C, open C’s title menu, choose **Move stream to…**, select **A + B**, and choose **Below**.

Adjacent streams meet edge to edge. A thin line marks each shared edge between expanded streams. Hover over the line or focus it with the keyboard to highlight it. Drag a vertical divider to set the width of the stream on its left. A horizontal divider adjusts the heights of the rows above and below it. When you resize the sidebar, the rightmost expanded column grows or shrinks with it. Columns to its left keep their widths. Once the rightmost column reaches 240 px, narrowing the sidebar further causes horizontal scrolling. A single stream fits the available width down to the same minimum, even after you close other streams. Expanded tiles need at least 240 px of width and 160 px of height. A sidebar can widen to make room, leaving 400 px for the main workspace. When the tiles exceed the available space the stream area scrolls on the affected axis. Each stream has its own card scrollbar. A narrow desktop pane retains the navigation/content switch.

All streams may be collapsed or closed. With no current target, choosing a navigation source creates a new stream. Closing or moving the last stream leaves an empty pane offering **New card stream**, **Reopen closed stream**, and the navigation toggle. **Reopen closed stream** restores up to ten recently closed streams in the same session. That history is cleared on restart.

## Link streams in the same pane

Open a stream’s title menu and choose the option to create a new linked card stream. It starts in the same view as the original. Switch one stream to [Query view](query-view.md) and another to Card view. Add another linked stream for Task view if useful. Any member can change the shared source, subfolder inclusion, file filters and full-text keywords.

Each member keeps its own view mode, task text, task filters, sort order, grouping, layout and scroll position. Unlink a stream from its title menu to browse independently. Obsidian restores links with the pane. Links stay within a single pane.

在卡片流标题菜单选择「新建卡片流并关联」，新流沿用当前视图。可继续添加关联流，同时查看查询、卡片和任务。组内任一流都可以更改共享的来源、子文件夹范围、文件筛选和全文搜索词。各流独立保留视图模式、任务文字与任务筛选、排序、分组、布局和滚动位置。关联仅在同一窗格内生效，随窗格恢复。选择「解除关联」即可独立浏览。

## Independent browsing, shared notes

Each unlinked stream keeps its own source, subfolder inclusion, search, file conditions, view mode, sorting, grouping, collapsed groups, task filters and reading position. Changing these controls affects only that stream and does not change the defaults used by other streams or the card box definition.

Notes, actual tags/properties, card box members and rules, favorites, icons and appearance remain shared. Folder and links streams share existing global pins. Streams browsing the same card box share its pins. Shared changes update relevant streams without clearing their browsing conditions. Collapsed streams refresh from current data when reopened.

New and duplicated links streams default to a fixed reference. A fixed reference stays unchanged when another note opens, while link results continue updating. Explicit follow mode tracks Obsidian's opened note and shows its reference and mode.

## Move or copy to a new pane

**Move to a new pane** creates a normal Obsidian leaf in the main workspace, preferably to the right of a recent editor in the same window. It transfers browsing conditions, reading position and temporary bulk selection. The source is removed only after the target is ready. Failed transfers preserve the source.

**Copy to a new pane** preserves the original and starts an independent copy without bulk selection. Menus and drag gestures are not transferred. Each pane has its own navigation. Global open-source commands ask for a target when multiple Card Workspace panes exist in the same window; cancelling changes nothing.

Normal Obsidian workspace restoration preserves each pane's streams, order, names, conditions, collapse and maximize choices, current target, column widths and row proportions. Missing sources show a repairable empty state. Missing reading anchors fall back to a nearby position. Temporary bulk selections and the recently closed history are not restored after restart.

## Keyboard and boundaries

Desktop commands also create, duplicate, maximize/restore, collapse, close, reopen and transfer streams, or select the next/previous stream. They use the active Card Workspace pane and require a current target when operating on a stream; no shortcuts are assigned by default.

Stream titles and collapsed strips are buttons: Enter/Space opens the menu or expands the stream. **Move stream to…** offers a keyboard alternative to dragging. Focused separators resize with the arrow keys along their axis; Shift uses a larger step. Current and collapsed states have accessible labels as well as visual styling.

This version does not add moving streams into existing panes, drag-out detachment, operating-system windows or cross-window transfers, saved named stream groups, reopening entire closed panes, or cross-stream card drops that change membership. Existing note-opening destinations remain available.
