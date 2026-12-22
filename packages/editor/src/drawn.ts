// Blocks drawn from their source: a block of math, and a Mermaid diagram (a
// code block in `mermaid`). The source is what's in the page. A block shows
// either its drawing or its source as code, never both, so the page keeps its
// shape while you read it; a button at the top right (on hover) switches
// between the two, as does a click on the drawing. A diagram's header also
// has, as an image's tools do, a button to show it across the window, to
// zoom (react/DiagramViewer.tsx), and one to download it as a PNG.
//
// A block shows its code while the cursor is in it, and its drawing as soon
// as the cursor leaves (a click elsewhere, the arrow keys, its button) or
// the page loses focus to the rest of the window (a click beside it). That
// isn't part of the page (it would make it dirty): the views get it as a
// decoration. The arrow keys select a drawn block whole, and Enter opens its
// code.
import type { Node } from "@milkdown/kit/prose/model";
import { type EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@milkdown/kit/prose/view";
import { copyButton, svg } from "./code/tools.ts";
import { diagramPng } from "./diagramImage.ts";

/** Whether `node` is a code block in `mermaid`. */
export const isDiagram = (node: Node) => node.type.name === "code_block" && isDiagramLanguage(node.attrs.language as string);

export const isDiagramLanguage = (language: string | null | undefined) => language?.trim().toLowerCase() === "mermaid";

/** Whether `node` is drawn from its source. */
export const isDrawn = (node: Node | null | undefined): node is Node => !!node && (node.type.name === "math_block" || isDiagram(node));

// --- Which blocks show their code ---------------------------------------------

/** The drawn blocks the cursor is in: the only ones that show their code. */
function blocksWithCursor(state: EditorState): number[] {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || drawnKey.getState(state)?.away) return [];
  const found = new Set<number>();
  for (const $pos of [selection.$from, selection.$to]) {
    if ($pos.depth > 0 && isDrawn($pos.parent)) found.add($pos.before());
  }
  return [...found];
}

/** Whether the drawn block at `pos` shows its code. */
export function showsCode(state: EditorState, pos: number): boolean {
  return blocksWithCursor(state).includes(pos);
}

/** Shows the code of the block at `pos`, with the cursor at its end. */
export function openCode(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (!isDrawn(node)) return null;
  return state.tr.setSelection(TextSelection.create(state.doc, pos + node.nodeSize - 1)).scrollIntoView();
}

/** The first place for the cursor from `from` in direction `dir` outside drawn blocks. */
function textNear(state: EditorState, from: number, dir: 1 | -1): Selection | null {
  let next = Selection.findFrom(state.doc.resolve(from), dir, true);
  while (next && isDrawn(next.$head.parent)) {
    next = Selection.findFrom(state.doc.resolve(dir > 0 ? next.$head.after() : next.$head.before()), dir, true);
  }
  return next;
}

/**
 * Shows the drawing of the block at `pos` by moving the cursor out of it: to
 * the text after the block (or before it), or, with no text around, selecting
 * the block whole.
 */
function closeCode(state: EditorState, pos: number): Transaction {
  const node = state.doc.nodeAt(pos)!;
  const near = textNear(state, pos + node.nodeSize, 1) ?? textNear(state, pos, -1);
  return state.tr.setSelection(near ?? NodeSelection.create(state.doc, pos));
}

const ARROWS: Record<string, { dir: "up" | "down" | "left" | "right"; forward: boolean }> = {
  ArrowUp: { dir: "up", forward: false },
  ArrowDown: { dir: "down", forward: true },
  ArrowLeft: { dir: "left", forward: false },
  ArrowRight: { dir: "right", forward: true },
};

/**
 * Where an arrow key goes from `from` (the side of a block it leaves by):
 * a drawn block is selected whole (its drawing showing), anything else gets
 * the cursor. Null: leave it to ProseMirror.
 */
function arrowTarget(state: EditorState, from: number, forward: boolean): Selection | null {
  const $edge = state.doc.resolve(from);
  const node = forward ? $edge.nodeAfter : $edge.nodeBefore;
  if (isDrawn(node)) return NodeSelection.create(state.doc, forward ? from : from - node.nodeSize);
  const next = Selection.findFrom($edge, forward ? 1 : -1, true);
  if (!next || !isDrawn(next.$head.parent)) return null;
  return NodeSelection.create(state.doc, next.$head.before());
}

// --- A diagram across the window ----------------------------------------------

interface DrawnState {
  /** The diagram shown across the window. */
  viewed: number | null;
  /** Whether the page lost focus to the rest of the window: no block shows its code then. */
  away: boolean;
}

