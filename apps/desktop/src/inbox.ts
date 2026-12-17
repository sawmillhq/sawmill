// The Inbox's logic, apart from how it looks (InboxView.tsx): the
// workspace's items in one list, an item's blocks as the window draws them,
// and when it was made or updated in words (agents-design.md, "Inbox items").
import type { ChatSummary, InboxItem } from "./api.ts";
import { type Answering, chatWhen } from "./chat.ts";
import { devicePref } from "./devicePref.ts";

/** Which item is open: ids alone, so it stays open while the list is read again. */
export interface ItemRef {
  agent: string;
  id: string;
}

export const sameItem = (a: ItemRef, b: ItemRef) => a.agent === b.agent && a.id === b.id;

/** An item among the workspace's, in a word: a list's key, and which card the keyboard is on. */
export const itemKey = (item: ItemRef) => `${item.agent}\n${item.id}`;

/** The items, the last updated first. */
export function lastUpdatedFirst(items: InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id));
}

/** Whether the Inbox lists the items made first at the top, as they came, or the newest. */
export type InboxOrder = "oldest" | "newest";

/** The order the Inbox lists its items in, on this device: as they came unless the person chose otherwise. */
export const inboxOrder = devicePref<InboxOrder>(
  "sawmill.inboxOrder",
  (saved) => (saved === "newest" ? "newest" : "oldest"),
  () => {},
);

/** Whether the Inbox shows its items as a list of cards, or one item at a time with a way to the one before and after. */
export type InboxLayout = "list" | "one";

/** How the Inbox shows its items, on this device: as a list unless the person chose otherwise. */
export const inboxLayout = devicePref<InboxLayout>(
  "sawmill.inboxLayout",
  (saved) => (saved === "one" ? "one" : "list"),
  () => {},
);

/**
 * The item one at a time shows: the one open, or else the one at `at` (where
 * the person left off), or the last when fewer are left; null with none.
 */
export function shownOne(items: InboxItem[], open: ItemRef | null, at: number): InboxItem | null {
  const item = open && items.find((item) => sameItem(item, open));
  return item || items[Math.min(Math.max(at, 0), items.length - 1)] || null;
}

/** The item before `item` in `items` (`step` -1) or after it (1); null at either end. */
export function stepFrom(items: InboxItem[], item: ItemRef, step: -1 | 1): InboxItem | null {
  const at = items.findIndex((other) => sameItem(other, item));
  return at < 0 ? null : (items[at + step] ?? null);
}

/** Which way a key moves one at a time: ← or K to the item before, → or J to the one after. */
export function oneStep(key: string): -1 | 1 | 0 {
  return key === "arrowleft" || key === "k" ? -1 : key === "arrowright" || key === "j" ? 1 : 0;
}

/** The items in the order the Inbox lists them: by when they were made, in `order`. */
export function ordered(items: InboxItem[], order: InboxOrder = "oldest"): InboxItem[] {
  return [...items].sort((a, b) => (order === "oldest" ? a.made - b.made : b.made - a.made) || a.id.localeCompare(b.id));
}

/**
 * Whether an item waits for a person: it says why, or has something to
 * answer. The Inbox holds only these; agents report nothing else, and an
 * item that's only to read, from before, is left out.
 */
export const needsYou = (item: InboxItem) => !!item.needs || !!decisionOf(item.decision);

/**
 * The one thing an item asks: options to choose one of, or several when
 * `multiple`; one alone is something to agree to. Where there's a choice,
 * its agent may say which it recommends. With `other`, the person can also
 * choose "Other" and answer in their own words.
 */
export interface Decision {
  question: string;
  options: { label: string; detail?: string; recommended?: true }[];
  multiple: boolean;
  other: boolean;
}

/** Whether a decision is a choice to make, rather than one button to agree with. */
export const isChoice = (decision: Decision) => decision.options.length > 1 || decision.other;

