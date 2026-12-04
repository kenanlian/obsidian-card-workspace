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

// Only skip a code span when an unescaped opener has an equal-length closer
// on the same line. An unmatched backtick must not hide a broken attachment.
function hasPrivateLinkInLine(line: string): boolean {
  const scheme = /card-workspace-draft:/i;
  if (!scheme.test(line)) return false;
  const ticks = [...line.matchAll(/`+/g)];
  let start = 0;
  for (let i = 0; i < ticks.length; i++) {
    const open = ticks[i];
    let backslashes = 0;
    for (let pos = open.index - 1; pos >= 0 && line[pos] === "\\"; pos--) backslashes++;
    if (backslashes % 2) continue;
    let close = i + 1;
    while (close < ticks.length && ticks[close][0].length !== open[0].length) close++;
    if (close === ticks.length) continue;
    if (scheme.test(line.slice(start, open.index))) return true;
    start = ticks[close].index + ticks[close][0].length;
    i = close;
  }
  return scheme.test(line.slice(start));
}

/** Markdown examples may quote a draft URI. Other occurrences need their source bytes. */
export function hasPrivateDraftReference(text: string): boolean {
  if (!/card-workspace-draft:/i.test(text)) return false;
  const outsideHtmlCode = text.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  let fence: string | undefined;
  for (const line of outsideHtmlCode.split(/\r?\n/)) {
    const delim = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (delim && delim[1][0] === fence[0] && delim[1].length >= fence.length && !delim[2].trim()) fence = undefined;
      continue;
    }
    if (delim && !(delim[1][0] === "`" && delim[2].includes("`"))) {
      fence = delim[1];
      continue;
    }
    if (hasPrivateLinkInLine(line)) return true;
  }
  return false;
}
