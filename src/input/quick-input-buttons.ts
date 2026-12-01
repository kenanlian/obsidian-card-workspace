import { Platform } from "obsidian";
import type { NoteInputStrings } from "../i18n/noteInput";
import type { QuickInputTarget } from "./quick-input-session";

export function updateQuickInputSendButton(button: HTMLButtonElement, label: HTMLSpanElement,
  strings: NoteInputStrings, target: QuickInputTarget | null, pending: boolean): void {
  const apple = Platform.isMacOS || Platform.isIosApp;
  const shortcut = apple ? "⌘+↵" : "Ctrl+↵";
  const append = target?.mode === "append";
  const action = pending ? strings.sending : append ? strings.appendNote : strings.send;
  label.textContent = pending || append ? action : shortcut;
  button.setAttribute("aria-label", action);
  button.setAttribute("aria-keyshortcuts", apple ? "Meta+Enter" : "Control+Enter");
  button.title = target?.valid ? (pending ? action : `${action} (${shortcut})`) : strings.invalidQuickInputConfig;
}

/** Shared by the native editor keymap and the draft's DOM controls. */
export function quickInputEscapeHandler(cancel: HTMLButtonElement, canCancel: () => boolean): (event: KeyboardEvent) => boolean {
  return (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.isComposing
      || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !canCancel()) return false;
    event.preventDefault();
    event.stopPropagation();
    cancel.click();
    return true;
  };
}