const drawnKey = new PluginKey<DrawnState>("drawn");

/** Shows the diagram at `pos` across the window (react/DiagramViewer.tsx); null closes it. */
export function viewDiagram(view: EditorView, pos: number | null) {
  view.dispatch(view.state.tr.setMeta(drawnKey, { viewed: pos } satisfies Partial<DrawnState>));
}

/** Notes the page losing or getting back focus. */
function setAway(view: EditorView, away: boolean) {
  if (drawnKey.getState(view.state)?.away !== away) view.dispatch(view.state.tr.setMeta(drawnKey, { away } satisfies Partial<DrawnState>));
}

/** The drawing of the diagram at `pos`, once it's drawn. */
export function diagramSvg(view: EditorView, pos: number): SVGSVGElement | null {
  return (view.nodeDOM(pos) as HTMLElement | null)?.querySelector<SVGSVGElement>(".page-diagram-svg svg") ?? null;
}

export interface DrawnBlocksOptions {
  /**
   * Saves a file the editor made (a diagram as a PNG) where the person
   * chooses. Default: the browser downloads it.
   */
  downloadFile?: (name: string, data: Blob) => void;
}

/** Downloads the diagram at `pos` as a PNG, as it's drawn now. */
export async function downloadDiagram(view: EditorView, pos: number): Promise<void> {
  const svg = diagramSvg(view, pos);
  if (!svg) return;
  const background = getComputedStyle(svg).getPropertyValue("--page-diagram-background").trim() || "white";
  const png = await diagramPng(svg, background);
  const options = (drawnKey.get(view.state)?.spec as { options?: DrawnBlocksOptions } | undefined)?.options;
  if (options?.downloadFile) return options.downloadFile("Diagram.png", png);
  const link = view.dom.ownerDocument.createElement("a");
  link.href = URL.createObjectURL(png);
  link.download = "Diagram.png";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Where the diagram shown across the window is, if one is. */
export function viewedDiagram(state: EditorState): number | null {
  const pos = drawnKey.getState(state)?.viewed ?? null;
  const node = pos === null ? null : state.doc.nodeAt(pos);
  return node && isDiagram(node) ? pos : null;
}

export function drawnBlocksPlugin(options: DrawnBlocksOptions = {}): Plugin<DrawnState> {
  return new Plugin<DrawnState>({
    key: drawnKey,
    // For downloadDiagram.
    options,
    state: {
      init: () => ({ viewed: null, away: false }),
      apply(tr, state) {
        let { viewed, away } = state;
        if (viewed !== null && tr.docChanged) {
          const mapped = tr.mapping.mapResult(viewed, 1);
          viewed = mapped.deleted ? null : mapped.pos;
        }
        const meta = tr.getMeta(drawnKey) as Partial<DrawnState> | undefined;
        if (meta) ({ viewed = viewed, away = away } = meta);
        return viewed === state.viewed && away === state.away ? state : { viewed, away };
      },
    },
    props: {
      handleDOMEvents: {
        focus(view) {
          setAway(view, false);
          return false;
        },
        blur(view, event) {
          const doc = view.dom.ownerDocument;
          const to = (event as FocusEvent).relatedTarget as globalThis.Node | null;
          // Not when the window itself loses focus (another app), nor for the
          // editor's own menus and fields: only for the rest of the window.
          if (!doc.hasFocus() || (to && view.dom.closest(".page-editor")?.contains(to))) return false;
          setAway(view, true);
          return false;
        },
      },
      decorations(state) {
        const shown = blocksWithCursor(state);
        if (!shown.length) return null;
        const decorations = shown.map((pos) =>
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
    this.toggle.className = "page-drawn-tool page-drawn-toggle";
    this.toggle.addEventListener("mousedown", (e) => e.preventDefault());
    this.toggle.addEventListener("click", () => this.switchTo(!this.code));
    const copy = copyButton(doc, () => this.node.textContent);
    this.stopCopy = copy.stop;
    this.header.append(this.toggle, copy.button);
    if (options.kind === "diagram") {
      // As an image's tools; neither does anything before the diagram is drawn.
      const drawn = (act: (pos: number) => void) => () => {
        const pos = this.getPos();
        if (pos !== undefined && diagramSvg(view, pos)) act(pos);
      };
      this.header.append(
        tool(doc, "Download", DOWNLOAD_ICON, drawn((pos) => void downloadDiagram(view, pos).catch(console.error))),
        tool(doc, "Expand", EXPAND_ICON, drawn((pos) => viewDiagram(view, pos))),
      );
    }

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
