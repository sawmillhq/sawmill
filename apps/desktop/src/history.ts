// Back and forward, as in a browser: the places shown in the main pane (a
// page, an agent's skill among them, an agent's page, the Inbox, the
// conversation), in the order they were visited. Kept only while the window
// is open.

import { useEffect, useRef, useState } from "react";
import { listenForSwipes } from "./swipe.ts";
import type { ItemRef } from "./inbox.ts";

export type Place =
  /** With `agent`: the agent's skill, or a page under one, which is Work's. */
  | { kind: "page"; space: string; page: string; agent?: string }
  | { kind: "agent"; space: string; agent: string }
  | { kind: "inbox"; item: ItemRef | null }
  /** Every conversation, from the sidebar's "Activity". */
  | { kind: "activity" }
  /** Every skill that starts by itself, from the sidebar's "Scheduled". */
  | { kind: "schedules" }
  /** The conversation, filling the main pane: whichever chat it shows. */
  | { kind: "chat" };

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

/** The same page, whether or not it was known yet to be an agent's. */
function samePage(a: Place | undefined, b: Place): boolean {
  return a?.kind === "page" && b.kind === "page" && a.space === b.space && a.page === b.page;
}

/**
 * `place` is shown now. Something new after going back drops what was
 * ahead, as a browser does. The page shown, learned to be an agent's (or
 * no longer one), takes the place it had.
 */
export function visit(history: History, place: Place): History {
  if (samePlace(history.places[history.at] ?? null, place)) return history;
  if (samePage(history.places[history.at], place)) {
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
  const off = !samePlace(history.places[history.at] ?? null, shown);
  for (let i = history.at + (off && by < 0 ? 0 : by); i >= 0 && i < history.places.length; i += by) {
    if (exists(history.places[i])) return i;
  }
  return null;
}

/**
 * The window's history: `shown` is visited as it changes; `goTo` steps to
 * one of its places (`backTo`, `forwardTo`), which `go` then shows. The
 * mouse's back and forward buttons step too, and so does a swipe with two
 * fingers on a trackpad (swipe.ts). `places` is every place it holds, in
 * the order they were visited.
 */
export function useHistory(shown: Place | null, exists: (place: Place) => boolean, go: (place: Place) => void) {
  const [history, setHistory] = useState(NO_HISTORY);
  const shownKey = JSON.stringify(shown);
  useEffect(() => {
    if (shown) setHistory((now) => visit(now, shown));
  }, [shownKey]);
  const backTo = step(history, -1, shown, exists);
  const forwardTo = step(history, 1, shown, exists);
  const goTo = (at: number | null) => {
    if (at === null) return;
    const place = history.places[at];
    setHistory((now) => ({ ...now, at }));
    go(place);
  };
  const goBy = useRef((_by: -1 | 1) => {});
  goBy.current = (by) => goTo(by < 0 ? backTo : forwardTo);
  const canGo = useRef((_by: -1 | 1): boolean => false);
  canGo.current = (by) => (by < 0 ? backTo : forwardTo) !== null;
  useEffect(() => {
    const onMouse = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      goBy.current(event.button === 3 ? -1 : 1);
    };
    window.addEventListener("mouseup", onMouse);
    const stopSwipes = listenForSwipes(
      (by) => {
        if (!canGo.current(by)) return false;
        goBy.current(by);
        return true;
      },
      (by) => canGo.current(by),
    );
    return () => {
      window.removeEventListener("mouseup", onMouse);
      stopSwipes();
    };
  }, []);
  return { backTo, forwardTo, goTo, places: history.places };
}
