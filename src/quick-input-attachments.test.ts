import { expect, it } from "vitest";
import { hasPrivateDraftReference } from "./quick-input-attachments";

const uri = "card-workspace-draft:64b92d44-ec18-48e3-b147-c3eb2bf0a409";
it.each([uri, `![shot](<${uri}>)`, `[key]: ${uri}`, `<img src="${uri}">`, `<a href='${uri}'>photo</a>`])(
  "recognizes orphaned draft references in %s", source => expect(hasPrivateDraftReference(source)).toBe(true),
);
it.each(["\u0060" + uri + "\u0060", "~~~markdown\n" + uri + "\n~~~", `<pre><code>${uri}</code></pre>`, `<code>${uri}</code>`])(
  "preserves literal code examples in %s", source => expect(hasPrivateDraftReference(source)).toBe(false),
);

it.each([
  "\\` literal ![missing](" + uri + ") `",
  "unmatched `\n\n![missing](" + uri + ")\n\n`",
  "```invalid`info\n![missing](" + uri + ")",
  "``x`` ![missing](card-workspace-draft:)",
])("keeps broken attachment links visible to validation next to literal backticks", source => {
  expect(hasPrivateDraftReference(source)).toBe(true);
});
