// The agent panel's logic, apart from how it looks (ChatPanel.tsx): the
// answers being written, an answer as it grows, its Markdown as HTML, and
// what it did in words.
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import {
  type ChatAsking,
  type ChatProgress,
  type ChatReply,
  type ChatSaid,
  type ChatStep,
  type ChatSummary,
  type ChatTurn,
  type PageSummary,
  errorText,
} from "./api.ts";

/** The turn for a question that was just asked, before anything came back. */
export function asked(question: string, now = Date.now()): ChatTurn {
  return { question, asked: now, answer: "", steps: [], stopped: false };
}

/** The answer being written with the next thing that happened. */
export function withProgress(answering: Answering, progress: ChatProgress): Answering {
  const turn = answering.turn;
  switch (progress.type) {
    case "text":
      return { ...answering, turn: { ...turn, answer: turn.answer + progress.text } };
    case "step":
      return { ...answering, turn: { ...turn, steps: [...turn.steps, progress.step] } };
    case "asking":
      return { ...answering, asking: [...answering.asking, progress.asking] };
    case "heard": {
      // The first it hadn't taken in yet with this text.
      const said = [...(turn.said ?? [])];
      const at = said.findIndex((one) => !one.heard && one.text === progress.text);
      if (at >= 0) said[at] = { ...said[at], heard: true };
      return { ...answering, turn: { ...turn, said } };
    }
  }
}

/** An answer cut where the person said something while it was written: its Markdown, and what they said, in order. */
export type AnswerPart = { markdown: string } | { said: ChatSaid };

export function answerParts(turn: ChatTurn): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let from = 0;
  for (const said of [...(turn.said ?? [])].sort((a, b) => a.after - b.after)) {
    const at = Math.min(Math.max(said.after, from), turn.answer.length);
    if (turn.answer.slice(from, at).trim()) parts.push({ markdown: turn.answer.slice(from, at) });
    parts.push({ said });
    from = at;
  }
  if (turn.answer.slice(from).trim()) parts.push({ markdown: turn.answer.slice(from) });
  return parts;
}

/**
 * An answer's Markdown as HTML. HTML written in the answer shows as text
 * and links only keep safe addresses (micromark's defaults), so the result
 * can be put in the window as it is. Half an answer is fine too.
 */
export function answerHtml(markdown: string): string {
  return micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
}

/** "Read “Roadmap”", "Looked through the pages". */
export function stepLabel(step: ChatStep): string {
  return step.what ? `${step.did} “${step.what}”` : step.did;
}

/**
 * When a chat was last asked in, for the list of chats: the time for
 * today, "Yesterday", or the date (with its year when that isn't this one).
 */
export function chatWhen(asked: number, now = Date.now(), locale?: string): string {
  const then = new Date(asked);
  const today = new Date(now);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(today) - midnight(then)) / 86_400_000);
  if (days <= 0) return then.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  const year = then.getFullYear() === today.getFullYear() ? {} : ({ year: "numeric" } as const);
  return then.toLocaleDateString(locale, { day: "numeric", month: "short", ...year });
}

/** "1 step", "3 steps". */
export function stepsLabel(steps: ChatStep[]): string {
  return steps.length === 1 ? "1 step" : `${steps.length} steps`;
}

/**
 * The pages an answer made or changed, each once, in the order it got to
 * them, by the title they have now. One that's gone since is left out:
 * there's nothing to open.
 */
export function changedPages(steps: ChatStep[], pages: PageSummary[]): { id: string; title: string }[] {
  const changed: { id: string; title: string }[] = [];
  for (const step of steps) {
    if (!step.changed || step.failed || !step.page || changed.some((p) => p.id === step.page)) continue;
    const page = pages.find((p) => p.id === step.page);
    if (page) changed.push({ id: page.id, title: page.title || "Untitled" });
  }
  return changed;
}

/** The built-in assistant, named for who runs the saw in a mill. */
export const ASSISTANT = "Sawyer";

/**
 * Who a "New agent" chat is with until it has made the agent; then it's
 * with that one. As the Rust side has it (`mcp::NEW_AGENT`).
 */
export const NEW_AGENT = "new";

/** A name for a new chat: when it started, as the Rust side expects (digits only). */
export function newChatId(now = Date.now()): string {
  return String(now).padStart(13, "0");
}

/** An answer being written, in which space and chat. */
export interface Answering {
  workspace: string;
  chat: string;
  /** The agent the chat is with; null: Sawyer. */
  agent: string | null;
  turn: ChatTurn;
  /** What it asks to do on this device, waiting for the person's yes. */
  asking: ChatAsking[];
}

/** Where an answer is written. */
type Where = Omit<Answering, "turn" | "asking">;

/** How an answer ended: its turn, or why it was never asked. */
export type Answered = Where & ({ turn: ChatTurn } | { question: string; problem: string });

