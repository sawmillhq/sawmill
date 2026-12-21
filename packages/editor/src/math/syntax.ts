// Reading and writing math in Markdown: `$…$` in text and `$$` … `$$` as a
// block, as GitHub, Obsidian and Pandoc read them.
//
// Blocks are flow.ts. Math in text is a stricter version of
// micromark-extension-math's `mathText`: as in Pandoc, the text
// right after the opening `$` and right before the closing one can't be a
// space, and a closing `$` can't be followed by a digit. So dollar amounts in
// ordinary text ("$5 and $10") stay text, as they always were in Sawmill.
import { mathFlow } from "./flow.ts";
import { mathFromMarkdown } from "mdast-util-math";
import type { Code, Construct, Effects, Extension, State, TokenizeContext } from "micromark-util-types";

const DOLLAR = 36;
const isSpace = (code: Code) => code === null || code === 32 || code === 9 || code < 0 || code === 10 || code === 13;
const isDigit = (code: Code) => code !== null && code >= 48 && code <= 57;
const isLineEnding = (code: Code) => code !== null && (code < -2 || code === 10 || code === 13);

function tokenizeMathText(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
  let sizeOpen = 0;
  let size = 0;
  /** The code consumed last, to see whether a closing `$` follows a space. */
  let last: Code = null;
  let closing: ReturnType<Effects["enter"]>;

  const start: State = (code) => {
    effects.enter("mathText");
    effects.enter("mathTextSequence");
    return sequenceOpen(code);
  };

  const sequenceOpen: State = (code) => {
    if (code === DOLLAR) {
      effects.consume(code);
      sizeOpen++;
      return sequenceOpen;
    }
    if (sizeOpen > 2 || isSpace(code)) return nok(code);
    effects.exit("mathTextSequence");
    return between(code);
  };

  const between: State = (code) => {
    if (code === null) return nok(code);
    if (code === DOLLAR && !isSpace(last)) {
      closing = effects.enter("mathTextSequence");
      size = 0;
      return sequenceClose(code);
    }
    if (isLineEnding(code)) {
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      last = code;
      return between;
    }
    effects.enter("mathTextData");
    return data(code);
  };

  const data: State = (code) => {
    if (code === null || isLineEnding(code) || (code === DOLLAR && !isSpace(last))) {
      effects.exit("mathTextData");
      return between(code);
    }
    effects.consume(code);
    last = code;
    return data;
  };

  const sequenceClose: State = (code) => {
    if (code === DOLLAR) {
      effects.consume(code);
      size++;
      return sequenceClose;
    }
    if (size === sizeOpen && !isDigit(code)) {
      effects.exit("mathTextSequence");
      effects.exit("mathText");
      return ok(code);
    }
    // Not the end after all: these dollars are part of the math.
    closing.type = "mathTextData";
    last = DOLLAR;
    return data(code);
  };

  return start;
}

const mathText: Construct = {
  name: "mathText",
  tokenize: tokenizeMathText,
  // Not straight after another `$` (or an escaped one), as in `\$$x$`.
  previous(code) {
    return code !== DOLLAR || this.events[this.events.length - 1]![1].type === "characterEscape";
  },
};

export const mathSyntax: Extension = { flow: { [DOLLAR]: mathFlow }, text: { [DOLLAR]: mathText } };

interface MdNode {
  type: string;
  value?: string;
  meta?: string | null;
  data?: { display?: boolean };
  children?: MdNode[];
}

/** mdast's `math` (a block) from mdast-util-math, and our own `inlineMath`: `display` when written `$$…$$`. */
export function mathFromMarkdownExtension() {
  const flow = mathFromMarkdown();
  return {
    enter: {
      mathFlow: flow.enter!.mathFlow,
      mathFlowFenceMeta: flow.enter!.mathFlowFenceMeta,
      mathText(this: { enter: (node: MdNode, token: unknown) => void }, token: unknown) {
        this.enter({ type: "inlineMath", value: "" }, token);
      },
    },
    exit: {
      ...flow.exit,
      mathText: function (
        this: { stack: MdNode[]; exit: (token: unknown) => void; sliceSerialize: (token: unknown) => string },
        token: unknown,
      ) {
        const raw = this.sliceSerialize(token);
        const size = raw.startsWith("$$") ? 2 : 1;
        const node = this.stack[this.stack.length - 1]!;
        node.value = raw.slice(size, -size);
        if (size === 2) node.data = { display: true };
        this.exit(token);
      },
      // The value comes from the whole token, in `mathText` above.
      mathTextData: () => {},
    },
  };
}

/**
 * A paragraph that is nothing but `$$…$$` is a block of math, as Obsidian and
 * GitHub show it. Its first save writes it as one (`$$` on lines of their own).
 * Not when the math holds a `$`: that's how inline math with one is written
 * (`writeInlineMath`), so it must read back as inline math.
 */
export function displayMathToBlocks(node: MdNode): void {
  node.children?.forEach((child, i) => {
    const only = child.type === "paragraph" && child.children?.length === 1 ? child.children[0]! : null;
    if (only?.type === "inlineMath" && only.data?.display && !only.value?.includes("$")) {
      node.children![i] = { type: "math", meta: null, value: only.value ?? "" };
      return;
    }
    displayMathToBlocks(child);
  });
}

/** `$$` lines around the math, more dollars when a line of the math is `$$` itself. */
export function writeMathBlock(value: string, meta: string | null | undefined): string {
  let size = 2;
  while (new RegExp(`^ *${"\\$".repeat(size)}`, "m").test(value)) size++;
  const fence = "$".repeat(size);
  return `${fence}${meta ?? ""}\n${value ? `${value}\n` : ""}${fence}`;
}

/** `$value$`, or `$$value$$` when the math holds a `$` of its own. */
export function writeInlineMath(value: string): string {
  const fence = value.includes("$") ? "$$" : "$";
  return `${fence}${value.replace(/\r?\n/g, " ")}${fence}`;
}

/**
 * Text that would read back as math gets its opening `$` escaped: `\$5$`.
 * Dollars that couldn't start or end math (`$5 and $10`) are left as they are.
 */
export function escapeMathInText(markdown: string): string {
  let out = "";
  let i = 0;
  while (i < markdown.length) {
    const at = markdown.indexOf("$", i);
    if (at < 0) break;
    let end = at;
    while (markdown[end] === "$") end++;
    const run = end - at;
    const escaped = at > 0 && markdown[at - 1] === "\\";
    if (!escaped && run <= 2 && closes(markdown, end, run)) {
      out += markdown.slice(i, at) + "\\$".repeat(run);
    } else {
      out += markdown.slice(i, end);
    }
    i = end;
  }
  return out + markdown.slice(i);
}

/** Whether math opened by `run` dollars just before `from` finds its end. */
function closes(text: string, from: number, run: number): boolean {
  if (from >= text.length || /\s/.test(text[from]!)) return false;
  for (let j = from + 1; j < text.length; j++) {
    if (text[j] !== "$") continue;
    let end = j;
    while (text[end] === "$") end++;
    if (end - j === run && !/\s/.test(text[j - 1]!) && !/\d/.test(text[end] ?? "")) return true;
    j = end - 1;
  }
  return false;
}
