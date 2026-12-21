// Math, written in TeX and drawn with KaTeX: `$…$` in a line of text, and a
// block between `$$` lines. Both stay plain Markdown (syntax.ts).
//
// A block is a code-like text block: its TeX shows (and is edited as code)
// while the cursor is in it, with the drawing under it; elsewhere only the
// drawing shows (drawn.ts). Math in a line is one piece, like an image: a
// click on it, or Enter while it's selected, opens a field to edit its TeX.
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { InputRule, textblockTypeInputRule } from "@milkdown/kit/prose/inputrules";
import type { Node } from "@milkdown/kit/prose/model";
import { type EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@milkdown/kit/prose/view";
import { $inputRule, $nodeSchema, $prose, $remark, $view } from "@milkdown/kit/utils";
import { renderMath } from "./render.ts";
import { placeInArea, placeMenu, visibleArea } from "../placement.ts";
import { DrawnSource } from "../drawn.ts";
import {
  displayMathToBlocks,
  mathFromMarkdownExtension,
  mathSyntax,
  writeInlineMath,
  writeMathBlock,
} from "./syntax.ts";

/** Adds the math syntax to remark's reading, and turns `$$…$$` paragraphs into blocks. */
const remarkMath = $remark("pageMath", () => function (this: { data(): unknown }) {
  const data = this.data() as Record<string, unknown[] | undefined>;
  const add = (field: string, value: unknown) => ((data[field] ??= []) as unknown[]).push(value);
  add("micromarkExtensions", mathSyntax);
  add("fromMarkdownExtensions", mathFromMarkdownExtension());
  add("toMarkdownExtensions", {
    // `$$` at the start of a line of text would start a block.
    unsafe: [{ atBreak: true, character: "$", after: "\\$" }],
    handlers: {
      math: (node: { value?: string; meta?: string | null }) => writeMathBlock(node.value ?? "", node.meta),
      inlineMath: (node: { value?: string }) => writeInlineMath(node.value ?? ""),
    },
  });
  return (tree: unknown) => displayMathToBlocks(tree as Parameters<typeof displayMathToBlocks>[0]);
});

export const mathBlockSchema = $nodeSchema("math_block", () => ({
  content: "text*",
  group: "block",
  marks: "",
  code: true,
  defining: true,
  attrs: { meta: { default: "", validate: "string" } },
  parseDOM: [{ tag: "div[data-type=math]", preserveWhitespace: "full" }],
  toDOM: () => ["div", { "data-type": "math" }, ["pre", ["code", 0]]],
  parseMarkdown: {
    match: ({ type }) => type === "math",
    runner: (state, node, type) => {
      const value = String(node.value ?? "");
      state.openNode(type, { meta: String(node.meta ?? "") });
      if (value) state.addText(value);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "math_block",
    runner: (state, node) => {
      state.addNode("math", undefined, node.textContent, { meta: node.attrs.meta || null });
    },
  },
}));

export const mathInlineSchema = $nodeSchema("math_inline", () => ({
  group: "inline",
  inline: true,
  atom: true,
  attrs: { value: { default: "", validate: "string" } },
  parseDOM: [
    {
      tag: "span[data-type=math]",
      getAttrs: (dom) => ({ value: (dom as HTMLElement).dataset.value ?? (dom as HTMLElement).textContent ?? "" }),
    },
  ],
  toDOM: (node) => ["span", { "data-type": "math", "data-value": node.attrs.value }, `$${node.attrs.value}$`],
  parseMarkdown: {
    match: ({ type }) => type === "inlineMath",
    runner: (state, node, type) => {
      state.addNode(type, { value: String(node.value ?? "") });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "math_inline",
    runner: (state, node) => {
      state.addNode("inlineMath", undefined, node.attrs.value as string);
    },
  },
}));

/** Typing `$$` at the start of an empty line turns it into a block of math. */
const mathBlockInputRule = $inputRule((ctx) => textblockTypeInputRule(/^\$\$$/, mathBlockSchema.type(ctx)));

/**
 * Typing the closing `$` of `$x^2$` turns it into math, by the same rules
 * as reading it: no space just inside the dollars, so `$5 and $` stays text.
 */
const mathInlineInputRule = $inputRule(
  (ctx) =>
    new InputRule(/(?:^|[^$\\])\$([^\s$](?:[^$]*[^\s$])?)\$$/, (state, match, start, end) => {
      const $start = state.doc.resolve(start);
      if ($start.parent.type.spec.code) return null;
      const code = state.schema.marks.inlineCode;
      if (code && state.doc.rangeHasMark(start, end, code)) return null;
      const from = end - match[1]!.length - 1; // the opening `$`
      return state.tr.replaceWith(from, end, mathInlineSchema.type(ctx).create({ value: match[1] }));
    }),
);

// --- Editing math in a line ------------------------------------------------

/** The position of the inline math whose field is open, if one is. */
const editingKey = new PluginKey<number | null>("mathEditing");

/** Opens the field of the inline math at `pos`, selecting it. */
export function editInlineMath(tr: Transaction, pos: number): Transaction {
  return tr.setSelection(NodeSelection.create(tr.doc, pos)).setMeta(editingKey, pos);
}

/** Puts new inline math at the cursor, in place of the selection, with its field open. */
export function insertInlineMath(state: EditorState): Transaction | null {
  const type = state.schema.nodes.math_inline;
  if (!type) return null;
  const { from, to, $from } = state.selection;
  if ($from.parent.type.spec.code || !$from.parent.inlineContent) return null;
  const tr = state.tr.replaceWith(from, to, type.create({ value: state.doc.textBetween(from, to).trim() }));
  return editInlineMath(tr, from);
}

const isInlineMath = (node: Node | null | undefined) => node?.type.name === "math_inline";

function editingPlugin(): Plugin<number | null> {
  return new Plugin<number | null>({
    key: editingKey,
    state: {
      init: () => null,
      apply(tr, editing) {
        const meta = tr.getMeta(editingKey) as number | null | undefined;
        if (meta !== undefined) return meta;
        if (editing === null) return null;
        const mapped = tr.mapping.mapResult(editing, 1);
        if (mapped.deleted || !isInlineMath(tr.doc.nodeAt(mapped.pos))) return null;
        // The field closes when the selection moves away from it.
        const { selection } = tr;
        if (!(selection instanceof NodeSelection) || selection.from !== mapped.pos) return null;
        return mapped.pos;
      },
    },
    props: {
      decorations(state) {
        const pos = editingKey.getState(state);
        const node = pos == null ? null : state.doc.nodeAt(pos);
        if (pos == null || !node) return null;
        return DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, {}, { mathEditing: true })]);
      },
      handleClickOn(view, _pos, node, nodePos) {
        if (!isInlineMath(node) || !view.editable) return false;
        view.dispatch(editInlineMath(view.state.tr, nodePos));
        return true;
      },
      handleKeyDown(view, event) {
        const { selection } = view.state;
        if (event.key !== "Enter" || !(selection instanceof NodeSelection) || !isInlineMath(selection.node)) return false;
        if (!view.editable || editingKey.getState(view.state) !== null) return false;
        view.dispatch(editInlineMath(view.state.tr, selection.from));
        return true;
      },
    },
  });
}

