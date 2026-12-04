import { draftAttachmentReferences, hasPrivateDraftReference } from "../quick-input-attachments";

export interface DraftClipboardSelection {
  text: string;
  cut: () => void;
}

export function preparePortableAttachment(file: File, name: string, encoded: (url: string) => void): FileReader {
  const reader = new FileReader();
  reader.onload = () => {
    const raw = String(reader.result);
    const mime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(file.type) ? file.type : "application/octet-stream";
    const filename = encodeURIComponent(name).replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16));
    encoded(`data:${mime};name=${filename};size=${file.size};base64,${raw.slice(raw.indexOf(",") + 1)}`);
  };
  reader.readAsDataURL(file);
  return reader;
}

/** Data URLs are independently decodable by ordinary editors, after every draft and the plugin have closed. */
export function importPortableAttachments(markdown: string, stage: (file: File, portable: string) => string): string | null {
  if (!markdown.includes(";name=") || !markdown.includes(";base64,")) return null;
  const files = new Map<string, File>();
  // Match the complete destination, never a prefix of an incomplete or malformed payload.
  const link = /(\]\(<?)(data:([\w.+-]+\/[\w.+-]+);name=([^;()<>\s]+);size=(\d+);base64,([A-Za-z0-9+/=]*))(?=>?\))/g;
  const starts = [...markdown.matchAll(/\]\(<?data:[\w.+-]+\/[\w.+-]+;name=[^;()<>\s]+;size=\d+;base64,/g)];
  const matches = [...markdown.matchAll(link)];
  if (starts.length !== matches.length) throw new Error("Incomplete portable attachment");
  for (const [, , url, mime, name, size, bytes] of matches) {
    if (files.has(url)) continue;
    const binary = atob(bytes);
    if (binary.length !== Number(size) || bytes.length !== 4 * Math.ceil(binary.length / 3)) throw new Error("Invalid portable attachment");
    const data = new Uint8Array(binary.length);
    for (let index = 0; index < data.length; index++) data[index] = binary.charCodeAt(index);
    files.set(url, new File([data], decodeURIComponent(name), { type: mime }));
  }
  if (!files.size) return null;
  const uris = new Map([...files].map(([url, file]) => [url, stage(file, url)]));
  return markdown.replace(link, (_match, prefix: string, url: string) => prefix + uris.get(url)!);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The mobile source textarea has no native rich-text serializer. */
function sourceHtml(text: string, resolve: (uri: string) => string | undefined): string {
  let offset = 0, html = "";
  for (const ref of draftAttachmentReferences(text)) {
    if (!resolve(ref.uri)) continue;
    html += escapeHtml(text.slice(offset, ref.from));
    html += ref.embed ? `<img src="${ref.uri}" alt="${escapeHtml(ref.label)}">`
      : `<a href="${ref.uri}">${escapeHtml(ref.label)}</a>`;
    offset = ref.to;
  }
  return "<!-- obsidian --><p>" + (html + escapeHtml(text.slice(offset))).replace(/\n/g, "<br>") + "</p>";
}

/** Preserve the source editor’s native text flavors, replacing private URIs in each. */
export function portableClipboardFormats(text: string, native: DataTransfer | undefined,
  resolve: (uri: string) => string | undefined): Map<string, string> {
  const formats = new Map<string, string>();
  for (const type of Array.from(native?.types ?? [])) {
    if (type.startsWith("text/")) formats.set(type, native!.getData(type));
  }
  if (!formats.get("text/plain")) formats.set("text/plain", text);
  if (!formats.get("text/markdown")) formats.set("text/markdown", text);
  if (!formats.get("text/html")) formats.set("text/html", sourceHtml(text, resolve));
  for (const [type, input] of formats) {
    const portable = input.replace(/card-workspace-draft:[\w-]+/g, uri => resolve(uri) ?? uri);
    if (hasPrivateDraftReference(portable)) throw new Error("Attachment clipboard data unavailable");
    formats.set(type, portable);
  }
  return formats;
}
