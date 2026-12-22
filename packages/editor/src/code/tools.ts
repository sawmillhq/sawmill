// What code blocks and blocks drawn from code (drawn.ts) share in their
// header: the icons and the copy button.
export const svg = (body: string, size = 14) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const CHECK_ICON = svg('<path d="M20 6 9 17l-5-5"/>');
const COPY_ICON = svg('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/>');

/**
 * A button that copies `text()`, showing a tick for a moment. The returned
 * `stop` cancels the tick's timer, for the view's `destroy`.
 */
export function copyButton(doc: Document, text: () => string): { button: HTMLButtonElement; stop: () => void } {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "page-code-copy";
  button.title = "Copy code";
  button.setAttribute("aria-label", "Copy code");
  button.innerHTML = COPY_ICON;
  let timer: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener("mousedown", (e) => e.preventDefault()); // keep the cursor where it is
  button.addEventListener("click", () => {
    void navigator.clipboard?.writeText(text()).catch(() => {});
    button.innerHTML = CHECK_ICON;
    button.classList.add("done");
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.innerHTML = COPY_ICON;
      button.classList.remove("done");
    }, 1500);
  });
  return { button, stop: () => clearTimeout(timer) };
}
