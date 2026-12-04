import { DraftAttachments } from "./draft-attachments";
import { createNativeMarkdownEditor, type NativeMarkdownEditor } from "./native-markdown-editor";
/** Full-source fallback preserves frontmatter and submission when optional native APIs are absent. */
export function createMobileDraftEditor(options: Parameters<typeof createNativeMarkdownEditor>[0]): NativeMarkdownEditor {
  try { return createNativeMarkdownEditor(options); }
  catch {
    options.container.replaceChildren();
    const textarea = options.container.createEl("textarea", { cls: "fce-mobile-draft-source", attr: { placeholder: options.placeholder, "aria-label": options.placeholder } });
    textarea.value = options.initialValue ?? "";
    const attachments = new DraftAttachments(options.container, textarea, () => !textarea.readOnly, text => {
      // The browser editing command preserves the textarea's native undo history.
      if (textarea.ownerDocument.activeElement === textarea && textarea.ownerDocument.execCommand?.("insertText", false, text)) return;
      textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, "end");
      changed();
    }, options.onUnreadableClipboard, false, {
      unavailable: () => options.onAttachmentCopyUnavailable?.(),
      unresolved: () => options.onUnresolvedDraftAttachment?.(),
      selection: () => ({ text: textarea.value.slice(textarea.selectionStart, textarea.selectionEnd),
        cut: () => {
          if (textarea.ownerDocument.activeElement === textarea && textarea.ownerDocument.execCommand?.("delete", false)) return;
          textarea.setRangeText("", textarea.selectionStart, textarea.selectionEnd, "end");
          changed();
        } }),
    });
    const changed = () => { attachments.update(() => textarea.value); options.onChange(); };
    textarea.addEventListener("input", changed);
    const key = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") options.onModEnter(event); };
    textarea.addEventListener("keydown", key);
    return { getValue: () => textarea.value, getAttachments: text => attachments.snapshot(text), setValue: (value, cursorOffset) => {
      textarea.value = value;
      if (cursorOffset !== undefined) {
        const anchor = value.slice(0, cursorOffset).replace(/\r\n?/g, "\n").length;
        textarea.setSelectionRange(anchor, anchor);
      }
      changed();
    }, focus: () => textarea.focus(), flush: () => textarea.blur(), setReadOnly: value => { textarea.readOnly = value; },
      setPropertiesReadOnly: () => {}, addMetadata: () => false, mountTitle: element => { options.container.prepend(element); },
      dispose: () => { attachments.dispose(); textarea.removeEventListener("input", changed); textarea.removeEventListener("keydown", key); textarea.remove(); } };
  }
}
