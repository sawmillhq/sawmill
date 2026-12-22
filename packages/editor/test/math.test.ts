import { describe, expect, test } from "vitest";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { type PageEditor, createPageEditor, formatPage, formatState } from "../src/index.ts";

async function withEditor(markdown: string, run: (editor: PageEditor, view: EditorView) => void | Promise<void>) {
  const root = document.createElement("div");
  document.body.append(root);
  const editor = await createPageEditor({ root, markdown });
  try {
    await run(editor, editor.view);
  } finally {
    await editor.destroy();
    root.remove();
  }
}

/** Types `text` one character at a time, the way a keyboard does (so input rules run). */
function typeKeys(view: EditorView, text: string) {
  for (const ch of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp("handleTextInput", (f) => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)));
    if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
  }
}

function press(view: EditorView, key: string) {
  const event = new KeyboardEvent("keydown", { key });
  return view.someProp("handleKeyDown", (f) => f(view, event)) ?? false;
}

/** The types of the nodes in the document, in order, with each math's TeX. */
function shape(view: EditorView): string[] {
  const out: string[] = [];
  view.state.doc.descendants((node) => {
    if (node.type.name === "math_inline") out.push(`inline ${node.attrs.value}`);
    else if (node.type.name === "math_block") out.push(`block ${node.textContent}`);
    else if (node.isTextblock) out.push(node.type.name);
    return true;
  });
  return out;
}

describe("reading math", () => {
  test("`$…$` in text is math, `$$` lines a block", async () => {
    await withEditor("Mass: $E = mc^2$, done.\n\n$$\n\\int_0^1 x\\,dx\n$$\n", (_editor, view) => {
      expect(shape(view)).toEqual(["paragraph", "inline E = mc^2", "block \\int_0^1 x\\,dx"]);
    });
  });

  test.each([
    ["dollar amounts", "It costs $5 and $10."],
    ["a space inside the opening dollar", "Between $ 5 and 6$ apples."],
    ["a digit after the closing dollar", "From $a$5 on."],
    ["an escaped dollar", "Not \\$x$ math."],
    ["code", "Run `echo $HOME$` now."],
  ])("%s stay text", async (_name, markdown) => {
    await withEditor(markdown, (_editor, view) => {
      expect(shape(view)).toEqual(["paragraph"]);
    });
  });

  test("a paragraph of only `$$…$$` is a block", async () => {
    await withEditor("$$a^2 + b^2$$\n\nAnd $$c$$ in a line.", (_editor, view) => {
      expect(shape(view)).toEqual(["block a^2 + b^2", "paragraph", "inline c"]);
    });
  });
});

describe("writing math", () => {
  test.each([
    "Mass: $E = mc^2$, done.\n",
    "$$\n\\int_0^1 x\\,dx\n$$\n",
    "- An item with $x$\n\n  $$\n  y = 2\n  $$\n",
    "> $$\n> a\n> $$\n",
    "It costs $5 and $10.\n",
    "Run `echo $HOME$` now.\n",
    "$$label\nx\n$$\n",
    "$$$\n$$\n$$$\n",
  ])("%j comes back as it was", async (markdown) => {
    expect(await formatPage(markdown)).toBe(markdown);
  });

  test("in a toggle's line (HTML), math is a span holding its TeX", async () => {
    const markdown = '<details>\n<summary>Area <span data-type="math" data-value="r &lt; 1">$r &lt; 1$</span> and $5</summary>\n\nInside.\n\n</details>\n';
    expect(await formatPage(markdown)).toBe(markdown);
    await withEditor(markdown, (_editor, view) => expect(shape(view)).toEqual(["paragraph", "inline r < 1", "paragraph"]));
  });

  test("`$$…$$` alone on its line is written as a block", async () => {
    expect(await formatPage("$$a^2$$\n")).toBe("$$\na^2\n$$\n");
  });

  test("text that would read as math has its dollar escaped", async () => {
    await withEditor("", async (editor, view) => {
      view.dispatch(view.state.tr.insertText("Price $5$ total"));
      const saved = editor.save()!;
      expect(saved).toBe("Price \\$5$ total\n");
    });
    // And it reads back as text.
    await withEditor("Price \\$5$ total\n", (_editor, view) => expect(shape(view)).toEqual(["paragraph"]));
  });

  test("math holding a dollar gets two", async () => {
    await withEditor("Price:", (editor, view) => {
      const type = view.state.schema.nodes.math_inline!;
      view.dispatch(view.state.tr.insert(7, type.create({ value: "\\$5" })));
      expect(editor.save()).toBe("Price:$$\\$5$$\n");
    });
    // Alone in its paragraph too: it stays inline math.
    await withEditor("", (editor, view) => {
      view.dispatch(view.state.tr.insert(1, view.state.schema.nodes.math_inline!.create({ value: "\\$5" })));
      expect(editor.save()).toBe("$$\\$5$$\n");
    });
  });
});

