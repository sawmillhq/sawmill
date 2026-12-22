// A drawn block's caption, shown under its drawing as an image's is. It's
// kept in the source, as a comment on its first line, so the page stays
// plain Markdown that other tools still draw (and that hides the caption):
//
//   ```mermaid                  $$
//   %%| fig-cap: Load and drive  % caption: The lens formula
//   flowchart LR                 \theta = 2 \arctan \frac{w}{2f}
//   ```                          $$
//
// A diagram's is Quarto's, which shows it as the figure's caption.
import type { EditorState, Transaction } from "@milkdown/kit/prose/state";

export type DrawnKind = "diagram" | "equation";

const LINE: Record<DrawnKind, RegExp> = {
  diagram: /^%%\|[ \t]*fig-cap:[ \t]*(.*?)[ \t]*$/,
  equation: /^%[ \t]*caption:[ \t]*(.*?)[ \t]*$/,
};

/** The caption in `source` (null: none) and the source without it, to draw. */
export function splitCaption(kind: DrawnKind, source: string): { caption: string | null; body: string } {
  const end = source.indexOf("\n");
  const first = end < 0 ? source : source.slice(0, end);
  const found = LINE[kind].exec(first);
  if (!found) return { caption: null, body: source };
  return { caption: kind === "diagram" ? unquote(found[1]) : found[1], body: end < 0 ? "" : source.slice(end + 1) };
}

/** Quarto's value is YAML: a quoted one is read as such. */
function unquote(value: string): string {
  if (/^".*"$/.test(value)) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  return /^'.*'$/.test(value) ? value.slice(1, -1).replace(/''/g, "'") : value;
}

/** The comment line that holds `caption`, with its line break. */
export function captionLine(kind: DrawnKind, caption: string): string {
  if (kind === "equation") return `% caption: ${caption}\n`;
  // Quoted when YAML would read it as something else than the text.
  const plain = !/: |\s#|^[\s"'{[&*!|>%@`#,?-]|\s$/.test(caption);
  return `%%| fig-cap: ${plain ? caption : JSON.stringify(caption)}\n`;
}

/** Sets the caption of the drawn block at `pos` (empty: none), in its first line. */
export function setCaption(state: EditorState, pos: number, kind: DrawnKind, caption: string): Transaction {
  const node = state.doc.nodeAt(pos)!;
  const source = node.textContent;
  const { body } = splitCaption(kind, source);
  const start = pos + 1;
  const end = start + source.length - body.length;
  const line = caption.trim() ? captionLine(kind, caption.trim()) : "";
  return line ? state.tr.insertText(line, start, end) : state.tr.delete(start, end);
}
