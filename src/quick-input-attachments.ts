/** Recognize draft Markdown links. Callers only resolve URIs minted by their own editor. */
export interface DraftAttachmentReference {
  from: number;
  to: number;
  uri: string;
  label: string;
  embed: boolean;
}

export function draftAttachmentReferences(text: string): DraftAttachmentReference[] {
  if (!text.includes("(card-workspace-draft:")) return [];
  const refs: DraftAttachmentReference[] = [];
  const pattern = /(!?)\[((?:\\.|[^\]\\\n])*)\]\((card-workspace-draft:[\w-]+)\)/g;
  for (const match of text.matchAll(pattern)) {
    refs.push({ from: match.index, to: match.index + match[0].length, uri: match[3],
      label: match[2].replace(/\\(.)/g, "$1"), embed: !!match[1] });
  }
  return refs;
}

export function draftAttachmentLabel(filename: string): string {
  return filename.replace(/[[\]\\]/g, character => "\\" + character);
}
