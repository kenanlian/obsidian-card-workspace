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
