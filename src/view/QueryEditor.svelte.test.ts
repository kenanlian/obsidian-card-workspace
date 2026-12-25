import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, tick, unmount } from "svelte";
import { fromStore, writable } from "svelte/store";
import { emptyQuery, normalizeQuery } from "../query";
import type { QueryAction, QueryPanelState } from "../query-types";
import { getObsidianMenuInstances } from "../__mocks__/obsidian";
import QueryEditor from "./QueryEditor.svelte";

let component: ReturnType<typeof mount>;
let target: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  target = document.body.appendChild(document.createElement("div"));
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  vi.useRealTimers();
});

function setup(overrides: Partial<QueryPanelState> = {}, language: "en" | "zh" | "ru" = "en") {
  const model = writable<QueryPanelState>({
    browse: emptyQuery(), folders: ["Projects"], tags: ["work", "home"],
    properties: [{ key: "status", values: [{ kind: "text", value: "new" }] }],
    count: 2, total: 4, manualCount: 0, canUndo: true, canRedo: false, saving: "saved",
    ...overrides,
  });
  const source = fromStore(model);
  const actions: QueryAction[] = [];
  component = mount(QueryEditor, { target, props: {
    get state() { return source.current; },
    language,
    onAction(event: QueryAction) {
      actions.push(event);
      if (event.action === "edit") {
        expect(normalizeQuery(event.tree)).toEqual(event.tree);
        model.update(current => ({ ...current, [event.section]: event.tree }));
      }
    },
  } });
  return { actions, model, source };
}

async function click(label: string, root: Element = target) {
  const button = Array.from(root.querySelectorAll("button")).find(b =>
    b.getAttribute("aria-label") === label || b.textContent.trim() === label);
  expect(button, label).toBeDefined();
  button!.click();
  await tick();
}

async function edit(label: string, value: string, index = 0) {
  const field = target.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)[index];
  field.value = value;
  field.dispatchEvent(new Event(field.tagName === "SELECT" || field.type === "date" ? "change" : "input", { bubbles: true }));
  await tick();
}

