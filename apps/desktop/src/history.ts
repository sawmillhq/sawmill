// Back and forward, as in a browser: the places shown in the main pane (a
// page, an agent's skill among them, an agent's page, the Inbox, the
// conversation), in the order they were visited. Each tab has its own
// (tabs.ts).

import type { ItemRef } from "./inbox.ts";
import type { Mode } from "./modes.ts";

export type Place =
  /** With `agent`: the agent's skill, or a page under one; with `task`: a task. Both are Work's. */
  | { kind: "page"; space: string; page: string; agent?: string; task?: true }
  | { kind: "agent"; space: string; agent: string }
  | { kind: "inbox"; item: ItemRef | null }
  /** Every conversation, from the sidebar's "Activity". */
  | { kind: "activity" }
  /** Every skill that starts by itself, from the sidebar's "Scheduled". */
  | { kind: "schedules" }
  /** Every task that is done, from "Done tasks" under Activity. */
  | { kind: "done" }
  /**
   * The conversation, filling the main pane, and which chat it shows once
   * that's known (none: a new one, or one not known yet). Each chat is a
   * place of its own.
   */
  | { kind: "chat"; space?: string; chat?: string; agent?: string | null }
  /** A new tab, before anything is chosen in it: search, a new page, a new chat (tabs.ts). */
  | { kind: "new"; mode: Mode };

/**
 * What the main pane holds of its own (WorkspaceView.tsx). The conversation filling
 * it is where the conversation is (`chatPlace`, conversationPlace.ts), as
 * that's also beside or put away.
 */
export type MainPlace = Exclude<Place, { kind: "chat" }>;

export interface History {
  places: Place[];
  /** Where in `places` the window is; -1 while empty. */
  at: number;
}

export const NO_HISTORY: History = { places: [], at: -1 };

/** As many places as are kept; the oldest go first. */
const KEPT = 100;

function samePlace(a: Place | null, b: Place | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The same spot: the same page, whether or not it was known yet to be an
 * agent's, or the same chat, whoever it was known to be with; and a chat
 * not known yet (`a`) is the one it turns out to be.
 */
function sameSpot(a: Place | null | undefined, b: Place | null): boolean {
  if (a?.kind === "chat" && b?.kind === "chat") return !a.chat || (a.space === b.space && a.chat === b.chat);
  return a?.kind === "page" && b?.kind === "page" ? a.space === b.space && a.page === b.page : samePlace(a ?? null, b);
}

/**
 * `place` is shown now. Something new after going back drops what was
 * ahead, as a browser does. The page shown, learned to be an agent's (or
 * no longer one), takes the place it had, and so does a chat learned to be
 * one. A chat not known yet leaves the chat before it in its place: it's
 * one of its own once it's known. What's chosen in a new tab takes the new
 * tab's place: back never leads to it.
 */
export function visit(history: History, place: Place): History {
  const now = history.places[history.at];
  if (samePlace(now ?? null, place) || (place.kind === "chat" && !place.chat && now?.kind === "chat")) return history;
  if (sameSpot(history.places[history.at], place) || history.places[history.at]?.kind === "new") {
    const places = history.places.map((p, i) => (i === history.at ? place : p));
    return { ...history, places };
  }
  const places = [...history.places.slice(0, history.at + 1), place].slice(-KEPT);
  return { places, at: places.length - 1 };
}

/**
 * Where back (-1) or forward (1) leads from `shown` (null with nothing
 * open), skipping places that are gone; null when there's nowhere.
 * With something other than the history's place shown (nothing), back
 * starts at that place itself.
 */
export function step(history: History, by: -1 | 1, shown: Place | null, exists: (place: Place) => boolean): number | null {
  const off = !sameSpot(history.places[history.at], shown);
  for (let i = history.at + (off && by < 0 ? 0 : by); i >= 0 && i < history.places.length; i += by) {
    if (exists(history.places[i])) return i;
  }
  return null;
}
