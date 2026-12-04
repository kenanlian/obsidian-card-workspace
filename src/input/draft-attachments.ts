import type { QuickInputAttachment } from "../note-input";

/** Pasted files only exist in this editor until a frozen submission takes its own references. */
export class DraftAttachments {
  private readonly staged = new Map<string, QuickInputAttachment>();
  private readonly previews = new Map<string, { url: string; image: HTMLImageElement }>();
  private strip: HTMLElement | null = null;
  private readonly paste: (event: ClipboardEvent) => void;

  constructor(private readonly container: HTMLElement, private readonly body: HTMLElement,
    canPaste: () => boolean, insert: (text: string) => void) {
    this.paste = event => {
      if (!event.composedPath().includes(body)) return;
      const data = event.clipboardData;
      if (!data) return;
      const items = Array.from(data.items ?? []).filter(item => item.kind === "file");
      const files = Array.from(data.files ?? []);
      if (!items.length && !files.length) return;
      // Host Markdown paste handlers may immediately persist clipboard images.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!canPaste()) return;
      const markers: string[] = [];
      for (const file of files.length ? files : items.map(item => item.getAsFile())) {
        if (!file) continue;
        const ext = file.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
        const filename = file.name.split(/[/\\]/).pop()?.replace(/[<>:"|?*\u0000-\u001f]/g, "-").replace(/^\.+/, "").trim() || `attachment.${ext}`;
        const id = crypto.randomUUID();
        const label = filename.replace(/[\[\]\\]/g, "-");
        const marker = `![${label}](card-workspace-draft:${id})`;
        this.staged.set(marker, { marker, filename, blob: file });
        markers.push(marker);
      }
      if (markers.length) insert(markers.join("\n"));
    };
    container.addEventListener("paste", this.paste, true);
  }

  snapshot(text: string): QuickInputAttachment[] {
    return [...this.staged.values()].filter(item => text.includes(item.marker));
  }

  update(getText: () => string): void {
    if (!this.staged.size) return;
    const urlApi = this.container.ownerDocument.defaultView?.URL;
    if (!urlApi?.createObjectURL) return;
    const text = getText();
    for (const { blob, marker, filename } of this.staged.values()) {
      const preview = this.previews.get(marker);
      if (!text.includes(marker)) {
        if (preview) {
          preview.image.remove();
          urlApi.revokeObjectURL(preview.url);
          this.previews.delete(marker);
        }
        continue;
      }
      if (preview || !blob.type.startsWith("image/")) continue;
      this.strip ??= this.container.createDiv({ cls: "fce-draft-image-previews" });
      const url = urlApi.createObjectURL(blob);
      const image = this.strip.createEl("img", { attr: { alt: filename, src: url } });
      this.previews.set(marker, { image, url });
    }
    if (this.strip && !this.previews.size) { this.strip.remove(); this.strip = null; }
  }

  dispose(): void {
    this.container.removeEventListener("paste", this.paste, true);
    const urlApi = this.container.ownerDocument.defaultView?.URL;
    for (const { url } of this.previews.values()) urlApi?.revokeObjectURL(url);
    this.previews.clear();
    this.staged.clear();
    this.strip?.remove();
  }
}