describe("QueryEditor", () => {
  it("debounces complete edits and retains unfinished drafts through metadata refreshes", async () => {
    const { actions, model, source } = setup();
    await click("Add condition");
    await edit("Tag", "#work");
    vi.advanceTimersByTime(249);
    expect(actions).toHaveLength(0);
    vi.advanceTimersByTime(1);
    await tick();
    expect(source.current.browse.children).toMatchObject([{ kind: "tag", tag: "work", operator: "has" }]);
    await edit("Tag", "");
    model.update(current => ({ ...current, browse: structuredClone(current.browse), count: 1, tags: ["archive"] }));
    await tick();
    vi.advanceTimersByTime(300);
    expect(actions).toHaveLength(1);
    const field = target.querySelector<HTMLInputElement>('input[aria-label="Tag"]')!;
    expect(field.value).toBe("");
    field.focus();
    await tick();
    await click("archive");
    expect(source.current.browse.children).toMatchObject([{ tag: "archive" }]);
    await click("Save as card box");
    await click("Undo");
    expect(actions.slice(-2)).toEqual([{ action: "saveAsBox" }, { action: "undo" }]);
    await click("Clear");
    expect(source.current.browse.children).toHaveLength(0);
  });

  it("searches fields, accepts keyboard suggestions and cancels a replacement without editing", async () => {
    const { source, actions } = setup();
    await click("Add condition");
    const field = target.querySelector<HTMLInputElement>('[aria-label="Condition"]')!;
    const press = async (key: string) => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await tick();
    };
    expect(document.activeElement).toBe(field);
    await edit("Condition", "stat");
    await press("ArrowDown");
    await press("Enter");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Value");
    expect(target.querySelectorAll("optgroup")).toHaveLength(3);
    await press("ArrowDown");
    await press("Enter");
    expect(source.current.browse.children).toMatchObject([{ key: "status", operator: "eq", values: [{ value: "new" }] }]);
    field.focus();
    await edit("Condition", "other");
    await press("Escape");
    expect(field.value).toBe("status");
    expect(target.querySelector('[role="listbox"]')).toBeNull();
    expect(actions).toHaveLength(1);
  });

  it("keeps drafts when a section is collapsed and exposes nested conjunctions", async () => {
    const { actions } = setup({ box: emptyQuery() });
    await click("Add condition");
    await click("Add condition");
    await edit("Group", "or");
    const section = target.querySelector("section")!;
    expect(section.querySelector(".fce-q-join")?.textContent).toBe("Where");
    expect(section.querySelectorAll(".fce-q-join")[1].textContent).toBe("or");
    await click("Card box rules");
    expect(section.querySelector(".fce-q-body")!.hasAttribute("hidden")).toBe(true);
    await click("Card box rules");
    expect(section.querySelectorAll(".fce-q-condition")).toHaveLength(2);
    expect(actions).toMatchObject([{ action: "edit", section: "box", tree: { operator: "or", children: [] } }]);
  });

  it("creates nested groups, duplicates independent identities and removes a branch", async () => {
    const { source } = setup();
    await click("Add group");
    await edit("Group", "not", 1);
    const nested = target.querySelector(".fce-q-group .fce-q-group")!;
    await click("Add condition", nested);
    await click("Folder");
    await edit("Folder", "/");
    vi.advanceTimersByTime(250);
    await tick();
    await click("More options", nested);
    getObsidianMenuInstances().at(-1)!.items.find(item => item.title === "Duplicate")!.onClick?.(new MouseEvent("click"));
    await tick();
    expect(source.current.browse.children).toMatchObject(Array(2).fill({
      operator: "not", children: [{ path: "", includeSubfolders: true }],
    }));
    await click("Collapse", nested);
    expect(nested.querySelector(".fce-q-branch")!.hasAttribute("hidden")).toBe(true);
    await click("Delete", nested);
    expect(source.current.browse.children).toHaveLength(1);
  });

  it("retains scalar types, validates relative days and edits dates", async () => {
    const { source, actions } = setup();
    await click("Add condition");
    await click("status");
    await edit("Operator", "all");
    await edit("Value", "1");
    vi.advanceTimersByTime(250);
    await tick();
    await click("Add value");
    await edit("Value type", "number", 1);
    await edit("Value", "1", 1);
    vi.advanceTimersByTime(250);
    await tick();
    await click("Add value");
    await edit("Value type", "boolean", 2);
    expect(source.current.browse.children).toMatchObject([{ operator: "all", key: "status",
      values: [{ kind: "text", value: "1" }, { kind: "number", value: 1 }, { kind: "boolean", value: true }] }]);
    const count = actions.length;
    await edit("Operator", "lastDays");
    await edit("Days", "0");
    vi.advanceTimersByTime(300);
    expect(actions).toHaveLength(count);
    await edit("Days", "7");
    vi.advanceTimersByTime(250);
    await tick();
    expect(source.current.browse.children).toMatchObject([{ operator: "lastDays", value: 7 }]);
    await edit("Operator", "on");
    await edit("Date", "2026-10-01");
    expect(source.current.browse.children).toMatchObject([{ operator: "on", value: "2026-10-01" }]);
  });

  it("separates empty rules, temporary filtering and retry", async () => {
    const { actions } = setup({
      box: emptyQuery(), saving: "error", count: 0, manualCount: 4,
      browse: { ...emptyQuery(), children: [{ id: "f", kind: "folder", operator: "in", path: "Old", includeSubfolders: false }] },
    }, "zh");
    expect(target.textContent).toContain("手动添加");
    expect(target.textContent).toContain("没有文件符合临时筛选条件");
    expect(target.textContent).toContain("文件夹不存在");
    await click("重试");
    await click("合并到规则");
    await click("添加条件组", target.querySelector("section")!);
    await click("清空");
    expect(actions).toMatchObject([{ action: "retry" }, { action: "merge" },
      { action: "edit", section: "box" }, { action: "edit", section: "browse" }]);
  });

  it("renders Links as read only with counts and paused filters", () => {
    setup({ links: { path: "Source.md", direction: "outgoing" } }, "ru");
    expect(target.textContent).toContain("Source.md");
    expect(target.textContent).toContain("Исходящие ссылки");
    expect(target.textContent).toContain("2 / 4");
    expect(target.querySelector("button, input, select")).toBeNull();
  });
});
