import { describe, expect, it, vi } from "vitest";
import type { Menu } from "obsidian";

import { DEFAULT_GROUP_SPEC, type GroupSpec } from "../../card-grouping-settings";
import { getUiStrings } from "../../i18n";
import type { SortDirection, SortField } from "../../settings";
import {
  buildSortGroupMenu,
  decorateSortGroupMenu,
  SORT_GROUP_MENU_CLASS,
  SORT_GROUP_MENU_SECTION_TITLE_CLASS,
  type SortGroupMenuDeps,
  type SortGroupMenuState,
} from "./sort-group-menu";

class MockMenuItem {
  title: string | DocumentFragment = "";
  icon: string | null = null;
  disabled = false;
  checked = false;
  clickHandler: (() => void) | null = null;
  submenu: MockMenu | null = null;
  submenuSupported = false;

  setSubmenu(): MockMenu | undefined {
    if (!this.submenuSupported) return undefined;
    this.submenu = new MockMenu(true);
    return this.submenu;
  }

  setTitle(title: string | DocumentFragment): this {
    this.title = title;
    return this;
  }

  setIcon(icon: string | null): this {
    this.icon = icon;
    return this;
  }

  setChecked(checked: boolean): this {
    this.checked = checked;
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.disabled = disabled;
    return this;
  }

  onClick(handler: () => void): this {
    this.clickHandler = handler;
    return this;
  }
}

class MockMenu {
  useNativeMenu = true;
  items: MockMenuItem[] = [];
  separators = 0;
  constructor(private readonly submenuSupported = false) {}

  setUseNativeMenu(useNativeMenu: boolean): this {
    this.useNativeMenu = useNativeMenu;
    return this;
  }

  addItem(configure: (item: MockMenuItem) => void): this {
    const item = new MockMenuItem();
    item.submenuSupported = this.submenuSupported;
    configure(item);
    this.items.push(item);
    return this;
  }

  addSeparator(): this {
    this.separators += 1;
    return this;
  }

  asMenu(): Menu {
    return this as unknown as Menu;
  }
}

function titleText(item: MockMenuItem): string {
  return typeof item.title === "string" ? item.title : item.title.textContent ?? "";
}

function titles(menu: MockMenu): string[] {
  return menu.items.map(titleText);
}

function itemByTitle(menu: MockMenu, title: string): MockMenuItem | undefined {
  return menu.items.find((item) => titleText(item) === title);
}

function createState(overrides: Partial<SortGroupMenuState> = {}): SortGroupMenuState {
  return {
    sortField: "mtime",
    sortDirection: "desc",
    group: DEFAULT_GROUP_SPEC,
    availableGroupDimensions: ["none", "folder", "tag", "task"],
    hasSegments: false,
    ...overrides,
  };
}

function createDeps(overrides: Partial<SortGroupMenuDeps> = {}): SortGroupMenuDeps {
  return {
    strings: getUiStrings("en").sortGroup,
    onSelectSort: vi.fn(),
    onSelectDirection: vi.fn(),
    onSelectDimension: vi.fn(),
    onSelectProperty: vi.fn(),
    onSelectOrderBy: vi.fn(),
    onSelectOrderDirection: vi.fn(),
    onCollapseAll: vi.fn(),
    onExpandAll: vi.fn(),
    ...overrides,
  };
}

function buildMenu(
  state: SortGroupMenuState = createState(),
  deps: SortGroupMenuDeps = createDeps(),
): { menu: MockMenu; state: SortGroupMenuState; deps: SortGroupMenuDeps } {
  const menu = new MockMenu();
  buildSortGroupMenu(menu.asMenu(), state, deps);
  return { menu, state, deps };
}

