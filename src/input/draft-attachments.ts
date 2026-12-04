import { htmlToMarkdown } from "obsidian";
import { importPortableAttachments, portableClipboardFormats, preparePortableAttachment, type DraftClipboardSelection } from "./draft-attachment-clipboard";
import type { QuickInputAttachment } from "../note-input";
import { draftAttachmentLabel, draftAttachmentReferences, hasPrivateDraftReference } from "../quick-input-attachments";

interface AttachmentEditing {
  canEdit(): boolean;
  insert(text: string): void;
  selection(): DraftClipboardSelection;
  onUnreadable?: () => void;
  onCopyUnavailable?: () => void;
  onUnresolved?: () => void;
  inline: boolean;
}

/** Pasted files only exist in this editor until a frozen submission takes its own references. */
export class DraftAttachments {
  private readonly staged = new Map<string, QuickInputAttachment>();
  private readonly urls = new Map<string, string>();
  private readonly previews = new Map<string, HTMLImageElement>();
  private strip: HTMLElement | null = null;
  private readonly portable = new Map<string, string>();
  private readonly readers = new Set<FileReader>();
  private nativeCopy: Event | null = null;
  private readonly copy: (event: ClipboardEvent) => void;
  private readonly paste: (event: ClipboardEvent) => void;

  constructor(private readonly container: HTMLElement, body: HTMLElement, private readonly editing: AttachmentEditing) {
    this.paste = event => {
      if (!event.composedPath().includes(body)) return;
      const data = event.clipboardData;
      const items = Array.from(data?.items ?? []);
      const fileItems = items.filter(item => item.kind === "file");
      const files = Array.from(data?.files ?? []);
      if (!fileItems.length && !files.length) {
        const markdown = data?.getData?.("text/markdown") || data?.getData?.("text/plain") || "";
        const html = data?.getData?.("text/html") ?? "";
        if (hasPrivateDraftReference(markdown) || hasPrivateDraftReference(html)) {
          event.preventDefault(); event.stopImmediatePropagation();
          if (editing.canEdit()) editing.onUnresolved?.();
          return;
        }
        if (markdown.includes(";size=") || html.includes(";size=")) {
          let imported: string | null;
          try {
            const source = markdown.includes(";size=") ? markdown : htmlToMarkdown(html);
            imported = editing.canEdit() ? importPortableAttachments(source, (file, url) => this.stage(file, url).uri) : "";
          } catch {
            event.preventDefault(); event.stopImmediatePropagation(); editing.onUnreadable?.(); return;
          }
          if (imported !== null) {
            event.preventDefault(); event.stopImmediatePropagation();
            if (imported) editing.insert(imported);
            return;
          }
        }
        const formats = [...Array.from(data?.types ?? []), ...items.map(item => item.type)];
        if (formats.some(type => type.startsWith("text/")) || data?.getData?.("text/plain") || data?.getData?.("text/html")) return;
        // With opaque native clipboard data macOS can still call Obsidian's vault-writing file fallback.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (editing.canEdit()) editing.onUnreadable?.();
        return;
      }
      // Host Markdown paste handlers may immediately persist clipboard images.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!editing.canEdit()) return;
      const markers: string[] = [];
      for (const file of files.length ? files : fileItems.map(item => item.getAsFile())) {
        if (!file) continue;
        const { filename, uri } = this.stage(file);
        markers.push(`${file.type.startsWith("image/") ? "!" : ""}[${draftAttachmentLabel(filename)}](${uri})`);
      }
      if (markers.length) editing.insert(markers.join("\n"));
      else editing.onUnreadable?.();
    };
    this.copy = event => {
      if (event === this.nativeCopy || !event.composedPath().includes(body)) return;
      const selection = editing.selection();
      if (!selection.text.includes("card-workspace-draft:")) return;
      if (![...this.staged.keys()].some(uri => selection.text.includes(uri)) && !hasPrivateDraftReference(selection.text)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const data = event.clipboardData;
      try {
        if (!data) throw new Error("Clipboard unavailable");
        const win = container.ownerDocument.defaultView!;
        let native: DataTransfer | undefined;
        if (editing.inline && typeof win.DataTransfer === "function" && typeof win.ClipboardEvent === "function") {
          native = new win.DataTransfer();
          this.nativeCopy = new win.ClipboardEvent("copy", { clipboardData: native, bubbles: true, cancelable: true });
          body.dispatchEvent(this.nativeCopy);
        }
        const formats = portableClipboardFormats(selection.text, native, uri => this.portable.get(uri));
        data.clearData();
        for (const [type, value] of formats) {
          data.setData(type, value);
          if (data.getData(type) !== value) throw new Error("Incomplete clipboard transfer");
        }
        if (event.type === "cut" && editing.canEdit()) selection.cut();
      } catch {
        data?.clearData();
        editing.onCopyUnavailable?.();
      } finally { this.nativeCopy = null; }
    };
    container.addEventListener("copy", this.copy, true);
    container.addEventListener("cut", this.copy, true);
    container.addEventListener("paste", this.paste, true);
  }

  private stage(file: File, portable?: string): QuickInputAttachment {
    const ext = file.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
    const basename = file.name.split(/[/\\]/).pop() ?? "";
    const filename = Array.from(basename, char => char.charCodeAt(0) < 32 || '<>:"|?*'.includes(char) ? "-" : char)
      .join("").replace(/^\.+/, "").trim() || `attachment.${ext}`;
    const uri = `card-workspace-draft:${crypto.randomUUID()}`;
    const attachment = { uri, filename, blob: file };
    this.staged.set(uri, attachment);
    if (portable) this.portable.set(uri, portable);
    else {
      // Copy events must fill their DataTransfer synchronously. Encode in the background at paste time.
      const reader = preparePortableAttachment(file, filename, url => this.portable.set(uri, url));
      this.readers.add(reader);
      reader.onloadend = () => this.readers.delete(reader);
    }
    return attachment;
  }

  get empty(): boolean { return !this.staged.size; }

  snapshot(text: string): QuickInputAttachment[] {
    if (this.empty) return [];
    const referenced = new Set(draftAttachmentReferences(text).map(ref => ref.uri));
    return [...this.staged.values()].filter(item => referenced.has(item.uri));
  }

  imageUrl(uri: string): string | undefined {
    const blob = this.staged.get(uri)?.blob;
    const urlApi = this.container.ownerDocument.defaultView?.URL;
    if (!blob?.type.startsWith("image/") || !urlApi?.createObjectURL) return;
    let url = this.urls.get(uri);
    if (!url) { url = urlApi.createObjectURL(blob); this.urls.set(uri, url); }
    return url;
  }

  update(getText: () => string): void {
    if (this.empty) return;
    const references = draftAttachmentReferences(getText()).filter(ref => ref.embed);
    const visible = new Set(references.map(ref => ref.uri));
    for (const [uri, url] of this.urls) {
      if (visible.has(uri)) continue;
      this.previews.get(uri)?.remove();
      this.previews.delete(uri);
      this.container.ownerDocument.defaultView?.URL.revokeObjectURL(url);
      this.urls.delete(uri);
    }
    if (this.editing.inline) return;
    for (const ref of references) {
      const url = this.imageUrl(ref.uri);
      if (!url) continue;
      let image = this.previews.get(ref.uri);
      if (!image) {
        this.strip ??= this.container.createDiv({ cls: "fce-draft-image-previews" });
        image = this.strip.createEl("img", { attr: { src: url } });
        this.previews.set(ref.uri, image);
      }
      image.alt = ref.label;
    }
    if (this.strip && !this.previews.size) { this.strip.remove(); this.strip = null; }
  }

  dispose(): void {
    this.container.removeEventListener("copy", this.copy, true);
    this.container.removeEventListener("cut", this.copy, true);
    for (const reader of this.readers) reader.abort();
    this.readers.clear();
    this.portable.clear();
    this.container.removeEventListener("paste", this.paste, true);
    const urlApi = this.container.ownerDocument.defaultView?.URL;
    for (const url of this.urls.values()) urlApi?.revokeObjectURL(url);
    this.urls.clear();
    this.previews.clear();
    this.staged.clear();
    this.strip?.remove();
  }
}
