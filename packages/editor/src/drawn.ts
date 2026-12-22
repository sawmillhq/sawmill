// Blocks drawn from their source: a block of math, and a Mermaid diagram (a
// code block in `mermaid`). The source is what's in the page. A block shows
// either its drawing or its source as code, never both, so the page keeps its
// shape while you read it; a button at the top right (on hover) switches
// between the two, as does a click on the drawing. As an image has, a block
// has a caption (drawnCaption.ts) and a button to download it as a PNG; a
// diagram also one to show it across the window, to zoom
// (react/DiagramViewer.tsx). The view is drawnView.ts.
//
// A block shows its code while the cursor is in it, and its drawing as soon
// as the cursor leaves (a click elsewhere, the arrow keys, its button) or
// the page loses focus to the rest of the window (a click beside it). That
// isn't part of the page (it would make it dirty): the views get it as a
// decoration. The arrow keys select a drawn block whole, and Enter opens its
// code.
import type { Node } from "@milkdown/kit/prose/model";
import { type EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { splitCaption } from "./drawnCaption.ts";
import { diagramPng, equationPng } from "./drawnImage.ts";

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

/** Shows the code of the block at `pos`, with the cursor at its end. */
export function openCode(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (!isDrawn(node)) return null;
  return state.tr.setSelection(TextSelection.create(state.doc, pos + node.nodeSize - 1)).scrollIntoView();
}

/** The first place for the cursor from `from` in direction `dir` outside drawn blocks. */
export function textNear(state: EditorState, from: number, dir: 1 | -1): Selection | null {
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
export function closeCode(state: EditorState, pos: number): Transaction {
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
  /**
   * Whether the page isn't being worked in: it hasn't had focus yet (a page
   * just opened has its cursor at its start, maybe in a block's code), or
   * lost it to the rest of the window. No block shows its code then.
   */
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
   * Saves a file the editor made (a diagram or an equation as a PNG) where the person
   * chooses. Default: the browser downloads it.
   */
  downloadFile?: (name: string, data: Blob) => void;
}

/** Downloads the drawn block at `pos` as a PNG, as it's drawn now, named after its caption. */
export async function downloadDrawn(view: EditorView, pos: number): Promise<void> {
  const node = view.state.doc.nodeAt(pos);
  if (!isDrawn(node)) return;
  const kind = isDiagram(node) ? "diagram" : "equation";
  const background = getComputedStyle(view.dom).getPropertyValue("--page-menu-bg").trim() || "white";
  let png: Blob;
  if (kind === "diagram") {
    const svg = diagramSvg(view, pos);
    if (!svg) return;
    png = await diagramPng(svg, background);
  } else {
    const display = (view.nodeDOM(pos) as HTMLElement | null)?.querySelector<HTMLElement>(".page-drawing .katex-display");
    if (!display) return;
    png = await equationPng(display, background);
  }
  const { caption } = splitCaption(kind, node.textContent);
  const name = `${caption?.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 100) || (kind === "diagram" ? "Diagram" : "Equation")}.png`;
  const options = (drawnKey.get(view.state)?.spec as { options?: DrawnBlocksOptions } | undefined)?.options;
  if (options?.downloadFile) return options.downloadFile(name, png);
  const link = view.dom.ownerDocument.createElement("a");
  link.href = URL.createObjectURL(png);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Where the diagram shown across the window is, if one is. */
export function viewedDiagram(state: EditorState): number | null {
  const pos = drawnKey.getState(state)?.viewed ?? null;
  const node = pos === null ? null : state.doc.nodeAt(pos);
  return node && isDiagram(node) ? pos : null;
}

/** The pages being clicked into, while they're away. */
const clicking = new WeakSet<EditorView>();

export function drawnBlocksPlugin(options: DrawnBlocksOptions = {}): Plugin<DrawnState> {
  return new Plugin<DrawnState>({
    key: drawnKey,
    // For downloadDrawn.
    options,
    state: {
      init: () => ({ viewed: null, away: true }),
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
    // Focused already (an editor made in a page that has focus).
    view(view) {
      if (view.hasFocus()) queueMicrotask(() => setAway(view, false));
      return {};
    },
    props: {
      handleDOMEvents: {
        // A click into the page puts the cursor where it lands: back once it
        // has, so a block the old cursor is in doesn't show its code meanwhile.
        mousedown(view) {
          if (!drawnKey.getState(view.state)?.away || clicking.has(view)) return false;
          clicking.add(view);
          view.dom.ownerDocument.addEventListener(
            "mouseup",
            () =>
              setTimeout(() => {
                clicking.delete(view);
                if (view.hasFocus()) setAway(view, false);
              }),
            { once: true },
          );
          return false;
        },
        focus(view) {
          if (!clicking.has(view)) setAway(view, false);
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