describe("buildSortGroupMenu", () => {
  it("selects both the time field and granularity from submenus and flat fallback", () => {
    const state = createState({ availableGroupDimensions: ["none", "ctime", "mtime"],
      group: { dimension: "mtime", timeGranularity: "month", orderBy: "default", orderDirection: "asc" } });
    const onSelectTime = vi.fn();
    const deps = createDeps({ onSelectTime });
    const menu = new MockMenu(true);
    buildSortGroupMenu(menu.asMenu(), state, deps);
    // Sort and group share their field names; inspect the item carrying a submenu.
    const submenu = menu.items.find(item => titleText(item) === "Edited time" && item.submenu)?.submenu;
    expect(submenu?.items).toHaveLength(6);
    expect(submenu && itemByTitle(submenu, "Month")?.checked).toBe(true);
    submenu && itemByTitle(submenu, "Two weeks")?.clickHandler?.();
    expect(onSelectTime).toHaveBeenLastCalledWith("mtime", "biweek");
    const flat = new MockMenu(); buildSortGroupMenu(flat.asMenu(), state, deps);
    itemByTitle(flat, "Created time · Year")?.clickHandler?.();
    expect(onSelectTime).toHaveBeenLastCalledWith("ctime", "year");
  });
  it("offers visible source properties in a submenu and a flat fallback", () => {
    const state = createState({ availableGroupDimensions: ["none", "property"],
      visibleGroupProperties: [{ key: "status", label: "Status" }, { key: "priority", label: "Priority" }] });
    const deps = createDeps();
    const submenuMenu = new MockMenu(true);
    buildSortGroupMenu(submenuMenu.asMenu(), state, deps);
    const propertyItem = itemByTitle(submenuMenu, "Property");
    expect(propertyItem?.submenu?.items.map(titleText)).toEqual(["Status", "Priority"]);
    propertyItem?.submenu?.items[0].clickHandler?.();
    expect(deps.onSelectProperty).toHaveBeenCalledWith("status");

    const flatMenu = new MockMenu();
    buildSortGroupMenu(flatMenu.asMenu(), state, deps);
    expect(titles(flatMenu)).toContain("Status");
    expect(itemByTitle(flatMenu, "Property")?.disabled).toBe(true);
  });

  it("disables property grouping with an enable-property hint when none are visible", () => {
    const { menu } = buildMenu(createState({ availableGroupDimensions: ["none", "property"] }));
    const item = itemByTitle(menu, "Property · Enable a property in navigation first");
    expect(item?.disabled).toBe(true);
  });
  it("lays out the four headed sections with separators and trailing commands", () => {
    const { menu } = buildMenu();

    expect(titles(menu)).toEqual([
      "Sort by", "Edited time", "Created time", "Filename",
      "Order", "Ascending", "Descending",
      "Group by", "None", "Folder", "Tag", "Task status",
      "Group order", "Default", "Name", "Card count", "Ascending", "Descending",
      "Collapse all", "Expand all",
    ]);
    expect(menu.separators).toBe(5);
  });

  it("renders the section vocabulary in Chinese", () => {
    const menu = new MockMenu();
    buildSortGroupMenu(
      menu.asMenu(),
      createState(),
      createDeps({ strings: getUiStrings("zh").sortGroup }),
    );

    expect(titles(menu)).toEqual([
      "排序依据", "编辑时间", "创建时间", "文件名",
      "顺序", "升序", "降序",
      "分组依据", "不分组", "文件夹", "标签", "任务状态",
      "分组顺序", "默认", "名称", "卡片数量", "升序", "降序",
      "全部折叠", "全部展开",
    ]);
  });

  it("marks the active choices as checked and disables the headings", () => {
    const group: GroupSpec = { dimension: "tag", orderBy: "count", orderDirection: "desc" };
    const { menu } = buildMenu(createState({
      sortField: "ctime",
      sortDirection: "asc",
      group,
      hasSegments: true,
    }));

    const checked = menu.items.filter((item) => item.checked).map(titleText);
    expect(checked).toEqual(["Created time", "Ascending", "Tag", "Card count", "Descending"]);
    expect(menu.items.filter((item) => !item.checked)).toHaveLength(menu.items.length - 5);

    for (const heading of ["Sort by", "Order", "Group by", "Group order"]) {
      const item = itemByTitle(menu, heading);
      expect(item?.disabled, `${heading} heading must be disabled`).toBe(true);
      expect(item?.clickHandler).toBeNull();
    }
  });

  it("omits the box-rule dimension outside a card box", () => {
    const { menu, deps } = buildMenu(createState({
      availableGroupDimensions: ["none", "folder", "tag", "task"],
    }));

    expect(itemByTitle(menu, "Collection rule")).toBeUndefined();

    for (const title of ["None", "Folder", "Tag", "Task status"]) {
      expect(itemByTitle(menu, title)?.disabled, `${title} must stay enabled`).toBe(false);
    }

    expect(deps.onSelectDimension).not.toHaveBeenCalled();
  });

  it("shows the box-rule dimension last inside a card box", () => {
    const { menu, deps } = buildMenu(createState({
      availableGroupDimensions: ["none", "folder", "tag", "task", "box-rule"],
    }));

    const boxRule = itemByTitle(menu, "Collection rule");
    expect(boxRule?.disabled).toBe(false);
    expect(titles(menu).slice(8, 13)).toEqual([
      "None", "Folder", "Tag", "Task status", "Collection rule",
    ]);
    boxRule?.clickHandler?.();

    expect(deps.onSelectDimension).toHaveBeenCalledWith("box-rule");
  });

  it("adds a Lucide icon to every selectable row", () => {
    const { menu } = buildMenu(createState({
      availableGroupDimensions: ["none", "folder", "tag", "task", "box-rule"],
    }));

    const expectedIcons = new Map([
      ["Sort by", "arrow-up-narrow-wide"],
      ["Edited time", "file-clock"],
      ["Created time", "file-plus-2"],
      ["Filename", "file-text"],
      ["Order", "arrow-up-down"],
      ["Group by", "list-tree"],
      ["None", "ungroup"],
      ["Folder", "folder"],
      ["Tag", "tag"],
      ["Task status", "list-checks"],
      ["Collection rule", "package-check"],
      ["Group order", "list-ordered"],
      ["Default", "list-restart"],
      ["Name", "flag"],
      ["Card count", "hash"],
      ["Collapse all", "chevrons-down-up"],
      ["Expand all", "chevrons-up-down"],
    ]);
    for (const [title, icon] of expectedIcons) {
      expect(itemByTitle(menu, title)?.icon, `${title} should have its Lucide icon`).toBe(icon);
    }
    expect(menu.items.every((item) => item.icon !== null)).toBe(true);
  });

  it("disables the whole group-order section while the dimension is none", () => {
    const { menu } = buildMenu(createState({ group: DEFAULT_GROUP_SPEC }));

    const groupOrderSlice = menu.items.slice(menu.items.findIndex((item) => titleText(item) === "Group order") + 1);
    // Default/Name/Card count, then the two order-direction rows, ending before the commands.
    for (const title of ["Default", "Name", "Card count", "Ascending", "Descending"]) {
      const item = groupOrderSlice.find((candidate) => titleText(candidate) === title);
      expect(item?.disabled, `${title} must be disabled without grouping`).toBe(true);
      expect(item?.clickHandler).toBeNull();
    }
  });

  it("disables the collapse and expand commands without segments", () => {
    const withoutSegments = buildMenu(createState({ hasSegments: false, group: { dimension: "folder", orderBy: "default", orderDirection: "asc" } }));

    expect(itemByTitle(withoutSegments.menu, "Collapse all")?.disabled).toBe(true);
    expect(itemByTitle(withoutSegments.menu, "Expand all")?.disabled).toBe(true);

    const withSegments = buildMenu(createState({ hasSegments: true, group: { dimension: "folder", orderBy: "default", orderDirection: "asc" } }));

    expect(itemByTitle(withSegments.menu, "Collapse all")?.disabled).toBe(false);
    expect(itemByTitle(withSegments.menu, "Expand all")?.disabled).toBe(false);
  });

  it("routes option clicks to the matching intent callbacks", () => {
    const { menu, deps } = buildMenu(createState({
      group: { dimension: "folder", orderBy: "default", orderDirection: "asc" },
      hasSegments: true,
    }));

    itemByTitle(menu, "Filename")?.clickHandler?.();
    itemByTitle(menu, "Ascending")?.clickHandler?.();
    itemByTitle(menu, "Tag")?.clickHandler?.();
    itemByTitle(menu, "Name")?.clickHandler?.();
    menu.items
      .filter((item) => titleText(item) === "Descending")
      .at(-1)
      ?.clickHandler?.();
    itemByTitle(menu, "Collapse all")?.clickHandler?.();
    itemByTitle(menu, "Expand all")?.clickHandler?.();

    expect(deps.onSelectSort).toHaveBeenCalledWith("name" as SortField);
    expect(deps.onSelectDirection).toHaveBeenCalledWith("asc" as SortDirection);
    expect(deps.onSelectDimension).toHaveBeenCalledWith("tag");
    expect(deps.onSelectOrderBy).toHaveBeenCalledWith("name");
    expect(deps.onSelectOrderDirection).toHaveBeenCalledWith("desc" as SortDirection);
    expect(deps.onCollapseAll).toHaveBeenCalledTimes(1);
    expect(deps.onExpandAll).toHaveBeenCalledTimes(1);
  });
});

