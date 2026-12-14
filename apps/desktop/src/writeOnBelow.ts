// A click in the empty space below the last block writes on at the end, as
// in Notion: wherever text is edited as a page is (PageBody.tsx).
import type { PageEditor } from "@sawmill/editor";

/**
 * Listens on the page the editor is in (its `.page`). Only a click on the
 * page's background counts, below the text: never one on text, buttons or
 * the editor's menus. Returns what stops it.
 */
export function writeOnBelow(editor: Pick<PageEditor, "commands"> & { view: { dom: Element; editable?: boolean } }): () => void {
  const text = editor.view.dom;
  const page = text.closest<HTMLElement>(".page");
  if (!page) return () => {};
  const onMouseDown = (e: MouseEvent) => {
    // Not on a page that's read-only (a task, or a locked page).
    if (e.button !== 0 || editor.view.editable === false || !isBackground(e.target as Element, page)) return;
    if (e.clientY <= text.getBoundingClientRect().bottom) return;
    e.preventDefault();
    editor.commands.continueAtEnd();
  };
  page.addEventListener("mousedown", onMouseDown);
  return () => page.removeEventListener("mousedown", onMouseDown);
}

/** Whether `target` is the page's empty background rather than something in it. */
function isBackground(target: Element, page: Element): boolean {
  return target === page || target.matches(".page-editor, .page-editor > div:not([class*='page-'])");
}
