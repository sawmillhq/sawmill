// The window's two modes (product-design.md, "Two modes"): Work, for the
// Inbox, the conversations and the agents, and Library, for the pages. The
// sidebar shows the mode of what the main pane holds, and its switch leads
// to where the other mode was left. This is the logic, apart from how it's
// drawn (Sidebar.tsx).
import { useRef, useState } from "react";
import type { Place } from "./history.ts";
import type { ChatPlace } from "./panes.ts";

export type Mode = "work" | "library";

/**
 * The mode of what the main pane holds (null: nothing). A page is
 * Library's, and so is an empty pane, which offers a page to start with;
 * the Inbox, a conversation, Activity, a task, an agent and its skills
 * (pages of the agent) are Work's. A new tab is the mode's it was opened in.
 */
export function modeOf(main: Place | null): Mode {
  if (main?.kind === "new") return main.mode;
  return main === null || (main.kind === "page" && !main.agent && !main.task) ? "library" : "work";
}

/**
 * Where a page that is asked for opens (a search result, a link, a page
 * an agent shows): beside what Work's main pane holds, which never holds
 * a page, or in Library's main pane. The side pane shows pages of the
 * space at hand (`current`) only, so from Work a page of another space
 * opens in Library.
 */
export function pageGoes(mode: Mode, space: string, current: string): "beside" | "main" {
  return mode === "work" && space === current ? "beside" : "main";
}

/** The other mode the sidebar shows than the main pane's (`from`). */
type Browsing = { to: Mode; from: Mode };

/**
 * What the sidebar browses once the main pane shows another mode or tab:
 * nothing, so it follows. Except when the last tab closed (`tab`
 * undefined): the pane is then empty, which is Library's, but the
 * sidebar stays in the mode it showed (`shown`).
 */
export function browsingAfter(shown: Mode, mode: Mode, tab: number | undefined): Browsing | null {
  return tab === undefined && shown !== mode ? { to: shown, from: mode } : null;
}

/**
 * The mode the sidebar shows: the main pane's (`mode`), or the other one
 * the switch was turned to while no tab showed it (`browse`). Only the
 * sidebar changes then, until the main pane shows another mode or another
 * tab (`tab`, its id) is selected (`browsingAfter`).
 */
export function useSidebarMode(mode: Mode, tab: number | undefined) {
  const [browsing, setBrowsing] = useState<Browsing | null>(null);
  const [seen, setSeen] = useState({ mode, tab });
  const shownIn = (now: Browsing | null, of: Mode) => (now && now.from === of ? now.to : of);
  let now = browsing;
  // Worked out while rendering, so the sidebar never shows the other mode for a moment.
  if (seen.mode !== mode || seen.tab !== tab) {
    now = browsingAfter(shownIn(browsing, seen.mode), mode, tab);
    setSeen({ mode, tab });
    setBrowsing(now);
  }
  return {
    shown: shownIn(now, mode),
    browse: (to: Mode) => setBrowsing(to === mode ? null : { to, from: mode }),
  };
}

/** What a mode had beside its main pane when it was left: where the conversation was, and which one. */
export interface Left {
  chat: ChatPlace;
  showing: { space: string; chat: string } | null;
}

export const NOTHING_LEFT: Left = { chat: "off", showing: null };

/**
 * What to remember of a mode as it's left, after what was remembered
 * before (`was`): where the conversation is (`chat`), and which it is
 * (`showing`) while it shows.
 */
export function leave(was: Left, chat: ChatPlace, showing: Left["showing"]): Left {
  return { chat, showing: chat === "off" ? was.showing : showing };
}

/**
 * Where the conversation goes when the switch leads to a mode's `place`,
 * given where it was when that mode was left. Filling the window is
 * Work's place itself; otherwise it is beside again, or stays put away.
 */
export function chatOnReturn(place: Place | null, left: Left): ChatPlace {
  return place?.kind === "chat" ? "main" : left.chat === "side" ? "side" : "off";
}

/**
 * What each mode had when it was last left, noted as the window goes from
 * one to the other, however it gets there: the switch, "Fill the window",
 * back, a link. `chat` and `showing`: the conversation's place and which
 * it is, now.
 */
export function useLeft(mode: Mode, chat: ChatPlace, showing: Left["showing"]): Record<Mode, Left> {
  const left = useRef<Record<Mode, Left>>({ work: NOTHING_LEFT, library: NOTHING_LEFT });
  // As it was the last time the window showed in a mode: what it leaves when the mode changes.
  const seen = useRef({ mode, chat, showing });
  const was = seen.current;
  if (was.mode !== mode) left.current[was.mode] = leave(left.current[was.mode], was.chat, was.showing);
  seen.current = { mode, chat, showing };
  return left.current;
}

/** The space a place is in, when it says: a page, an agent, a conversation, an Inbox item. */
export function spaceOf(place: Place | null): string | null {
  if (place?.kind === "page" || place?.kind === "agent") return place.space;
  if (place?.kind === "chat") return place.space ?? null;
  return place?.kind === "inbox" ? (place.item?.space ?? null) : null;
}