describe("decorateSortGroupMenu", () => {
  interface FakeItem {
    classes: Set<string>;
    titleText: string;
  }

  function createFakeMenuDom(items: string[]) {
    const menuClasses = new Set<string>();
    const fakeItems: FakeItem[] = items.map((title) => ({
      classes: new Set<string>(),
      titleText: title,
    }));

    return {
      menuClasses,
      fakeItems,
      dom: {
        classList: {
          add: (token: string) => {
            menuClasses.add(token);
          },
        },
        querySelectorAll: (selectors: string) => {
          expect(selectors).toBe(".menu-item");
          return fakeItems.map((item) => ({
            classList: {
              add: (token: string) => {
                item.classes.add(token);
              },
            },
            querySelector: (itemSelectors: string) => itemSelectors === ".menu-item-title"
              ? { textContent: item.titleText }
              : null,
          }));
        },
      } as never,
    };
  }

  it("marks the menu surface and the four heading rows", () => {
    const strings = getUiStrings("en").sortGroup;
    const fake = createFakeMenuDom([
      "Sort by", "Edited time",
      "Order", "Ascending",
      "Group by", "None",
      "Group order", "Default",
      "Collapse all",
    ]);

    decorateSortGroupMenu({ dom: fake.dom } as unknown as Menu, strings);

    expect(fake.menuClasses.has(SORT_GROUP_MENU_CLASS)).toBe(true);
    expect(fake.fakeItems.filter((item) => item.classes.has(SORT_GROUP_MENU_SECTION_TITLE_CLASS)).map((item) => item.titleText))
      .toEqual(["Sort by", "Order", "Group by", "Group order"]);
  });

  it("marks Chinese headings and ignores non-heading rows", () => {
    const strings = getUiStrings("zh").sortGroup;
    const fake = createFakeMenuDom(["排序依据", "编辑时间", "顺序", "升序", "分组顺序", "分组 顺序"]);

    decorateSortGroupMenu({ dom: fake.dom } as unknown as Menu, strings);

    expect(fake.fakeItems.filter((item) => item.classes.has(SORT_GROUP_MENU_SECTION_TITLE_CLASS)).map((item) => item.titleText))
      .toEqual(["排序依据", "顺序", "分组顺序"]);
  });

  it("still marks the menu surface when item inspection is unavailable", () => {
    const menuClasses = new Set<string>();
    decorateSortGroupMenu(
      { dom: { classList: { add: (token: string) => menuClasses.add(token) } } } as unknown as Menu,
      getUiStrings("en").sortGroup,
    );

    expect(menuClasses.has(SORT_GROUP_MENU_CLASS)).toBe(true);
  });
});
