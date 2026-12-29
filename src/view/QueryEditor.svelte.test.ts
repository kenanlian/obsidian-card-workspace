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
    properties: [{ key: "status", type: "text", values: [{ kind: "text", value: "new" }] }],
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
  const field = target.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`:is(input,select)[aria-label="${label}"]`)[index];
  field.value = value;
  field.dispatchEvent(new Event(field.tagName === "SELECT" || field.type.startsWith("date") ? "change" : "input", { bubbles: true }));
  await tick();
}

function operatorOptions() {
  return Array.from(target.querySelectorAll<HTMLOptionElement>('[aria-label="Operator"] option'), item => item.value);
}

async function chooseProperty(key: string) {
  target.querySelector<HTMLInputElement>('[aria-label="Condition"]')!.focus();
  await tick();
  await click(key);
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
    expect(document.activeElement).toBe(target.querySelector('[aria-label="Operator"]'));
    expect(target.querySelector('[role="listbox"]')).toBeNull();
    expect(operatorOptions()).toEqual(["eq", "neq", "contains", "excludes", "starts", "ends",
      "isEmpty", "notEmpty", "exists", "absent"]);
    expect(target.querySelector('[aria-label="Value type"]')).toBeNull();
    target.querySelector<HTMLInputElement>('[aria-label="Value"]')!.focus();
    await tick();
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
    const { source, actions } = setup({ properties: [
      { key: "status", type: "list", values: [{ kind: "number", value: 1 }, { kind: "text", value: "1" }, { kind: "boolean", value: true }] },
      { key: "due", type: "date", values: [] },
    ] });
    await click("Add condition");
    await click("status");
    expect(operatorOptions()).toEqual(["eq", "neq", "any", "all", "none", "isEmpty", "notEmpty", "exists", "absent"]);
    await edit("Operator", "all");
    await edit("Value", "1");
    vi.advanceTimersByTime(250);
    await tick();
    expect(target.querySelector(".fce-q-value.is-stacked")).toBeNull();
    await click("Add value");
    expect(target.querySelector(".fce-q-value.is-stacked")).not.toBeNull();
    await edit("Value type", "number", 1);
    await edit("Value", "1", 1);
    vi.advanceTimersByTime(250);
    await tick();
    await click("Add value");
    await edit("Value type", "boolean", 2);
    expect(source.current.browse.children).toMatchObject([{ operator: "all", key: "status",
      values: [{ kind: "text", value: "1" }, { kind: "number", value: 1 }, { kind: "boolean", value: true }] }]);
    await edit("Operator", "exists");
    expect(target.querySelector(".fce-q-value.is-stacked")).toBeNull();
    expect(target.querySelector(".fce-q-pair.is-valueless")).not.toBeNull();
    await chooseProperty("due");
    expect(target.querySelector(".fce-q-pair.is-valueless")).toBeNull();
    expect(document.activeElement).toBe(target.querySelector('[aria-label="Operator"]'));
    expect(operatorOptions()).toContain("on");
    expect(operatorOptions()).not.toContain("all");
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

  it("switches operators and inputs with the vault type and clears incompatible values", async () => {
    const { source } = setup({ properties: [
      { key: "rating", type: "number", values: [] },
      { key: "done", type: "checkbox", values: [] },
      { key: "meeting", type: "datetime", values: [] },
      { key: "tags", type: "tags", values: [{ kind: "text", value: "work" }] },
    ] });
    await click("Add condition");
    await click("rating");
    expect(operatorOptions()).toEqual(["eq", "neq", "gt", "gte", "lt", "lte", "isEmpty", "notEmpty", "exists", "absent"]);
    expect(target.querySelector('input[type="number"]')).not.toBeNull();
    await edit("Value", "-1.5");
    await edit("Operator", "gte");
    expect(source.current.browse.children).toMatchObject([{ key: "rating", operator: "gte", value: -1.5 }]);
    await chooseProperty("done");
    expect(operatorOptions()).toEqual(["eq", "neq", "isEmpty", "notEmpty", "exists", "absent"]);
    await edit("Value", "false");
    expect(source.current.browse.children).toMatchObject([{ key: "done", values: [{ kind: "boolean", value: false }] }]);
    await chooseProperty("meeting");
    expect(document.activeElement).toBe(target.querySelector('[aria-label="Operator"]'));
    expect(operatorOptions()).not.toContain("gt");
    expect(target.querySelector('input[type="datetime-local"]')).not.toBeNull();
    await edit("Operator", "before");
    await edit("Date & time", "2026-01-02T13:15:27");
    expect(source.current.browse.children).toMatchObject([{ key: "meeting", operator: "before", value: "2026-01-02T13:15:27" }]);
    await chooseProperty("tags");
    expect(operatorOptions()).toContain("all");
    expect(operatorOptions()).not.toContain("contains");
    expect(target.querySelector('[aria-label="Value type"]')).toBeNull();
    await edit("Operator", "all");
    await edit("Value", "work");
    vi.advanceTimersByTime(250);
    await tick();
    expect(source.current.browse.children).toMatchObject([{ key: "tags", operator: "all", values: [{ kind: "text", value: "work" }] }]);
  });

  it("reuses compatible text and initializes typed members after a saved empty check", async () => {
    const { source } = setup({
      properties: [{ key: "codes", type: "list", values: [{ kind: "number", value: 5 }] },
        { key: "title", type: "text", values: [] }],
      browse: { ...emptyQuery(), children: [{ id: "old", kind: "property", key: "codes", operator: "isEmpty" }] },
    });
    await tick();
    await edit("Operator", "any");
    expect(target.querySelector('input[type="number"]')).not.toBeNull();
    await edit("Value", "5");
    vi.advanceTimersByTime(250);
    await tick();
    expect(source.current.browse.children).toMatchObject([{ operator: "any", values: [{ kind: "number", value: 5 }] }]);
    await chooseProperty("title");
    await edit("Value", "project");
    await edit("Operator", "starts");
    expect(source.current.browse.children).toMatchObject([{ operator: "starts", value: "project" }]);
  });

  it("keeps the current legacy comparison without enabling unrelated operations", async () => {
    const { actions, source } = setup({
      browse: { ...emptyQuery(), children: [{ id: "old", kind: "property", key: "status", operator: "gt", value: 3 }] },
    });
    await tick();
    expect(operatorOptions()).toContain("gt");
    expect(operatorOptions()).not.toContain("lte");
    expect(actions).toHaveLength(0);
    await edit("Operator", "isEmpty");
    expect(operatorOptions()).not.toContain("gt");
    expect(source.current.browse.children).toMatchObject([{ key: "status", operator: "isEmpty" }]);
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