/** An item's decision as written by its agent; null when it asks nothing this version can show. */
export function decisionOf(raw: unknown): Decision | null {
  const asked = (raw ?? {}) as { question?: unknown; options?: unknown; multiple?: unknown; other?: unknown };
  if (typeof asked.question !== "string") return null;
  const written = (Array.isArray(asked.options) ? asked.options : []).filter(
    (option: { label?: unknown } | null) => typeof option?.label === "string",
  ) as { label: string; detail?: unknown; recommended?: unknown }[];
  if (!written.length) return null;
  const multiple = asked.multiple === true && written.length > 1;
  // One of several is recommended, or some of them where several can be chosen.
  const recommended = written.filter((option) => option.recommended === true).slice(0, multiple ? undefined : 1);
  const options = written.map((option) => ({
    label: option.label,
    ...(typeof option.detail === "string" ? { detail: option.detail } : {}),
    ...(written.length > 1 && recommended.includes(option) ? { recommended: true as const } : {}),
  }));
  return { question: asked.question, options, multiple, other: asked.other === true };
}

/**
 * What's chosen in a decision: options, by their labels, and `other` when
 * "Other" is, with what's typed there (maybe nothing yet).
 */
export interface Chosen {
  options: string[];
  other?: string;
}

/** Whether a pick is an answer to send: something chosen, and "Other" not left empty. */
export const isAnswer = (pick: Chosen) =>
  (pick.options.length > 0 || pick.other !== undefined) && (pick.other === undefined || pick.other.trim() !== "");

/** An answer as the agent's chat shows it, on one line with what was asked: "Which hook? Use A". */
export function saidOf(decision: Decision, pick: Chosen): string {
  const other = pick.other?.trim();
  return `${decision.question} ${[...pick.options, ...(other ? [other] : [])].join(", ")}`;
}

/** The answer `pick` gives to `item`'s `decision`, on its way to the item's agent. */
export function answerOf(item: InboxItem, decision: Decision, pick: Chosen): ItemAnswer {
  const other = pick.other?.trim();
  return {
    agent: item.agent,
    id: item.id,
    options: pick.options,
    ...(other ? { other } : {}),
    said: saidOf(decision, pick),
    task: item.task,
    step: item.step,
  };
}

/** An item's answer on its way to its agent: the options chosen, by their labels, what was typed under "Other", and `said`, the answer as the agent's chat shows it. */
export interface ItemAnswer extends ItemRef {
  options: string[];
  other?: string;
  said: string;
  /** The task the item came from, and its step: the answer carries on there. */
  task?: string | null;
  step?: string | null;
}

/**
 * What the person chose in the decisions they touched, by `pickKey`. One
 * they haven't touched has what its agent recommends chosen.
 */
export type Picks = Record<string, Chosen>;

/**
 * An item's decision as it stands: what was chosen in it lasts while its
 * agent asks the same thing with the same options, also when it updates
 * the rest of the item, and no longer counts once that changes.
 */
export function pickKey(item: InboxItem): string {
  const decision = decisionOf(item.decision);
  const asks = decision && [decision.question, decision.multiple, decision.other, ...decision.options.map((o) => o.label)];
  return `${itemKey(item)}\n${JSON.stringify(asks)}`;
}

/**
 * What's chosen in an item's decision: the person's choice, or else what
 * its agent recommends; nothing when neither. Options in the item's order,
 * and only what it offers.
 */
export function chosenIn(item: InboxItem, decision: Decision, picks: Picks): Chosen {
  const picked = picks[pickKey(item)] ?? {
    options: decision.options.filter((option) => option.recommended).map((option) => option.label),
  };
  const options = decision.options.map((option) => option.label).filter((label) => picked.options.includes(label));
  return decision.other && picked.other !== undefined ? { options, other: picked.other } : { options };
}

/**
 * The answers to send for all of `items` that have something to choose,
 * each with what's chosen in it; `ready` once something is chosen in every
 * one. An item with one option alone, to agree to, is answered by itself.
 */
