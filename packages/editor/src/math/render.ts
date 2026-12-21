// Drawing math with KaTeX. KaTeX is loaded the first time a page shows
// math, so pages without any don't pay for it.
type Katex = typeof import("katex").default;

let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;

function load(): Promise<Katex> {
  loading ??= import("katex").then((module) => (katex = module.default));
  return loading;
}

/**
 * Draws `tex` into `element`: as a block with `display`, else in the line.
 * Math KaTeX can't read is shown as typed, with its error as the tooltip.
 * Draws at once when KaTeX is loaded, else as soon as it is.
 */
export function renderMath(element: HTMLElement, tex: string, display: boolean): void {
  element.dataset.tex = tex;
  const draw = (k: Katex) => {
    if (element.dataset.tex !== tex) return; // changed while loading
    element.classList.remove("error");
    element.removeAttribute("title");
    if (!tex.trim()) {
      element.textContent = display ? "Empty equation" : "Empty";
      element.classList.add("empty");
      return;
    }
    element.classList.remove("empty");
    try {
      k.render(tex, element, { displayMode: display, throwOnError: true, strict: "ignore", trust: false, output: "htmlAndMathml" });
    } catch (error) {
      element.textContent = tex;
      element.classList.add("error");
      element.title = error instanceof Error ? error.message.replace(/^KaTeX parse error: /, "") : String(error);
    }
  };
  if (katex) draw(katex);
  else {
    element.textContent = tex;
    void load().then(draw, () => {});
  }
}
