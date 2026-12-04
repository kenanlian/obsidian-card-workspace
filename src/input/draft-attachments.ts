import type { QuickInputAttachment } from "../note-input";
import { draftAttachmentLabel, draftAttachmentReferences } from "../quick-input-attachments";

/** Pasted files only exist in this editor until a frozen submission takes its own references. */
export class DraftAttachments {
  private readonly staged = new Map<string, QuickInputAttachment>();
  private readonly urls = new Map<string, string>();
  private readonly previews = new Map<string, HTMLImageElement>();
  private strip: HTMLElement | null = null;
  private readonly paste: (event: ClipboardEvent) => void;

  constructor(private readonly container: HTMLElement, private readonly body: HTMLElement,
    canPaste: () => boolean, insert: (text: string) => void, unreadable?: () => void, private readonly inline = false) {
    this.paste = event => {
      if (!event.composedPath().includes(body)) return;
      const data = event.clipboardData;
      const items = Array.from(data?.items ?? []);
      const fileItems = items.filter(item => item.kind === "file");
      const files = Array.from(data?.files ?? []);
      if (!fileItems.length && !files.length) {
        const formats = [...Array.from(data?.types ?? []), ...items.map(item => item.type)];
        if (formats.some(type => type.startsWith("text/")) || data?.getData?.("text/plain") || data?.getData?.("text/html")) return;
        // With opaque native clipboard data macOS can still call Obsidian's vault-writing file fallback.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (canPaste()) unreadable?.();
        return;
      }
      // Host Markdown paste handlers may immediately persist clipboard images.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!canPaste()) return;
      const markers: string[] = [];
      for (const file of files.length ? files : fileItems.map(item => item.getAsFile())) {
        if (!file) continue;
        const ext = file.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
        const basename = file.name.split(/[/\\]/).pop() ?? "";
        const filename = Array.from(basename, char => char.charCodeAt(0) < 32 || '<>:"|?*'.includes(char) ? "-" : char)
          .join("").replace(/^\.+/, "").trim() || `attachment.${ext}`;
        const uri = `card-workspace-draft:${crypto.randomUUID()}`;
        this.staged.set(uri, { uri, filename, blob: file });
        markers.push(`${file.type.startsWith("image/") ? "!" : ""}[${draftAttachmentLabel(filename)}](${uri})`);
      }
      if (markers.length) insert(markers.join("\n"));
      else unreadable?.();
    };
    container.addEventListener("paste", this.paste, true);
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
    if (this.inline) return;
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
    this.container.removeEventListener("paste", this.paste, true);
    const urlApi = this.container.ownerDocument.defaultView?.URL;
    for (const url of this.urls.values()) urlApi?.revokeObjectURL(url);
    this.urls.clear();
    this.previews.clear();
    this.staged.clear();
    this.strip?.remove();
  }
}