class MathInlineView implements NodeView {
  dom: HTMLElement;
  private drawing: HTMLElement;
  private field: { box: HTMLElement; input: HTMLInputElement } | null = null;
  /** Set while the field closes, so the blur that follows doesn't close it again. */
  private closing = false;

  constructor(
    private node: Node,
    private view: EditorView,
    private getPos: () => number | undefined,
    decorations: readonly Decoration[],
  ) {
    const doc = view.dom.ownerDocument;
    this.dom = doc.createElement("span");
    this.dom.className = "page-math-inline";
    this.dom.dataset.type = "math";
    this.drawing = doc.createElement("span");
    this.drawing.className = "page-math-drawing";
    this.dom.append(this.drawing);
    renderMath(this.drawing, node.attrs.value as string, false);
    this.setEditing(decorations.some((d) => (d.spec as { mathEditing?: boolean }).mathEditing));
  }

  update(node: Node, decorations: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false;
    if (node.attrs.value !== this.node.attrs.value) renderMath(this.drawing, node.attrs.value as string, false);
    this.node = node;
    this.setEditing(decorations.some((d) => (d.spec as { mathEditing?: boolean }).mathEditing));
    return true;
  }

  private setEditing(editing: boolean) {
    if (editing === !!this.field) return;
    if (!editing) {
      const field = this.field!;
      this.field = null;
      field.box.remove();
      this.dom.classList.remove("editing");
      return;
    }
    const doc = this.dom.ownerDocument;
    const box = doc.createElement("span");
    box.className = "page-math-field";
    const input = doc.createElement("input");
    input.className = "page-math-input";
    input.value = this.node.attrs.value as string;
    input.placeholder = "E = mc^2";
    input.setAttribute("aria-label", "Equation in TeX");
    input.spellcheck = false;
    input.autocomplete = "off";
    const preview = doc.createElement("span");
    preview.className = "page-math-preview";
    renderMath(preview, input.value, false);
    box.append(input, preview);
    this.field = { box, input };
    this.closing = false;
    this.dom.append(box);
    this.dom.classList.add("editing");

    input.addEventListener("input", () => renderMath(preview, input.value, false));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        this.close(input.value, 1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.close(this.node.attrs.value as string, 1);
      } else if (event.key === "ArrowLeft" && input.selectionStart === 0 && input.selectionEnd === 0) {
        event.preventDefault();
        this.close(input.value, 0);
      } else if (event.key === "ArrowRight" && input.selectionStart === input.value.length) {
        event.preventDefault();
        this.close(input.value, 1);
      }
    });
    input.addEventListener("blur", () => {
      if (!this.closing) this.close(input.value, null);
    });
    // After ProseMirror has drawn the selection, which would take the focus back.
    queueMicrotask(() => {
      placeField(box, this.dom);
      input.focus({ preventScroll: true });
      input.select();
    });
  }

  /**
   * Keeps `value` (none: the math goes) and closes the field, putting the
   * cursor before (`0`) or after (`1`) the math, or leaving the focus where
   * it went (`null`).
   */
  private close(value: string, side: 0 | 1 | null) {
    const pos = this.getPos();
    this.closing = true;
    if (pos === undefined) return;
    const tex = value.trim();
    const tr = this.view.state.tr.setMeta(editingKey, null);
    if (!tex) tr.delete(pos, pos + this.node.nodeSize);
    else if (tex !== this.node.attrs.value) tr.setNodeAttribute(pos, "value", tex);
    if (side !== null) {
      const at = tex ? pos + side * this.node.nodeSize : pos;
      tr.setSelection(TextSelection.create(tr.doc, at));
    }
    this.view.dispatch(tr);
    if (side !== null) this.view.focus();
  }

  selectNode() {
    this.dom.classList.add("ProseMirror-selectednode");
  }

  deselectNode() {
    this.dom.classList.remove("ProseMirror-selectednode");
  }

  stopEvent(event: Event): boolean {
    return !!this.field && this.field.box.contains(event.target as HTMLElement);
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy() {
    this.field = null;
  }
}

/** Keeps the field where it can be seen (`visibleArea`), under the math when it fits. */
function placeField(box: HTMLElement, math: HTMLElement) {
  const line = math.getBoundingClientRect();
  const place = placeInArea(visibleArea(math), placeMenu, line, { width: box.offsetWidth, height: box.offsetHeight });
  box.style.left = `${place.left - line.left}px`;
  box.style.top = `${place.top - line.top}px`;
}

const mathInlineView = $view(mathInlineSchema.node, () => (node, view, getPos, decorations) =>
  new MathInlineView(node, view, getPos, decorations),
);

/** A block of math: its TeX as code, and the drawing under it. */
const mathBlockView = $view(mathBlockSchema.node, () => (node, view, getPos) =>
  new DrawnSource(node, view, getPos, {
    className: "page-math-block",
    draw: (element, text) => renderMath(element, text, true),
    label: "Equation",
  }),
);

export const math: MilkdownPlugin[] = [
  remarkMath,
  mathBlockSchema,
  mathInlineSchema,
  mathBlockInputRule,
  mathInlineInputRule,
  mathBlockView,
  mathInlineView,
  $prose(() => editingPlugin()),
].flat();
