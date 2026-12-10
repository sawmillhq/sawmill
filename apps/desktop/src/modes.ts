// The window's two modes (product-design.md, "Two modes"): Work, for the
// Inbox, the conversations and the agents, and Library, for the pages. The
// sidebar shows the mode of what the main pane holds, and its switch leads
// to where the other mode was left. This is the logic, apart from how it's
// drawn (Sidebar.tsx).
import type { Place } from "./history.ts";

export type Mode = "work" | "library";

/**
 * The mode of what the main pane holds (null: nothing). A page is
 * Library's, and so is an empty pane, which offers a page to start with;
 * the Inbox, a conversation, Activity and an agent with its skills are
 * Work's.
 */
export function modeOf(main: Place["kind"] | null): Mode {
  return main === null || main === "page" ? "library" : "work";
}

/**
 * Where the switch to `mode` leads: the place of its kind visited last
 * (`places`, in the order they were visited) that is still there. Null
 * when there's none yet.
 */
export function lastIn(mode: Mode, places: Place[], exists: (place: Place) => boolean): Place | null {
  for (let i = places.length - 1; i >= 0; i--) {
    if (modeOf(places[i].kind) === mode && exists(places[i])) return places[i];
  }
  return null;
}
