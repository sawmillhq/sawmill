// Blocks drawn from their source: a block of math, and a Mermaid diagram (a
// code block in `mermaid`). The source is what's in the page; while the
// cursor is in the block it shows, as code, with the drawing under it, and
// elsewhere only the drawing shows. A click on the drawing, or an arrow key
// from the block next to it, puts the cursor in the source.
import type { Node } from "@milkdown/kit/prose/model";
import { Plugin, Selection, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@milkdown/kit/prose/view";

/** Whether `node` is drawn from its source. */
export function isDrawn(node: Node): boolean {
  if (node.type.name === "math_block") return true;
  return node.type.name === "code_block" && isDiagramLanguage(node.attrs.language as string);
}

export const isDiagramLanguage = (language: string | null | undefined) => language?.trim().toLowerCase() === "mermaid";

/**
 * The element a drawn block shows its drawing in, under the source. A click
 * on it puts the cursor at the end of the source.
 */
export function drawingElement(view: EditorView, getPos: () => number | undefined, label: string): HTMLElement {
  const drawing = view.dom.ownerDocument.createElement("div");
  drawing.className = "page-drawing";
  drawing.contentEditable = "false";
  drawing.setAttribute("role", "button");
  drawing.setAttribute("aria-label", `Edit ${label.toLowerCase()}`);
  drawing.addEventListener("mousedown", (event) => event.preventDefault());
  drawing.addEventListener("click", (event) => {
    // A diagram's own links (`click A "https://…"`) would open in the app's window.
    event.preventDefault();
    const pos = getPos();
    const node = pos === undefined ? null : view.state.doc.nodeAt(pos);
    if (pos === undefined || !node || !view.editable) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + node.nodeSize - 1)));
    view.focus();
  });
  return drawing;
}

export interface DrawnOptions {
  className: string;
  /** Draws the source `text` into `element`. */
  draw: (element: HTMLElement, text: string) => void;
  /** What the block is, for screen readers ("Equation"). */
  label: string;
}

/** A drawn block's view: its source as code, and the drawing under it. */
export class DrawnSource implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private pre: HTMLElement;
  private drawing: HTMLElement;

  constructor(
    private node: Node,
    view: EditorView,
    getPos: () => number | undefined,
    private options: DrawnOptions,
  ) {
    const doc = view.dom.ownerDocument;
    this.dom = doc.createElement("div");
    this.dom.className = `${options.className} page-drawn`;
    this.pre = doc.createElement("pre");
    this.contentDOM = doc.createElement("code");
    this.pre.append(this.contentDOM);
    this.drawing = drawingElement(view, getPos, options.label);
    this.dom.append(this.pre, this.drawing);
    options.draw(this.drawing, node.textContent);
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type) return false;
    if (node.textContent !== this.node.textContent) this.options.draw(this.drawing, node.textContent);
    this.node = node;
    return true;
  }

  stopEvent(event: Event): boolean {
    return this.drawing.contains(event.target as HTMLElement);
  }

  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: globalThis.Node }): boolean {
    if (mutation.type === "selection") return false;
    return this.drawing.contains(mutation.target) || (mutation.type === "attributes" && mutation.target === this.dom);
  }
}

const ARROWS: Record<string, { dir: "up" | "down" | "left" | "right"; forward: boolean }> = {
  ArrowUp: { dir: "up", forward: false },
  ArrowDown: { dir: "down", forward: true },
  ArrowLeft: { dir: "left", forward: false },
  ArrowRight: { dir: "right", forward: true },
};

/**
 * Marks the drawn block the cursor is in as `editing`, which shows its
 * source; and moves the cursor into a drawn block from the one next to it
 * with the arrow keys, as its hidden source can't be reached otherwise.
 */
export function drawnBlocksPlugin(): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const { $from, $to } = state.selection;
        const block = $from.parent;
        if (!block.isTextblock || !$from.sameParent($to) || !isDrawn(block)) return null;
        const pos = $from.before();
        return DecorationSet.create(state.doc, [Decoration.node(pos, pos + block.nodeSize, { class: "editing" })]);
      },
      handleKeyDown(view, event) {
        const arrow = ARROWS[event.key];
        if (!arrow || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
        const { selection } = view.state;
        if (!selection.empty || !selection.$head.parent.isTextblock || !view.endOfTextblock(arrow.dir)) return false;
        const { $head } = selection;
        const edge = view.state.doc.resolve(arrow.forward ? $head.after() : $head.before());
        const next = Selection.findFrom(edge, arrow.forward ? 1 : -1, true);
        if (!next || !isDrawn(next.$head.parent)) return false;
        const start = next.$head.start();
        const at = arrow.forward ? start : start + next.$head.parent.content.size;
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)).scrollIntoView());
        return true;
      },
    },
  });
}
