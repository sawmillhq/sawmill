// A drawn block's view (drawn.ts): its drawing, or its source as code; the
// caption under the drawing (drawnCaption.ts); and its header's buttons:
// code or drawing, copy, caption, download, and for a diagram, expand.
import type { Node } from "@milkdown/kit/prose/model";
import { NodeSelection } from "@milkdown/kit/prose/state";
import type { Decoration, EditorView, NodeView } from "@milkdown/kit/prose/view";
import { copyButton, svg } from "./code/tools.ts";
import { closeCode, downloadDrawn, isDrawn, openCode, textNear, viewDiagram } from "./drawn.ts";
import { type DrawnKind, setCaption, splitCaption } from "./drawnCaption.ts";

const CODE_ICON = svg('<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>');
const DIAGRAM_ICON = svg('<rect x="3" y="3" width="8" height="8" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect x="13" y="13" width="8" height="8" rx="2"/>');
const EQUATION_ICON = svg('<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>');
// As an image's tools (imageView.ts).
const CAPTION_ICON = svg('<rect width="18" height="14" x="3" y="5" rx="2" ry="2"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>');
const DOWNLOAD_ICON = svg('<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>');
const EXPAND_ICON = svg('<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>');

/** A button in a drawn block's header. */
function tool(doc: Document, label: string, icon: string, onClick: () => void): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "page-drawn-tool";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = icon;
  button.addEventListener("mousedown", (e) => e.preventDefault()); // keep the cursor where it is
  button.addEventListener("click", onClick);
  return button;
}

const KINDS = {
  diagram: { label: "diagram", icon: DIAGRAM_ICON, className: "page-diagram-block" },
  equation: { label: "equation", icon: EQUATION_ICON, className: "page-math-block" },
};

export interface DrawnOptions {
  kind: DrawnKind;
  /** Draws the source `code` (without its caption) into `element`; `typing` while it's being typed. */
  draw: (element: HTMLElement, code: string, typing: boolean) => void;
}

const showingCode = (decorations: readonly Decoration[]) =>
  decorations.some((d) => (d.spec as { showingCode?: boolean }).showingCode);

