// A block of math between `$$` fences, for micromark: the `mathFlow`
// construct of micromark-extension-math (MIT), ported here so the editor
// doesn't take that package, whose HTML output brings an old KaTeX along.
// It reads like a code fence: `$$` (or more), an optional meta without `$`,
// the lines of TeX, and a closing fence at least as long.
import type { Code, Construct, Effects, State, TokenizeContext, TokenType } from "micromark-util-types";

declare module "micromark-util-types" {
  /** The tokens of math, here and in syntax.ts. */
  interface TokenTypeMap {
    mathFlow: "mathFlow";
    mathFlowFence: "mathFlowFence";
    mathFlowFenceMeta: "mathFlowFenceMeta";
    mathFlowFenceSequence: "mathFlowFenceSequence";
    mathFlowValue: "mathFlowValue";
    mathText: "mathText";
    mathTextData: "mathTextData";
    mathTextSequence: "mathTextSequence";
  }
}

const DOLLAR = 36;
const isLineEnding = (code: Code) => code !== null && (code < -2 || code === 10 || code === 13);
const isSpace = (code: Code) => code === -2 || code === -1 || code === 32;

/** Spaces and tabs as one token of `type`, at most `max - 1` of them; then `ok`. */
function space(effects: Effects, ok: State, type: TokenType, max = Infinity): State {
  let size = 0;
  const prefix: State = (code) => {
    if (isSpace(code)) {
      effects.enter(type);
      return inside(code);
    }
    return ok(code);
  };
  const inside: State = (code) => {
    if (isSpace(code) && size++ < max - 1) {
      effects.consume(code);
      return inside;
    }
    effects.exit(type);
    return ok(code);
  };
  return prefix;
}

/** The next line, unless it's a lazy continuation (of a quote or list the fence isn't in). */
const nonLazyContinuation: Construct = {
  partial: true,
  tokenize(this: TokenizeContext, effects, ok, nok) {
    const lineStart: State = (code) => (this.parser.lazy[this.now().line] ? nok(code) : ok(code));
    return (code) => {
      if (code === null) return ok(code);
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      return lineStart;
    };
  },
};

function tokenizeMathFlow(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
  const tail = this.events[this.events.length - 1];
  const initialSize = tail && tail[1].type === "linePrefix" ? tail[2].sliceSerialize(tail[1], true).length : 0;
  let sizeOpen = 0;

  const closingFence: Construct = {
    partial: true,
    tokenize: (effects, ok, nok) => {
      let size = 0;
      const sequenceClose: State = (code) => {
        if (code === DOLLAR) {
          size++;
          effects.consume(code);
          return sequenceClose;
        }
        if (size < sizeOpen) return nok(code);
        effects.exit("mathFlowFenceSequence");
        return space(effects, afterSequenceClose, "whitespace")(code);
      };
      const afterSequenceClose: State = (code) => {
        if (code !== null && !isLineEnding(code)) return nok(code);
        effects.exit("mathFlowFence");
        return ok(code);
      };
      const indented = !this.parser.constructs.disable.null?.includes("codeIndented");
      return space(effects, (code) => {
        effects.enter("mathFlowFence");
        effects.enter("mathFlowFenceSequence");
        return sequenceClose(code);
      }, "linePrefix", indented ? 4 : undefined);
    },
  };

  const sequenceOpen: State = (code) => {
    if (code === DOLLAR) {
      effects.consume(code);
      sizeOpen++;
      return sequenceOpen;
    }
    if (sizeOpen < 2) return nok(code);
    effects.exit("mathFlowFenceSequence");
    return space(effects, metaBefore, "whitespace")(code);
  };
  const metaBefore: State = (code) => {
    if (code === null || isLineEnding(code)) return metaAfter(code);
    effects.enter("mathFlowFenceMeta");
    effects.enter("chunkString", { contentType: "string" });
    return meta(code);
  };
  const meta: State = (code) => {
    if (code === null || isLineEnding(code)) {
      effects.exit("chunkString");
      effects.exit("mathFlowFenceMeta");
      return metaAfter(code);
    }
    if (code === DOLLAR) return nok(code);
    effects.consume(code);
    return meta;
  };
  const metaAfter: State = (code) => {
    effects.exit("mathFlowFence");
    if (this.interrupt) return ok(code);
    return effects.attempt(nonLazyContinuation, beforeNonLazyContinuation, after)(code);
  };
  const beforeNonLazyContinuation: State = (code) => effects.attempt(closingFence, after, contentStart)(code);
  const contentStart: State = (code) =>
    (initialSize ? space(effects, beforeContentChunk, "linePrefix", initialSize + 1) : beforeContentChunk)(code);
  const beforeContentChunk: State = (code) => {
    if (code === null) return after(code);
    if (isLineEnding(code)) return effects.attempt(nonLazyContinuation, beforeNonLazyContinuation, after)(code);
    effects.enter("mathFlowValue");
    return contentChunk(code);
  };
  const contentChunk: State = (code) => {
    if (code === null || isLineEnding(code)) {
      effects.exit("mathFlowValue");
      return beforeContentChunk(code);
    }
    effects.consume(code);
    return contentChunk;
  };
  const after: State = (code) => {
    effects.exit("mathFlow");
    return ok(code);
  };

  return (code) => {
    effects.enter("mathFlow");
    effects.enter("mathFlowFence");
    effects.enter("mathFlowFenceSequence");
    return sequenceOpen(code);
  };
}

export const mathFlow: Construct = { name: "mathFlow", tokenize: tokenizeMathFlow, concrete: true };