describe("typing math", () => {
  test("the closing `$` turns `$x^2$` into math", async () => {
    await withEditor("", (editor, view) => {
      typeKeys(view, "Area $x^2$ here");
      expect(shape(view)).toEqual(["paragraph", "inline x^2"]);
      expect(editor.save()).toBe("Area $x^2$ here\n");
    });
  });

  test("dollar amounts typed stay text", async () => {
    await withEditor("", (_editor, view) => {
      typeKeys(view, "From $5 to $10 and $ 3$");
      expect(shape(view)).toEqual(["paragraph"]);
    });
  });

  test("`$$` at the start of a line makes a block", async () => {
    await withEditor("", (editor, view) => {
      typeKeys(view, "$$");
      typeKeys(view, "x = 1");
      expect(shape(view)).toEqual(["block x = 1"]);
      expect(formatState(view.state).block).toBe("equation");
      expect(editor.save()).toBe("$$\nx = 1\n$$\n");
    });
  });

  test("the slash menu's equation commands", async () => {
    await withEditor("a + b", (editor, view) => {
      editor.commands.setBlock("equation");
      expect(shape(view)).toEqual(["block a + b"]);
    });
    await withEditor("Sum ", (editor, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
      editor.commands.setBlock("inlineEquation");
      expect(view.state.selection).toBeInstanceOf(NodeSelection);
      expect(view.dom.querySelector(".page-math-inline.editing input")).not.toBeNull();
    });
  });
});

describe("editing math in a line", () => {
  test("Enter on selected math opens its field; Enter in the field keeps the change", async () => {
    await withEditor("Mass $m$ here", async (editor, view) => {
      let pos = -1;
      view.state.doc.descendants((node, p) => {
        if (node.type.name === "math_inline") pos = p;
      });
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
      expect(press(view, "Enter")).toBe(true);
      const input = view.dom.querySelector<HTMLInputElement>(".page-math-inline.editing input")!;
      expect(input.value).toBe("m");
      input.value = "m_0";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      expect(view.dom.querySelector(".page-math-inline.editing")).toBeNull();
      expect(view.state.selection.from).toBe(pos + 1);
      expect(editor.save()).toBe("Mass $m_0$ here\n");
    });
  });

  test("emptying the field takes the math away; Escape keeps it as it was", async () => {
    await withEditor("A $x$ B $y$", (editor, view) => {
      const positions: number[] = [];
      view.state.doc.descendants((node, p) => {
        if (node.type.name === "math_inline") positions.push(p);
      });
      editor.commands.setBlock("text"); // no-op, the editor's ready
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, positions[1]!)));
      press(view, "Enter");
      let input = view.dom.querySelector<HTMLInputElement>(".page-math-inline.editing input")!;
      input.value = "changed";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, positions[0]!)));
      press(view, "Enter");
      input = view.dom.querySelector<HTMLInputElement>(".page-math-inline.editing input")!;
      input.value = " ";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      expect(editor.save()).toBe("A  B $y$\n");
    });
  });
});

