// Drawing Mermaid diagrams, for code blocks in `mermaid`. Mermaid is loaded
// the first time a page shows a diagram. Its colours are CSS variables
// (`--mermaid-*`), which styles/media.css sets from the editor's, so a
// diagram follows light and dark mode without being drawn again.
type Mermaid = typeof import("mermaid").default;

let loading: Promise<Mermaid> | null = null;

function load(): Promise<Mermaid> {
  loading ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({ theme: "base", securityLevel: "strict" });
    return mermaid;
  });
  return loading;
}

/** While typing, a diagram is drawn again once the typing pauses this long. */
const PAUSE = 250;

const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
let count = 0;

/**
 * Draws the diagram `code` into `element`; with `later`, after a pause (the
 * code is being typed). A diagram Mermaid can't read keeps the last drawing
 * that worked, with the error under it.
 */
export function renderDiagram(element: HTMLElement, code: string, later = false): void {
  element.dataset.code = code;
  clearTimeout(timers.get(element));
  if (later) {
    timers.set(element, setTimeout(() => renderDiagram(element, code), PAUSE));
    return;
  }
  if (!code.trim()) {
    show(element, null, "Empty diagram");
    return;
  }
  const id = `page-diagram-${++count}`;
  load()
    .then((mermaid) => mermaid.render(id, code))
    .then(
      ({ svg }) => {
        if (element.dataset.code === code) show(element, svg, null);
      },
      (error: unknown) => {
        if (element.dataset.code === code) show(element, undefined, error instanceof Error ? error.message : String(error));
      },
    );
}

/**
 * Shows a drawing and a message under it (null: none). `undefined` keeps
 * the drawing that's there, for an error.
 */
function show(element: HTMLElement, svg: string | null | undefined, message: string | null): void {
  const doc = element.ownerDocument;
  if (svg !== undefined) {
    element.querySelector(".page-diagram-svg")?.remove();
    if (svg !== null) {
      const figure = doc.createElement("div");
      figure.className = "page-diagram-svg";
      figure.innerHTML = svg;
      element.prepend(figure);
    }
  }
  element.querySelector(".page-diagram-message")?.remove();
  element.classList.toggle("error", svg === undefined);
  if (message !== null) {
    const note = doc.createElement("div");
    note.className = "page-diagram-message";
    note.textContent = message;
    element.append(note);
  }
}
