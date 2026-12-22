// Blocks drawn from their source: a block of math, and a Mermaid diagram (a
// code block in `mermaid`). The source is what's in the page. A block shows
// either its drawing or its source as code, never both, so the page keeps its
// shape while you read it; a button at the top right (on hover) switches
// between the two, and a click on the drawing shows the code too.
//
// Which blocks show their code isn't part of the page (it would make it
// dirty): it's this plugin's state, shown to the views as decorations. A
// block the cursor is in always shows its code. With the drawing showing,
// the arrow keys select the block whole, and Enter opens its code.
import type { Node } from "@milkdown/kit/prose/model";
import { type EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@milkdown/kit/prose/view";
import { copyButton, svg } from "./code/tools.ts";

/** Whether `node` is a code block in `mermaid`. */
export const isDiagram = (node: Node) => node.type.name === "code_block" && isDiagramLanguage(node.attrs.language as string);

export const isDiagramLanguage = (language: string | null | undefined) => language?.trim().toLowerCase() === "mermaid";

/** Whether `node` is drawn from its source. */
export const isDrawn = (node: Node | null | undefined): node is Node => !!node && (node.type.name === "math_block" || isDiagram(node));

// --- Which blocks show their code ---------------------------------------------

type Meta = { pos: number; code: boolean };

const codeShownKey = new PluginKey<ReadonlySet<number>>("drawnCodeShown");

/** Shows the code (`code`) or the drawing of the drawn block at `pos`. */
export function showCode(tr: Transaction, pos: number, code: boolean): Transaction {
  return tr.setMeta(codeShownKey, { pos, code } satisfies Meta);
}

/** Whether the drawn block at `pos` shows its code. */
export function showsCode(state: EditorState, pos: number): boolean {
  return !!codeShownKey.getState(state)?.has(pos);
}

/** Shows the code of the block at `pos`, with the cursor at its end. */
export function openCode(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (!isDrawn(node)) return null;
  const tr = showCode(state.tr, pos, true);
  return tr.setSelection(TextSelection.create(tr.doc, pos + node.nodeSize - 1)).scrollIntoView();
}

/**
 * The first place for the cursor from `from` in direction `dir`, skipping
 * drawn blocks that show their drawing (a cursor there would open their code).
 */
function textNear(state: EditorState, from: number, dir: 1 | -1): Selection | null {
  let next = Selection.findFrom(state.doc.resolve(from), dir, true);
  while (next && isDrawn(next.$head.parent) && !showsCode(state, next.$head.before())) {
    next = Selection.findFrom(state.doc.resolve(dir > 0 ? next.$head.after() : next.$head.before()), dir, true);
  }
  return next;
}

/**
 * Shows the drawing of the block at `pos`. A cursor in its code moves to the
 * text after the block (or before it); only with no text around is the block
 * selected whole.
 */
function closeCode(state: EditorState, pos: number): Transaction {
  const tr = showCode(state.tr, pos, false);
  const { $from, $to } = state.selection;
  const inside = ($from.depth > 0 && $from.before() === pos) || ($to.depth > 0 && $to.before() === pos);
  if (!inside) return tr;
  const node = state.doc.nodeAt(pos)!;
  const near = textNear(state, pos + node.nodeSize, 1) ?? textNear(state, pos, -1);
  return tr.setSelection(near ? near.map(tr.doc, tr.mapping) : NodeSelection.create(tr.doc, pos));
}

const ARROWS: Record<string, { dir: "up" | "down" | "left" | "right"; forward: boolean }> = {
  ArrowUp: { dir: "up", forward: false },
  ArrowDown: { dir: "down", forward: true },
  ArrowLeft: { dir: "left", forward: false },
  ArrowRight: { dir: "right", forward: true },
};

/**
 * Where an arrow key goes from `from` (the side of a block it leaves by):
 * a drawn block showing its drawing is selected whole, anything else gets
 * the cursor. Null: leave it to ProseMirror.
 */
function arrowTarget(state: EditorState, from: number, forward: boolean): Selection | null {
  const $edge = state.doc.resolve(from);
  const node = forward ? $edge.nodeAfter : $edge.nodeBefore;
  if (isDrawn(node)) {
    const pos = forward ? from : from - node.nodeSize;
    if (!showsCode(state, pos)) return NodeSelection.create(state.doc, pos);
  }
  const next = Selection.findFrom($edge, forward ? 1 : -1, true);
  if (!next || !isDrawn(next.$head.parent)) return null;
  const pos = next.$head.before();
  if (showsCode(state, pos)) return null;
  return NodeSelection.create(state.doc, pos);
}

export function drawnBlocksPlugin(): Plugin<ReadonlySet<number>> {
  return new Plugin<ReadonlySet<number>>({
    key: codeShownKey,
    state: {
      init: () => new Set(),
      apply(tr, shown) {
        let next = new Set<number>();
        for (const pos of shown) {
          const mapped = tr.mapping.mapResult(pos, 1);
          if (!mapped.deleted && isDrawn(tr.doc.nodeAt(mapped.pos))) next.add(mapped.pos);
        }
        const meta = tr.getMeta(codeShownKey) as Meta | undefined;
        if (meta) {
          if (meta.code) next.add(meta.pos);
          else next.delete(meta.pos);
        }
        // The cursor is only ever in code that shows.
        const { $from, $to } = tr.selection;
        if (tr.selection instanceof TextSelection && $from.depth > 0 && isDrawn($from.parent)) next.add($from.before());
        if (tr.selection instanceof TextSelection && $to.depth > 0 && isDrawn($to.parent)) next.add($to.before());
        if (next.size === shown.size && [...next].every((pos) => shown.has(pos))) next = shown as Set<number>;
        return next;
      },
    },
    props: {
      decorations(state) {
        const shown = codeShownKey.getState(state)!;
        if (!shown.size) return null;
        const decorations = [...shown].map((pos) =>
          Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { class: "showing-code" }, { showingCode: true }),
        );
        return DecorationSet.create(state.doc, decorations);
      },
      handleKeyDown(view, event) {
        const { state } = view;
        const { selection } = state;
        const drawnSelected = selection instanceof NodeSelection && isDrawn(selection.node);
        if (event.key === "Enter" && drawnSelected && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
          if (!view.editable) return false;
          view.dispatch(openCode(state, selection.from)!);
          return true;
        }
        const arrow = ARROWS[event.key];
        if (!arrow || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
        let from: number;
        if (drawnSelected) from = arrow.forward ? selection.to : selection.from;
        else if (selection.empty && selection.$head.parent.isTextblock && view.endOfTextblock(arrow.dir)) {
          from = arrow.forward ? selection.$head.after() : selection.$head.before();
        } else return false;
        const target = arrowTarget(state, from, arrow.forward);
        if (!target) {
          if (!drawnSelected) return false;
          // Out of a selected block: to the text next to it, if there is any.
          const near = Selection.findFrom(state.doc.resolve(from), arrow.forward ? 1 : -1, true);
          if (near) view.dispatch(state.tr.setSelection(near).scrollIntoView());
          return true;
        }
        view.dispatch(state.tr.setSelection(target).scrollIntoView());
        return true;
      },
    },
  });
}

// --- The view -------------------------------------------------------------------

const CODE_ICON = svg('<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>');
const DIAGRAM_ICON = svg('<rect x="3" y="3" width="8" height="8" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect x="13" y="13" width="8" height="8" rx="2"/>');
const EQUATION_ICON = svg('<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>');

const KINDS = {
  diagram: { label: "diagram", icon: DIAGRAM_ICON, className: "page-diagram-block" },
  equation: { label: "equation", icon: EQUATION_ICON, className: "page-math-block" },
};

export interface DrawnOptions {
  kind: keyof typeof KINDS;
  /** Draws the source `code` into `element`; `typing` while it's being typed. */
  draw: (element: HTMLElement, code: string, typing: boolean) => void;
}

const showingCode = (decorations: readonly Decoration[]) =>
  decorations.some((d) => (d.spec as { showingCode?: boolean }).showingCode);

/** A drawn block's view: its drawing, or its source as code, and the button that switches. */
export class DrawnSource implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private header: HTMLElement;
  private toggle: HTMLButtonElement;
  private drawing: HTMLElement;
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
    this.toggle = doc.createElement("button");
    this.toggle.type = "button";
    this.toggle.className = "page-drawn-toggle";
    this.toggle.addEventListener("mousedown", (e) => e.preventDefault());
    this.toggle.addEventListener("click", () => this.switchTo(!this.code));
    const copy = copyButton(doc, () => this.node.textContent);
    this.stopCopy = copy.stop;
    this.header.append(this.toggle, copy.button);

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

    this.dom.append(this.header, pre, this.drawing);
    options.draw(this.drawing, node.textContent, false);
    this.setShowing(showingCode(decorations));
  }

  private switchTo(code: boolean) {
    const pos = this.getPos();
    if (pos === undefined || !this.view.editable) return;
    this.view.dispatch(code ? openCode(this.view.state, pos)! : closeCode(this.view.state, pos));
    this.view.focus();
  }

  private setShowing(code: boolean) {
    this.code = code;
    const kind = KINDS[this.options.kind];
    const label = code ? `Show ${kind.label}` : "Show code";
    this.toggle.innerHTML = code ? kind.icon : CODE_ICON;
    this.toggle.title = label;
    this.toggle.setAttribute("aria-label", label);
  }

  update(node: Node, decorations: readonly Decoration[]): boolean {
    // A code block that's no longer in `mermaid` gets a code block's view.
    if (node.type !== this.node.type || !isDrawn(node)) return false;
    if (node.textContent !== this.node.textContent) this.options.draw(this.drawing, node.textContent, true);
    this.node = node;
    this.setShowing(showingCode(decorations));
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target as HTMLElement;
    return this.header.contains(target) || this.drawing.contains(target);
  }

  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: globalThis.Node }): boolean {
    if (mutation.type === "selection") return false;
    const target = mutation.target;
    return this.header.contains(target) || this.drawing.contains(target) || (mutation.type === "attributes" && target === this.dom);
  }

  destroy() {
    this.stopCopy();
  }
}
