// What the chat's Rust commands (src-tauri/src/chat.rs, chat/steps.rs) send
// the window, as types; api.ts passes them on with its calls.

/** Something the AI did in the workspace for an answer (src-tauri/src/chat/steps.rs). */
export interface ChatStep {
  /** What it did, read before `what`: "Read", "Created", "Searched for". */
  did: string;
  /** What it did that to, as it was called then: a page's title, the words searched for. */
  what?: string;
  /** The page to open for it. */
  page?: string;
  /** It made or changed something. */
  changed: boolean;
  /** The tool refused: nothing was read or changed. */
  failed: boolean;
  /** How much of the answer was written by then: what came before it was said on the way. Missing in older chats. */
  after?: number;
}

/** A question in the chat and what came of it. */
export interface ChatTurn {
  question: string;
  /** Milliseconds since the Unix epoch. */
  asked: number;
  /** When the answer ended, in the same; missing while it's written, and in older chats. */
  answered?: number;
  /** Markdown; as far as it got, when it was stopped or failed. */
  answer: string;
  steps: ChatStep[];
  /** What the person said while it answered, to steer it. */
  said?: ChatSaid[];
  /** Why there's no whole answer. */
  problem?: string;
  /** The person stopped it. */
  stopped: boolean;
  /** Something to know about how it answered, such as fast mode being off. */
  notice?: string;
}

/** Something the person said while the answer was written (src-tauri/src/chat.rs). */
export interface ChatSaid {
  text: string;
  /** How much of the answer was written by then. */
  after: number;
  /** It took it in; until then it waits for its next step. */
  heard?: boolean;
}

/** Something an agent asks to do on this device, waiting for the person's yes (src-tauri/src/chat/steps.rs). */
export interface ChatAsking {
  /** What the answer goes to. */
  id: string;
  /** What it wants to do, read before `what`: "Run the command". */
  does: string;
  /** What to, whole: the command, the file, the address. */
  what?: string | null;
  /** Why, as it says it. */
  why?: string | null;
  /** When it asks to read: the folder (the project the file is in) to allow for good instead. */
  folder?: string | null;
}

/** The person's answer to what an agent asks: whether it may, and with `folder`, that it may read there from now on. */
export interface ChatReply {
  yes: boolean;
  folder?: string;
}

/**
 * What happens while an answer is written: the next piece of text, a step
 * that's done, or something it asks the person first.
 */
export type ChatProgress =
  | { type: "text"; text: string }
  | { type: "step"; step: ChatStep }
  | { type: "asking"; asking: ChatAsking }
  | { type: "heard"; text: string };

/** A chat in the list of earlier ones. */
export interface ChatSummary {
  id: string;
  /** What it's about: the name the AI gave it, or else its first question, shortened. */
  title: string;
  /** When its last question was asked, in milliseconds since the Unix epoch. */
  asked: number;
  /** When its last answer ended, in the same; missing in older chats. */
  answered?: number;
  /** The agent it's with, by id; null: Sawyer. */
  agent: string | null;
  /** The model and effort it was last asked with, by id; missing: the chats'. */
  model?: string | null;
  effort?: string | null;
  fast?: boolean | null;
  /** The task and step it works on, by id; missing: none. */
  task?: string | null;
  step?: string | null;
  /** The Inbox item of its agent it was started about, by id; missing: none. */
  item?: string | null;
  /** The Inbox items its agent reported in it, by id: answers to them carry on here. */
  reported?: string[];
  /**
   * When it was said to be done, in the same: by the person, or by its
   * agent. Missing or null: it isn't. A task's conversation has none.
   */
  done?: number | null;
  /** Its last answer failed or was stopped. */
  failed?: boolean;
}
