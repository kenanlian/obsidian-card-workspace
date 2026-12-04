import { DraftAttachments } from "./draft-attachments";
import { createNativeMarkdownEditor, type NativeMarkdownEditor } from "./native-markdown-editor";
/** Full-source fallback preserves frontmatter and submission when optional native APIs are absent. */
export function createMobileDraftEditor(options: Parameters<typeof createNativeMarkdownEditor>[0]): NativeMarkdownEditor {
  try { return createNativeMarkdownEditor(options); }
  catch {
    options.container.replaceChildren();
    const textarea = options.container.createEl("textarea", { cls: "fce-mobile-draft-source", attr: { placeholder: options.placeholder, "aria-label": options.placeholder } });
    textarea.value = options.initialValue ?? "";
    const replaceSelection = (text: string) => {
      // The browser editing command preserves the textarea's native undo history.
      const command = text ? "insertText" : "delete";
      if (textarea.ownerDocument.activeElement === textarea && textarea.ownerDocument.execCommand?.(command, false, text)) return;
      textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, "end");
      changed();
    };
    const attachments = new DraftAttachments(options.container, textarea, {
      inline: false, canEdit: () => !textarea.readOnly, insert: replaceSelection,
      onUnreadable: options.onUnreadableClipboard,
      onCopyUnavailable: options.onAttachmentCopyUnavailable,
      onUnresolved: options.onUnresolvedDraftAttachment,
      selection: () => ({ text: textarea.value.slice(textarea.selectionStart, textarea.selectionEnd), cut: () => replaceSelection("") }),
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
