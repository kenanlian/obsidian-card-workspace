import { it, expect, vi } from "vitest";
import type { App } from "obsidian";
import { createMobileDraftEditor } from "./mobile-editor";

it("stages binary paste at the mobile source selection and leaves plain text to the browser", () => {
  const container = document.body.createDiv();
  const unreadable = vi.fn();
  const editor = createMobileDraftEditor({ app: {} as App, container, placeholder: "", initialValue: "before AFTER after",
    onUnreadableClipboard: unreadable, onChange: vi.fn(), onModEnter: vi.fn() });
  try {
    const text = container.querySelector("textarea")!;
    text.setSelectionRange(7, 12);
    const dispatch = (files: File[], types: string[] = []) => {
      const event = new Event("paste", { bubbles: true, composed: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { types, files: [], items: files.map(file => ({ kind: "file", getAsFile: () => file })) } });
      text.dispatchEvent(event); return event;
    };
    expect(dispatch([], ["text/plain"]).defaultPrevented).toBe(false);
    expect(dispatch([], ["text/html"]).defaultPrevented).toBe(false);
    expect(dispatch([]).defaultPrevented).toBe(true);
    expect(unreadable).toHaveBeenCalledOnce();
    const image = new File(["a"], "a[b].png", { type: "image/png" });
    expect(dispatch([image]).defaultPrevented).toBe(true);
    expect(editor.getValue()).toMatch(/^before !\[/);
    expect(editor.getValue()).toMatch(/\) after$/);
    expect(editor.getAttachments?.(editor.getValue())?.[0].blob).toBe(image);
    const edited = editor.getValue().replace("a\\[b\\].png", "edited");
    editor.setValue(edited);
    expect(editor.getAttachments?.(edited)).toHaveLength(1);
    editor.setReadOnly(true);
    expect(dispatch([image]).defaultPrevented).toBe(true);
    expect(editor.getValue()).toBe(edited);
    editor.setValue("");
    expect(editor.getAttachments?.("")).toEqual([]);
  } finally { editor.dispose(); container.remove(); }
});

it("exports a self-contained clipboard to a second mobile source editor after its originating draft closes", async () => {
  const make = () => {
    const container = document.body.createDiv();
    const unavailable = vi.fn(), unresolved = vi.fn(), unreadable = vi.fn();
    const editor = createMobileDraftEditor({ app: {} as App, container, placeholder: "", initialValue: "",
      onAttachmentCopyUnavailable: unavailable, onUnresolvedDraftAttachment: unresolved, onUnreadableClipboard: unreadable,
      onChange: vi.fn(), onModEnter: vi.fn() });
    return { editor, text: container.querySelector("textarea")!, unavailable, unresolved, unreadable,
      close: () => { editor.dispose(); container.remove(); } };
  };
  const clip = (files: File[] = []) => {
    const formats = new Map<string, string>();
    return { files, items: [], get types() { return [...formats.keys()]; }, setData: (type: string, value: string) => formats.set(type, value),
      getData: (type: string) => formats.get(type) ?? "", clearData: () => formats.clear() };
  };
  const dispatch = (el: HTMLElement, action: string, data: ReturnType<typeof clip>) => {
    const event = new Event(action, { bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    el.dispatchEvent(event); return event;
  };
  const a = make(), b = make();
  try {
    dispatch(a.text, "paste", clip([new File([Uint8Array.of(0, 255, 32)], "screen (1).png", { type: "image/png" })]));
    const original = a.editor.getValue();
    a.editor.setValue("Notes " + original.replace("[screen (1).png]", "[Edited]") + "\n" + original);
    a.text.select();
    const copied = clip();
    await vi.waitFor(() => {
      dispatch(a.text, "copy", copied);
      expect(copied.getData("text/plain")).toContain("data:image/png;name=screen%20%281%29.png;size=3;base64,AP8g");
    });
    for (const type of ["text/plain", "text/markdown", "text/html"]) {
      expect(copied.getData(type)).toContain("AP8g");
      expect(copied.getData(type)).not.toContain("card-workspace-draft:");
    }
    const originalText = a.editor.getValue();
    const broken = clip();
    const store = broken.setData;
    broken.setData = (type, value) => store(type, value.slice(0, 4));
    dispatch(a.text, "cut", broken);
    expect(broken.types).toEqual([]);
    expect(a.editor.getValue()).toBe(originalText);
    const cut = clip();
    dispatch(a.text, "cut", cut);
    expect(cut.getData("text/markdown")).toBe(copied.getData("text/markdown"));
    expect(a.editor.getValue()).toBe("");
    a.close();
    expect(dispatch(b.text, "paste", copied).defaultPrevented).toBe(true);
    const transferred = b.editor.getValue();
    expect(transferred).toMatch(/^Notes !\[Edited\]\(card-workspace-draft:/);
    const snapshot = b.editor.getAttachments!(transferred);
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]).toMatchObject({ filename: "screen (1).png", blob: { size: 3, type: "image/png" } });
    expect(original).not.toContain(snapshot[0].uri);
    const lone = clip(); lone.setData("text/plain", original);
    dispatch(b.text, "paste", lone);
    expect(b.unresolved).toHaveBeenCalledOnce();
    expect(b.editor.getValue()).toBe(transferred);
    const truncated = clip();
    truncated.setData("text/plain", copied.getData("text/plain").slice(0, -2));
    dispatch(b.text, "paste", truncated);
    expect(b.unreadable).toHaveBeenCalledOnce();
    expect(b.editor.getValue()).toBe(transferred);
  } finally { a.close(); b.close(); }
});
