import { expect, test } from "vitest";
import type { EditorView } from "@milkdown/kit/prose/view";
import { type PageEditor, createPageEditor } from "../src/index.ts";
import { captionLine, splitCaption } from "../src/drawnCaption.ts";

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

test("a caption is read from the source's first line, and only there", () => {
  expect(splitCaption("diagram", "%%| fig-cap: Load and drive\nflowchart LR")).toEqual({ caption: "Load and drive", body: "flowchart LR" });
  expect(splitCaption("diagram", '%%| fig-cap: "Load: drive"\nflowchart LR').caption).toBe("Load: drive");
  expect(splitCaption("diagram", "%%| fig-cap: 'It''s'\ngraph TD").caption).toBe("It's");
  expect(splitCaption("diagram", "graph TD\n%%| fig-cap: Late")).toEqual({ caption: null, body: "graph TD\n%%| fig-cap: Late" });
  expect(splitCaption("diagram", "%% A comment\ngraph TD").caption).toBeNull();
  expect(splitCaption("equation", "% caption: The lens formula\n\\theta")).toEqual({ caption: "The lens formula", body: "\\theta" });
  expect(splitCaption("equation", "% caption: Only")).toEqual({ caption: "Only", body: "" });
  expect(splitCaption("equation", "% a comment\nx")).toEqual({ caption: null, body: "% a comment\nx" });
});

test("a caption is written as the comment that reads back the same", () => {
  for (const caption of ["Load and drive", "Load: drive", "#1 shot", "- dash", '"quoted"', "50% off", "It's"]) {
    expect(splitCaption("diagram", `${captionLine("diagram", caption)}graph TD`).caption).toBe(caption);
    expect(splitCaption("equation", `${captionLine("equation", caption)}x`).caption).toBe(caption);
  }
  expect(captionLine("diagram", "Load and drive")).toBe("%%| fig-cap: Load and drive\n");
  expect(captionLine("diagram", "Load: drive")).toBe('%%| fig-cap: "Load: drive"\n');
  expect(captionLine("equation", "The lens formula")).toBe("% caption: The lens formula\n");
});

const PAGE = "Text\n\n$$\n% caption: The lens formula\nx^2\n$$\n\n```mermaid\ngraph TD\n  A --> B\n```\n\nEnd\n";

test("a caption shows under the drawing, which is drawn without it", async () => {
  await withEditor(PAGE, (editor, view) => {
    const [math, diagram] = [...view.dom.querySelectorAll<HTMLElement>(".page-drawn")];
    const caption = (block: HTMLElement) => block.querySelector<HTMLTextAreaElement>(".page-drawn-caption")!;
    expect(caption(math!).hidden).toBe(false);
    expect(caption(math!).value).toBe("The lens formula");
    expect(math!.querySelector<HTMLElement>(".page-drawing")!.dataset.tex).toBe("x^2");
    expect(caption(diagram!).hidden).toBe(true);
    // Under the code, the caption is its first line: the field hides.
    math!.querySelector<HTMLElement>(".page-drawing")!.click();
    expect(caption(math!).hidden).toBe(true);
    expect(editor.save()).toBeNull();
  });
});

test("Caption adds one, typed in its field, and emptying it removes it", async () => {
  await withEditor(PAGE, (editor, view) => {
    const diagram = view.dom.querySelector<HTMLElement>(".page-diagram-block")!;
    const field = diagram.querySelector<HTMLTextAreaElement>(".page-drawn-caption")!;
    diagram.querySelector<HTMLButtonElement>('button[title="Caption"]')!.click();
    expect(field.hidden).toBe(false);
    expect(document.activeElement).toBe(field);
    const type = (value: string) => {
      field.value = value;
      field.dispatchEvent(new Event("input"));
    };
    type("Load: drive");
    expect(editor.save()).toContain('```mermaid\n%%| fig-cap: "Load: drive"\ngraph TD\n  A --> B\n```');
    expect(diagram.querySelector<HTMLElement>(".page-drawing")!.dataset.code).toBe("graph TD\n  A --> B");
    type("Load and drive");
    expect(editor.save()).toContain("```mermaid\n%%| fig-cap: Load and drive\ngraph TD");
    type("");
    expect(editor.save()).toBeNull();
    // Enter goes back to the page, after the block.
    type("Done");
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(view.state.selection.$from.parent.textContent).toBe("End");
    expect(field.hidden).toBe(false);
  });
});
