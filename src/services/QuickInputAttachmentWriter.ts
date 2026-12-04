import { TFile, type App } from "obsidian";
import { draftAttachmentReferences } from "../quick-input-attachments";
import type { QuickInputAttachment } from "../note-input";

interface AttachmentSlot {
  attachment: QuickInputAttachment;
  path?: string;
  file?: TFile;
}

/** Runtime only. A rejection can mean the bytes reached disk before Obsidian reported failure. */
export class QuickInputAttachmentBatch {
  readonly slots: AttachmentSlot[];
  notePath?: string;
  constructor(attachments: readonly QuickInputAttachment[]) {
    this.slots = attachments.map(attachment => ({ attachment }));
  }
  get paths(): string[] { return this.slots.flatMap(slot => slot.path ? [slot.file?.path ?? slot.path] : []); }
}

export class QuickInputAttachmentError extends Error {
  constructor(readonly paths: string[], readonly reason: unknown) { super(String(reason)); }
}

export class QuickInputAttachmentWriter {
  // Path allocation is advisory. Serialize our own allocations, and exclusively create against external writers.
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly app: App) {}

  prepare(batch: QuickInputAttachmentBatch, notePath: string, content: string): Promise<string> {
    const work = this.queue.catch(() => undefined).then(async () => {
      if (batch.notePath && batch.notePath !== notePath) throw new Error("Attachment destination changed");
      batch.notePath = notePath;
      const slots = new Map(batch.slots.map(slot => [slot.attachment.uri, slot]));
      const refs = draftAttachmentReferences(content);
      let offset = 0, text = "";
      for (const ref of refs) {
        const slot = slots.get(ref.uri);
        if (!slot) continue;
        const file = await this.resolveFile(slot, notePath);
        // Keep edited labels and honor the vault's link format and relative-path preferences.
        const link = ref.label === slot.attachment.filename
          ? this.app.fileManager.generateMarkdownLink(file, notePath)
          : this.app.fileManager.generateMarkdownLink(file, notePath, "", ref.label);
        text += content.slice(offset, ref.from) + (ref.embed ? "!" : "") + link.replace(/^!/, "");
        offset = ref.to;
      }
      text += content.slice(offset);
      return text;
    });
    this.queue = work.then(() => undefined, () => undefined);
    return work;
  }

  private async resolveFile(slot: AttachmentSlot, notePath: string): Promise<TFile> {
    const { vault, fileManager } = this.app;
    if (slot.file) {
      if (slot.file.path !== slot.path || vault.getAbstractFileByPath(slot.file.path) !== slot.file) throw new Error("Saved attachment is unavailable");
      return slot.file;
    }
    const data = await slot.attachment.blob.arrayBuffer();
    if (slot.path) {
      const existing = vault.getAbstractFileByPath(slot.path);
      if (existing) {
        if (!(existing instanceof TFile)) throw new Error("Attachment path changed");
        const original = new Uint8Array(data);
        const actual = new Uint8Array(await vault.readBinary(existing));
        if (actual.length !== original.length || !actual.every((byte, index) => byte === original[index])) {
          throw new Error("Attachment content changed");
        }
        // A previous createBinary may have succeeded before rejecting. Reuse only identical bytes.
        slot.file = existing;
        return existing;
      }
    } else {
      let path = await fileManager.getAvailablePathForAttachment(slot.attachment.filename, notePath);
      if (path.toLowerCase() === notePath.toLowerCase()) {
        path = await fileManager.getAvailablePathForAttachment("attachment-" + slot.attachment.filename, notePath);
      }
      slot.path = path;
    }
    slot.file = await vault.createBinary(slot.path, data);
    return slot.file;
  }
}
