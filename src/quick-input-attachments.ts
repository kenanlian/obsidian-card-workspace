/** Recognize draft Markdown links. Callers only resolve URIs minted by their own editor. */
export interface DraftAttachmentReference {
  from: number;
  to: number;
  uri: string;
  label: string;
  embed: boolean;
}

export function draftAttachmentReferences(text: string): DraftAttachmentReference[] {
  if (!text.includes("card-workspace-draft:")) return [];
  const refs: DraftAttachmentReference[] = [];
  const pattern = /(!?)\[((?:\\.|[^\]\\\n])*)\]\(<?(card-workspace-draft:[\w-]+)>?\)/g;
  for (const match of text.matchAll(pattern)) {
    refs.push({ from: match.index, to: match.index + match[0].length, uri: match[3],
      label: match[2].replace(/\\(.)/g, "$1"), embed: !!match[1] });
  }
  return refs;
}

export function draftAttachmentLabel(filename: string): string {
  return filename.replace(/[[\]\\]/g, character => "\\" + character);
}

/** Markdown examples may quote a draft URI. Only active link destinations require draft bytes. */
export function hasPrivateDraftReference(text: string): boolean {
  if (!/card-workspace-draft:/i.test(text)) return false;
  const outsideHtmlCode = text.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  let fence: string | undefined;
  const prose = outsideHtmlCode.split(/\r?\n/).map(line => {
    const delim = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (delim && delim[1][0] === fence[0] && delim[1].length >= fence.length && !delim[2].trim()) fence = undefined;
      return "";
    }
    if (delim) { fence = delim[1]; return ""; }
    return line;
  }).join("\n").replace(/(`+)(?!`)[\s\S]*?\1(?!`)/g, "");
  return /card-workspace-draft:[\w-]+/i.test(prose);
}
