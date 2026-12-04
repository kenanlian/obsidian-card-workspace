import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { draftAttachmentReferences } from "../quick-input-attachments";
import type { DraftAttachments } from "./draft-attachments";

class DraftImage extends WidgetType {
  constructor(private readonly url: string, private readonly alt: string) { super(); }
  eq(other: DraftImage): boolean { return this.url === other.url && this.alt === other.alt; }
  toDOM(view: EditorView): HTMLElement {
    const img = view.dom.ownerDocument.defaultView!.createFragment().createEl("img");
    img.className = "fce-draft-image-preview";
    img.alt = this.alt;
    img.onload = () => {
      img.onload = null;
      view.requestMeasure();
    };
    img.src = this.url;
    return img;
  }
  destroy(dom: HTMLElement): void { dom.onload = null; }
}

/** The source stays editable beside the preview, including an image's alt text. */
export function draftAttachmentPreviews(getAttachments: () => DraftAttachments | undefined) {
  return EditorView.decorations.compute(["doc"], state => {
    const staged = getAttachments();
    if (!staged || staged.empty) return Decoration.none;
    const widgets = draftAttachmentReferences(state.doc.toString()).flatMap(ref => {
      const url = ref.embed ? staged.imageUrl(ref.uri) : undefined;
      return url ? [Decoration.widget({ widget: new DraftImage(url, ref.label), side: 1 }).range(ref.to)] : [];
    });
    return Decoration.set(widgets);
  });
}