export class DrawnSource implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private header: HTMLElement;
  private toggle: HTMLButtonElement;
  private drawing: HTMLElement;
  private caption: HTMLTextAreaElement;
  /** The caption field shows while it's empty only after "Caption" was clicked. */
  private captioning = false;
  private stopCopy: () => void;
  private code = false;

  constructor(
    private node: Node,
    private view: EditorView,
    private getPos: () => number | undefined,
    decorations: readonly Decoration[],
    private options: DrawnOptions,
  ) {
    const doc = view.dom.ownerDocument;
    const kind = KINDS[options.kind];
    this.dom = doc.createElement("div");
    this.dom.className = `page-code-block page-drawn ${kind.className}`;

    this.header = doc.createElement("div");
    this.header.className = "page-code-header";
    this.header.contentEditable = "false";
    this.toggle = tool(doc, "", "", () => this.switchTo(!this.code));
    this.toggle.classList.add("page-drawn-toggle");
    const copy = copyButton(doc, () => this.node.textContent);
    this.stopCopy = copy.stop;
    // Download and Expand do nothing before it's drawn.
    const drawn = (act: (pos: number) => void) => () => {
      const pos = this.getPos();
      if (pos !== undefined && this.drawing.querySelector("svg, .katex-display")) act(pos);
    };
    const captionTool = tool(doc, "Caption", CAPTION_ICON, () => this.editCaption());
    captionTool.classList.add("page-drawn-caption-tool");
    this.header.append(
      this.toggle,
      copy.button,
      captionTool,
      tool(doc, "Download", DOWNLOAD_ICON, drawn((pos) => void downloadDrawn(view, pos).catch(console.error))),
    );
    if (options.kind === "diagram") this.header.append(tool(doc, "Expand", EXPAND_ICON, drawn((pos) => viewDiagram(view, pos))));

    const pre = doc.createElement("pre");
    this.contentDOM = doc.createElement("code");
    pre.append(this.contentDOM);

    this.drawing = doc.createElement("div");
    this.drawing.className = "page-drawing";
    this.drawing.contentEditable = "false";
    this.drawing.setAttribute("role", "button");
    this.drawing.setAttribute("aria-label", `Edit ${kind.label}`);
    this.drawing.addEventListener("mousedown", (e) => e.preventDefault());
    this.drawing.addEventListener("click", (event) => {
      // A diagram's own links (`click A "https://…"`) would open in the app's window.
      event.preventDefault();
      this.switchTo(true);
    });

    this.caption = doc.createElement("textarea");
    this.caption.className = "page-image-caption page-drawn-caption";
    this.caption.rows = 1;
    this.caption.placeholder = "Add a caption";
    this.caption.addEventListener("input", () => this.captionChanged());
    this.caption.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      this.leaveCaption();
    });
    this.caption.addEventListener("blur", () => {
      this.captioning = false;
      this.show();
    });

    this.dom.append(this.header, pre, this.drawing, this.caption);
    options.draw(this.drawing, this.split(node).body, false);
    this.code = showingCode(decorations);
    this.show();
  }

  private split(node: Node) {
    return splitCaption(this.options.kind, node.textContent);
  }

  private switchTo(code: boolean) {
    const pos = this.getPos();
    if (pos === undefined || !this.view.editable) return;
    this.view.dispatch(code ? openCode(this.view.state, pos)! : closeCode(this.view.state, pos));
    this.view.focus();
  }

  /** The switch's icon, and the caption under the drawing (none under the code, which has it). */
  private show() {
    const kind = KINDS[this.options.kind];
    const label = this.code ? `Show ${kind.label}` : "Show code";
    this.toggle.innerHTML = this.code ? kind.icon : CODE_ICON;
    this.toggle.title = label;
    this.toggle.setAttribute("aria-label", label);
    const caption = this.split(this.node).caption ?? "";
    // Not while it's being typed in: that would move the cursor.
    if (this.caption.ownerDocument.activeElement !== this.caption) this.caption.value = caption;
    this.caption.hidden = this.code || (!caption && !this.captioning);
    this.fitCaption();
  }

  private editCaption() {
    if (!this.view.editable) return;
    if (this.code) this.switchTo(false);
    this.captioning = true;
    this.caption.hidden = false;
    this.caption.focus();
  }

  private captionChanged() {
    // One line: Enter leaves the caption, and a pasted line break becomes a space.
    const caption = this.caption.value.replace(/\s*\n\s*/g, " ");
    if (caption !== this.caption.value) this.caption.value = caption;
    this.fitCaption();
    const pos = this.getPos();
    if (pos !== undefined) this.view.dispatch(setCaption(this.view.state, pos, this.options.kind, caption));
  }

  /** Back to the page: to the text after the block, as from an image's caption. */
  private leaveCaption() {
    this.caption.blur();
    const pos = this.getPos();
    if (pos === undefined) return;
    const { state } = this.view;
    const near = textNear(state, pos + this.node.nodeSize, 1);
    this.view.dispatch(state.tr.setSelection(near ?? NodeSelection.create(state.doc, pos)).scrollIntoView());
    this.view.focus();
  }

  private fitCaption() {
    if (this.caption.hidden) return;
    this.caption.style.height = "auto";
    if (this.caption.scrollHeight) this.caption.style.height = `${this.caption.scrollHeight}px`;
  }

  update(node: Node, decorations: readonly Decoration[]): boolean {
    // A code block that's no longer in `mermaid` gets a code block's view.
    if (node.type !== this.node.type || !isDrawn(node)) return false;
    const body = this.split(node).body;
    // A caption typed changes the source, not the drawing.
    if (body !== this.split(this.node).body) this.options.draw(this.drawing, body, true);
    this.node = node;
    this.code = showingCode(decorations);
    this.show();
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target as HTMLElement;
    return this.header.contains(target) || this.drawing.contains(target) || target === this.caption;
  }

  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: globalThis.Node }): boolean {
    if (mutation.type === "selection") return false;
    const target = mutation.target;
    return (
      this.header.contains(target) ||
      this.drawing.contains(target) ||
      target === this.caption ||
      (mutation.type === "attributes" && target === this.dom)
    );
  }

  destroy() {
    this.stopCopy();
  }
}
