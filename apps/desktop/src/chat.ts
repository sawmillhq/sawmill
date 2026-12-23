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

/** A piece of an answer: its Markdown, what the person said meanwhile, or a step it took. */
export type TurnPart = { markdown: string } | { said: ChatSaid } | { step: ChatStep };

/**
 * An answer in the order it came: its text, cut where it took a step or the person said something. `work` is
 * what it said and did on the way, and `answer` what it said after its last step (or, when it said nothing
 * after that, after the step before), which is its answer. Steps kept before they had a place go first.
 * While it's `writing`, everything so far is on the way.
 */
export function turnParts(turn: ChatTurn, writing = false): { work: TurnPart[]; answer: TurnPart[] } {
  const text = turn.answer;
  const places = turn.steps.flatMap((step) => (step.after === undefined ? [] : [Math.min(step.after, text.length)]));
  // While it's written there's no answer yet: all of it is on the way, in order.
  let cut = writing ? text.length : 0;
  for (let i = places.length - 1; i >= 0 && !writing; i--) {
    if (text.slice(places[i]).trim()) {
      cut = places[i];
      break;
    }
  }
  const marks: { at: number; part: TurnPart | null }[] = [
    ...turn.steps.map((step) => ({ at: step.after === undefined ? -1 : Math.min(step.after, text.length), part: { step } })),
    ...(turn.said ?? []).map((said) => ({ at: Math.min(Math.max(said.after, 0), text.length), part: { said } })),
    { at: cut, part: null },
  ].sort((a, b) => a.at - b.at);
  const work: TurnPart[] = [];
  const answer: TurnPart[] = [];
  let from = 0;
  const upTo = (at: number) => {
    if (at <= from) return;
    if (text.slice(from, at).trim()) (at <= cut ? work : answer).push({ markdown: text.slice(from, at) });
    from = at;
  };
  for (const { at, part } of marks) {
    upTo(at);
    if (!part) continue;
    ("step" in part || at < cut ? work : answer).push(part);
  }
  upTo(text.length);
  return { work, answer };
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

/** What a step on this device was about: the group's icon goes by it. */
export type DeviceKind = "command" | "file" | "search" | "web";

/**
 * The steps on this device, by what they say they did (`on_device`, src-tauri/src/chat/steps.rs), and how
 * many of them read together.
 */
const ON_DEVICE: Record<string, { kind: DeviceKind; many: (n: number) => string }> = {
  "Ran the command": { kind: "command", many: (n) => `ran ${counted(n, "command")}` },
  "Read the file": { kind: "file", many: (n) => `read ${counted(n, "file")}` },
  "Wrote the file": { kind: "file", many: (n) => `wrote ${counted(n, "file")}` },
  "Changed the file": { kind: "file", many: (n) => `changed ${counted(n, "file")}` },
  "Looked through the files in": { kind: "search", many: (n) => `looked through ${counted(n, "folder")}` },
  "Looked through its files": { kind: "search", many: () => "looked through its files" },
  "Searched the files for": { kind: "search", many: (n) => `searched the files ${times(n)}` },
  "Read the web page": { kind: "web", many: (n) => `read ${counted(n, "web page")}` },
  "Searched the web for": { kind: "web", many: (n) => `searched the web ${times(n)}` },
};

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const times = (n: number) => (n === 1 ? "once" : `${n} times`);

/** Steps on this device taken right after each other, shown as one line that opens. */
export interface StepGroup {
  kind: DeviceKind;
  /** "Ran 2 commands, read 1 file". */
  label: string;
  steps: ChatStep[];
}

/**
 * `parts` with the steps on this device that follow each other as one group. A command is a group on its own
 * too, as it means little to most; another step alone stays the line it is, which says more than a count.
 */
export function groupSteps(parts: TurnPart[]): (TurnPart | { group: StepGroup })[] {
  const grouped: (TurnPart | { group: StepGroup })[] = [];
  let run: ChatStep[] = [];
  const endRun = () => {
    if (run.length > 1 || (run[0] && ON_DEVICE[run[0].did].kind === "command")) grouped.push({ group: stepGroup(run) });
    else grouped.push(...run.map((step) => ({ step })));
    run = [];
  };
  for (const part of parts) {
    if ("step" in part && Object.hasOwn(ON_DEVICE, part.step.did)) {
      run.push(part.step);
      continue;
    }
    endRun();
    grouped.push(part);
  }
  endRun();
  return grouped;
}

function stepGroup(steps: ChatStep[]): StepGroup {
  const label = [...new Set(steps.map((step) => step.did))]
    .map((did) => {
      const { kind, many } = ON_DEVICE[did];
      const same = steps.filter((step) => step.did === did);
      // The same command run twice is two commands; the same file read twice is one file.
      return many(kind === "command" ? same.length : new Set(same.map((step) => step.what)).size);
    })
    .join(", ");
  return { kind: ON_DEVICE[steps[0].did].kind, label: label[0].toUpperCase() + label.slice(1), steps };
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

/**
 * When a message in a chat was sent: the time for today, else the date
 * with it ("10 Dec, 21:30"), and the year when that isn't this one.
 */
export function messageWhen(at: number, now = Date.now(), locale?: string): string {
  const then = new Date(at);
  const time = then.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const today = new Date(now);
  if (then.toDateString() === today.toDateString()) return time;
  const year = then.getFullYear() === today.getFullYear() ? {} : ({ year: "numeric" } as const);
  return `${then.toLocaleDateString(locale, { day: "numeric", month: "short", ...year })}, ${time}`;
}

/** How long something took, roughly: "4s", "1m 12s", "2h 5m". */
export function tookLabel(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes}m ${seconds % 60}s` : `${minutes}m`;
  return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${Math.floor(minutes / 60)}h`;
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

/** An answer being written, in which workspace and chat. */
export interface Answering {
  workspace: string;
  chat: string;
  /** The agent the chat is with; null: Sawyer. */
  agent: string | null;
  /** The task and step it works on, when that's known as it starts. */
  task?: string | null;
  step?: string | null;
  /** The Inbox item of its agent it was started about, by id, if any. */
  item?: string | null;
  turn: ChatTurn;
  /** What it asks to do on this device, waiting for the person's yes. */
  asking: ChatAsking[];
  /** The short name the AI gave a new chat, once it has. */
  title?: string;
}

/** Where an answer is written. */
type Where = Omit<Answering, "turn" | "asking" | "title">;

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
 * The answers being written, in every workspace. They're kept here rather
 * than in the panel, so an answer carries on while the panel shows another
 * chat or another workspace's, and several chats can be answering at once.
 */
export class Answers {
  private writing: Answering[] = [];
  private changed = new Set<() => void>();
  private ended = new Set<(answered: Answered) => void>();
  private renamed = new Set<(workspace: string) => void>();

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

  /** Hear of each chat that was given a name, by its workspace. */
  onNamed(listener: (workspace: string) => void) {
    this.renamed.add(listener);
    return () => void this.renamed.delete(listener);
  }

  /**
   * Have a new chat named from its first question with `name`, beside its
   * answer: the name shows on the answer while it's written, and the chat
   * keeps it. Without one, its question names it.
   */
  name(where: Where, question: string, name: (chat: string, question: string) => Promise<string>) {
    void name(where.chat, question).then((title) => {
      const now = this.in(where.workspace, where.chat);
      if (now) this.set(this.writing.map((a) => (a === now ? { ...a, title } : a)));
      this.renamed.forEach((listener) => listener(where.workspace));
    }, () => {});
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
   * What the person wrote in `chat`: while an answer is written there it's told to steer it (`steer`), and
   * otherwise, or when that answer ended meanwhile, it's the next question, asked with `ask`.
   */
  async say(
    ask: ChatAsker,
    steer: (chat: string, text: string) => Promise<boolean>,
    where: Where,
    text: string,
    page: string | null,
    before?: () => Promise<void>,
  ): Promise<void> {
    if (this.in(where.workspace, where.chat) && (await this.steer(where, text, steer))) return;
    await this.ask(ask, where, text, page, before);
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
    .map((a) => ({
      id: a.chat,
      title: a.title ?? a.turn.question.split("\n")[0].trim(),
      asked: a.turn.asked,
      agent: a.agent,
      task: a.task,
      step: a.step,
    }));
  return [...started.reverse(), ...chats].map((c) => {
    const writing = here.find((a) => a.chat === c.id);
    return { ...c, answering: !!writing, asking: !!writing?.asking.length };
  });
}