describe("blocks drawn from their source", () => {
  const PAGE = "Text\n\n$$\nx\n$$\n\n```mermaid\ngraph TD\n  A --> B\n```\n\nEnd\n";
  const blocks = (view: EditorView) => [...view.dom.querySelectorAll<HTMLElement>(".page-drawn")];
  const showing = (view: EditorView) => blocks(view).map((b) => (b.classList.contains("showing-code") ? "code" : "drawing"));

  test("a block shows its drawing; its button or a click on the drawing shows the code", async () => {
    await withEditor(PAGE, (editor, view) => {
      expect(showing(view)).toEqual(["drawing", "drawing"]);
      const [math, diagram] = blocks(view);
      // A diagram has no language menu, only its switch and the copy button.
      expect(diagram!.querySelector(".page-code-language")).toBeNull();
      const toggle = (block: HTMLElement) => block.querySelector<HTMLButtonElement>(".page-drawn-toggle")!;
      expect(toggle(diagram!).title).toBe("Show code");

      toggle(diagram!).click();
      expect(showing(view)).toEqual(["drawing", "code"]);
      expect(view.state.selection.$from.parent.textContent).toBe("graph TD\n  A --> B");
      expect(toggle(diagram!).title).toBe("Show diagram");

      math!.querySelector<HTMLElement>(".page-drawing")!.click();
      expect(view.state.selection.$from.parent.type.name).toBe("math_block");

      // Opening one closes the other: only the block with the cursor shows its code.
      expect(showing(view)).toEqual(["code", "drawing"]);
      // Back to the drawing: the cursor goes to the next text, past the diagram.
      toggle(math!).click();
      expect(showing(view)).toEqual(["drawing", "drawing"]);
      expect(view.state.selection).toBeInstanceOf(TextSelection);
      expect(view.state.selection.$from.parent.textContent).toBe("End");
      // None of it is part of the page.
      expect(editor.dirty).toBe(false);
    });
  });

  test("a block shows its drawing again once the cursor leaves it", async () => {
    await withEditor(PAGE, (editor, view) => {
      blocks(view)[1]!.querySelector<HTMLElement>(".page-drawing")!.click();
      expect(showing(view)).toEqual(["drawing", "code"]);
      // A click elsewhere in the page.
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
      expect(showing(view)).toEqual(["drawing", "drawing"]);
      expect(editor.dirty).toBe(false);
    });
  });

  test("a click on a diagram shows its code too", async () => {
    await withEditor(PAGE, (_editor, view) => {
      blocks(view)[1]!.querySelector<HTMLElement>(".page-drawing")!.click();
      expect(showing(view)).toEqual(["drawing", "code"]);
      expect(view.state.selection.$from.parent.textContent).toBe("graph TD\n  A --> B");
    });
  });

  test("leaving the code skips blocks showing their drawing", async () => {
    await withEditor(PAGE, (_editor, view) => {
      const math = blocks(view)[0]!;
      math.querySelector<HTMLElement>(".page-drawing")!.click();
      math.querySelector<HTMLButtonElement>(".page-drawn-toggle")!.click();
      expect(showing(view)).toEqual(["drawing", "drawing"]);
      expect(view.state.selection.$from.parent.textContent).toBe("End");
    });
  });

  test("arrow keys select a block showing its drawing whole; Enter opens its code", async () => {
    await withEditor(PAGE, (_editor, view) => {
      view.focus(); // keys come to a page that has focus
      view.endOfTextblock = () => true;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5)));
      expect(press(view, "ArrowDown")).toBe(true);
      expect((view.state.selection as NodeSelection).node?.type.name).toBe("math_block");
      expect(press(view, "ArrowDown")).toBe(true);
      expect((view.state.selection as NodeSelection).node?.type.name).toBe("code_block");
      expect(press(view, "ArrowDown")).toBe(true);
      expect(view.state.selection.$from.parent.textContent).toBe("End");
      expect(showing(view)).toEqual(["drawing", "drawing"]);

      expect(press(view, "ArrowUp")).toBe(true);
      expect(press(view, "Enter")).toBe(true);
      expect(showing(view)).toEqual(["drawing", "code"]);
      expect(view.state.selection.$from.parent.type.name).toBe("code_block");
    });
  });

  test("a page opens with its drawings, even with the cursor in one's code", async () => {
    await withEditor("$$\nx\n$$\n\n```mermaid\ngraph TD\n```\n", (_editor, view) => {
      expect(view.state.selection.$from.parent.type.name).toBe("math_block");
      expect(showing(view)).toEqual(["drawing", "drawing"]);
    });
  });

  test("a new block shows its code", async () => {
    await withEditor("", (_editor, view) => {
      view.focus();
      typeKeys(view, "$$");
      expect(showing(view)).toEqual(["code"]);
    });
  });

  test("turned into code, a diagram stays code", async () => {
    await withEditor("```mermaid\ngraph TD\n  A --> B\n```\n", (editor, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
      editor.commands.setBlock("codeBlock");
      typeKeys(view, "x");
      view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
      expect(editor.save()).toBe("```text\ngxraph TD\n  A --> B\n```\n");
    });
  });

  test("a code block in `mermaid` is a diagram, and back", async () => {
    await withEditor("```mermaid\ngraph TD\n  A --> B\n```\n", (_editor, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
      expect(formatState(view.state).block).toBe("diagram");
      view.dispatch(view.state.tr.setNodeAttribute(0, "language", "text"));
      expect(blocks(view)).toEqual([]);
      expect(view.dom.querySelector(".page-code-language")).not.toBeNull();
    });
  });
});