export function answersFor(items: InboxItem[], picks: Picks): { answers: ItemAnswer[]; ready: boolean } {
  let ready = true;
  const answers = items.flatMap((item) => {
    const decision = decisionOf(item.decision);
    if (!decision || !isChoice(decision)) return [];
    const pick = chosenIn(item, decision, picks);
    if (!isAnswer(pick)) ready = false;
    return [answerOf(item, decision, pick)];
  });
  return { answers, ready: ready && answers.length > 0 };
}

/** What a key does in the Inbox: the keyboard on another card, a choice made, answers sent, or an item opened, chatted about or marked done. */
export type InboxAction =
  | { kind: "move"; to: InboxItem }
  | { kind: "pick"; item: InboxItem; pick: Chosen }
  | { kind: "send"; answers: ItemAnswer[] }
  | { kind: "open" | "chat" | "done"; item: InboxItem };

/**
 * What `key` does (as `KeyboardEvent.key`, in lower case; `mod` with ⌘ or
 * Ctrl held) with `items` listed in this order and the keyboard on the
 * card `cursor`; null when it does nothing. J and K, or the arrows, move
 * between cards; a number chooses that option; Enter sends the card's
 * answer and ⌘Enter everyone's; O opens the item, C chats with its agent
 * and D marks one with nothing to answer done.
 */
export function keyAction(
  key: string,
  mod: boolean,
  items: InboxItem[],
  cursor: string | null,
  picks: Picks,
): InboxAction | null {
  if (mod) {
    const all = key === "enter" ? answersFor(items, picks) : null;
    return all?.ready ? { kind: "send", answers: all.answers } : null;
  }
  const at = items.findIndex((item) => itemKey(item) === cursor);
  const step = key === "j" || key === "arrowdown" ? 1 : key === "k" || key === "arrowup" ? -1 : 0;
  if (step) {
    // The first key puts it on the first card.
    const to = items[at < 0 ? 0 : Math.min(Math.max(at + step, 0), items.length - 1)];
    return to ? { kind: "move", to } : null;
  }
  const item = items[at];
  if (!item) return null;
  if (key === "o" || key === "arrowright") return { kind: "open", item };
  if (key === "c") return { kind: "chat", item };
  const decision = decisionOf(item.decision);
  if (!decision) return key === "d" ? { kind: "done", item } : null;
  const chosen = chosenIn(item, decision, picks);
  const { options } = decision;
  if (key === "enter") {
    // One alone is what Enter agrees to.
    const answer = isChoice(decision) ? chosen : { options: [options[0].label] };
    return isAnswer(answer) ? { kind: "send", answers: [answerOf(item, decision, answer)] } : null;
  }
  const n = isChoice(decision) && /^[1-9]$/.test(key) ? Number(key) : 0;
  // The number after the last option is "Other".
  if (decision.other && n === options.length + 1) {
    const pick = !decision.multiple
      ? { options: [], other: chosen.other ?? "" }
      : chosen.other === undefined
        ? { ...chosen, other: "" }
        : { options: chosen.options };
    return { kind: "pick", item, pick };
  }
  const option = n ? options[n - 1] : undefined;
  if (!option) return null;
  // Where several can be chosen, its number ticks it or unticks it.
  const pick = !decision.multiple
    ? { options: [option.label] }
    : {
        ...chosen,
        options: chosen.options.includes(option.label)
          ? chosen.options.filter((label) => label !== option.label)
          : [...chosen.options, option.label],
      };
  return { kind: "pick", item, pick };
}

/** How long an answer waits before it goes to its agent, so it can be taken back. */
export const HOLD_MS = 5000;

/**
 * Answers on their way: held for a moment before `send` gets them, so
 * they can be taken back. One round at a time: a new one sends the one
 * before it right away.
 */