type ChatAsker = (
  chat: string,
  agent: string | null,
  question: string,
  page: string | null,
  onProgress: (progress: ChatProgress) => void,
) => Promise<ChatTurn>;

/**
 * The answers being written, in every space. They're kept here rather than
 * in the panel, so an answer carries on while the panel shows another chat
 * or another space's, and several chats can be answering at once.
 */
export class Answers {
  private writing: Answering[] = [];
  private changed = new Set<() => void>();
  private ended = new Set<(answered: Answered) => void>();

  /** Every answer being written; a new array each time one changes. */
  all = (): Answering[] => this.writing;

  /** The answer being written in `chat`, if there is one. */
  in(workspace: string, chat: string | null): Answering | undefined {
    return this.writing.find((a) => a.workspace === workspace && a.chat === chat);
  }

  subscribe = (listener: () => void) => {
    this.changed.add(listener);
    return () => void this.changed.delete(listener);
  };

  /** Hear of each answer as it ends. */
  onEnded(listener: (answered: Answered) => void) {
    this.ended.add(listener);
    return () => void this.ended.delete(listener);
  }

  /** Ask `question` in `chat` with `ask`, one answer per chat at a time. */
  async ask(
    ask: ChatAsker,
    where: Where,
    question: string,
    page: string | null,
    before?: () => Promise<void>,
  ): Promise<void> {
    if (this.in(where.workspace, where.chat)) return;
    const mine: Answering = { ...where, turn: asked(question), asking: [] };
    this.set([...this.writing, mine]);
    let answered: Answered;
    try {
      await before?.();
      const turn = await ask(where.chat, where.agent, question, page, (progress) => {
        const now = this.writing.find((a) => a.workspace === where.workspace && a.chat === where.chat);
        if (now) this.set(this.writing.map((a) => (a === now ? withProgress(a, progress) : a)));
      });
      answered = { ...where, turn };
    } catch (e) {
      answered = { ...where, question, problem: errorText(e) };
    }
    this.set(this.writing.filter((a) => !(a.workspace === where.workspace && a.chat === where.chat)));
    this.ended.forEach((listener) => listener(answered));
  }

  /**
   * Tell the answer being written in `chat` `text` with `send`, to steer it. It shows in the answer at once; false
   * (and gone again) when there was no answer to tell any more, so it can be asked as a new question.
   */
  async steer(where: Where, text: string, send: (chat: string, text: string) => Promise<boolean>): Promise<boolean> {
    const now = this.in(where.workspace, where.chat);
    if (!now) return false;
    const said: ChatSaid = { text, after: now.turn.answer.length, heard: false };
    const withSaid = (a: Answering) => ({ ...a, turn: { ...a.turn, said: [...(a.turn.said ?? []), said] } });
    this.set(this.writing.map((a) => (a === now ? withSaid(a) : a)));
    const told = await send(where.chat, text).catch(() => false);
    if (!told) {
      const still = this.in(where.workspace, where.chat);
      const without = (a: Answering) => ({ ...a, turn: { ...a.turn, said: a.turn.said?.filter((one) => one !== said) } });
      if (still) this.set(this.writing.map((a) => (a === still ? without(a) : a)));
    }
    return told;
  }

  /**
   * Answer what the answer in `chat` asked (`id`) with `send`. It's no
   * longer asked meanwhile; if the answer doesn't get through, it's asked
   * again.
   */
  async answer(where: Where, id: string, reply: ChatReply, send: (where: Where, id: string, reply: ChatReply) => Promise<void>) {
    const now = this.in(where.workspace, where.chat);
    const asking = now?.asking.find((a) => a.id === id);
    if (!now || !asking) return;
    const without = (a: Answering) => ({ ...a, asking: a.asking.filter((one) => one.id !== id) });
    this.set(this.writing.map((a) => (a === now ? without(a) : a)));
    try {
      await send(where, id, reply);
    } catch {
      const still = this.in(where.workspace, where.chat);
      if (still) this.set(this.writing.map((a) => (a === still ? { ...a, asking: [...a.asking, asking] } : a)));
    }
  }

  private set(writing: Answering[]) {
    this.writing = writing;
    this.changed.forEach((listener) => listener());
  }
}

/**
 * The list of chats with those being written in added: a new chat isn't
 * kept until its first answer is done, but it's going on. Each says
 * whether it's answering.
 */
export function chatsWithAnswers(
  chats: ChatSummary[],
  writing: Answering[],
  workspace: string,
): (ChatSummary & { answering: boolean; asking: boolean })[] {
  const here = writing.filter((a) => a.workspace === workspace);
  const started = here
    .filter((a) => !chats.some((c) => c.id === a.chat))
    .map((a) => ({ id: a.chat, title: a.turn.question.split("\n")[0].trim(), asked: a.turn.asked, agent: a.agent }));
  return [...started.reverse(), ...chats].map((c) => {
    const writing = here.find((a) => a.chat === c.id);
    return { ...c, answering: !!writing, asking: !!writing?.asking.length };
  });
}