export class Held {
  private held: ItemAnswer[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private changed = new Set<() => void>();

  constructor(private send: (answers: ItemAnswer[]) => void) {}

  /** The answers being held; a new array each time they change. */
  all = (): ItemAnswer[] => this.held;

  subscribe = (listener: () => void) => {
    this.changed.add(listener);
    return () => void this.changed.delete(listener);
  };

  hold(answers: ItemAnswer[]) {
    this.flush();
    this.set(answers);
    this.timer = setTimeout(() => this.flush(), HOLD_MS);
  }

  /** Send what's held now. */
  flush() {
    const answers = this.take();
    if (answers.length) this.send(answers);
  }

  /** Take back what's held: it never reaches an agent. */
  undo() {
    this.take();
  }

  private take(): ItemAnswer[] {
    clearTimeout(this.timer);
    const answers = this.held;
    if (answers.length) this.set([]);
    return answers;
  }

  private set(held: ItemAnswer[]) {
    this.held = held;
    this.changed.forEach((listener) => listener());
  }
}

/** Answers by the agent they go to and the task they came from: an agent gets those of one task as one message, which carries on in that task. */
export function byAgent(answers: ItemAnswer[]): ItemAnswer[][] {
  const groups = new Map<string, ItemAnswer[]>();
  for (const answer of answers) {
    const key = `${answer.agent}\n${answer.task ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), answer]);
  }
  return [...groups.values()];
}

/** What the chat with an item's agent starts with, so the agent knows which item it's about. */
export const chatAbout = (item: InboxItem) => `About “${item.title}”: `;

/**
 * The chat answers to items of one agent carry on in (`answers`): the one
 * they were all reported in, in `workspace`, unless it's answering now.
 * Null: a new one.
 */
export function answersChat(answers: ItemAnswer[], workspace: string, chats: ChatSummary[], writing: Answering[]): string | null {
  const { agent } = answers[0] ?? {};
  const found = chats.find(
    (chat) => chat.agent === agent && answers.every((answer) => chat.reported?.includes(answer.id)),
  );
  const busy = found && writing.some((a) => a.workspace === workspace && a.chat === found.id);
  return found && !busy ? found.id : null;
}

/**
 * What the chat about `item` starts with: the one it has (`chatOf`), or
 * else a new one with its agent about it, on its task.
 */
export function itemChatStart(item: InboxItem, workspace: string, chats: ChatSummary[], writing: Answering[]) {
  const chat = chatOf(item, workspace, chats, writing);
  if (chat) return { agent: item.agent, chat };
  const task = item.task && item.step ? { task: item.task, step: item.step } : undefined;
  return { agent: item.agent, draft: chatAbout(item), item: item.id, task };
}

/**
 * The chat started about `item` in `workspace`, if it has one: the one
 * being answered first, as it's listed once its first answer is in, or the
 * one asked in last among `chats`.
 */
export function chatOf(item: InboxItem, workspace: string, chats: ChatSummary[], writing: Answering[]): string | null {
  const about = (chat: { agent: string | null; item?: string | null }) => chat.agent === item.agent && chat.item === item.id;
  const answering = writing.find((a) => a.workspace === workspace && about(a));
  return answering?.chat ?? chats.find(about)?.id ?? null;
}

/**
 * A block of an item, as the window draws it. Blocks are written by an
 * agent, maybe through a newer version of the app: one this version can't
 * draw is "unknown", and says so in a line.
 */
export type Block =
  | { type: "text"; text: string }
  | { type: "facts"; facts: { label: string; value: string }[] }
  | { type: "unknown" };

export function blockOf(raw: unknown): Block {
  const block = (raw ?? {}) as { type?: unknown; text?: unknown; facts?: unknown };
  if (block.type === "text" && typeof block.text === "string") return { type: "text", text: block.text };
  if (block.type === "facts" && Array.isArray(block.facts)) {
    const facts = block.facts.flatMap((fact: { label?: unknown; value?: unknown } | null) =>
      typeof fact?.label === "string" && typeof fact.value === "string" ? [{ label: fact.label, value: fact.value }] : [],
    );
    if (facts.length) return { type: "facts", facts };
  }
  return { type: "unknown" };
}

/** When an item was last written, for the list: "16:00", "Yesterday", "3 Nov". */
export function itemWhen(item: InboxItem, now = Date.now(), locale?: string): string {
  return chatWhen(item.updated * 1000, now, locale);
}

/** Whether the agent has changed the item since it made it. */
export const wasUpdated = (item: InboxItem) => item.updated > item.made;
