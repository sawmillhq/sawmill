// The page in the side pane, for each of the two modes (panes.ts,
// modes.ts): Work's stays beside whatever Work's main pane holds, and
// Library's beside the page it was opened from. Each mode keeps its own
// while the other shows.
import { useCallback, useRef, useState } from "react";
import type { Mode } from "./modes.ts";
import { type Beside, WORK_HOST, pageHost, sidePageShown } from "./panes.ts";
import { useSlide } from "./slide.ts";

/**
 * `mode`: the main pane's. `space`: the one at hand. `mainPage`: the page
 * in the main pane, in that space.
 */
export function useSidePage(mode: Mode, space: string, mainPage: string | null) {
  const [pages, setPages] = useState<Record<Mode, Beside | null>>({ work: null, library: null });
  const put = useCallback((of: Mode, page: Beside | null) => setPages((now) => ({ ...now, [of]: page })), []);
  const host = mode === "work" ? WORK_HOST : mainPage ? pageHost(mainPage) : null;
  const shown = sidePageShown(pages[mode], space, host);
  // Put away, it slides out. Opening it in the main pane ("Fill the
  // window") takes it away at once.
  const slide = useSlide<HTMLElement>(!!shown);
  const last = useRef(pages[mode]);
  if (shown) last.current = pages[mode];
  const leaving = slide.closing ? sidePageShown(last.current, space, host) : null;
  return {
    /** The page that shows, and the one in the pane: that one too while it slides out. */
    shown,
    id: shown ?? leaving,
    /** The text to select in it. */
    find: (shown ? pages[mode] : last.current)?.find ?? null,
    slide,
    /** Open a page beside what the main pane holds, in place of one that's there. */
    open: (page: string, find: string | null = null) => {
      if (host) put(mode, { space, host, page, find });
    },
    /** Put this mode's away. */
    close: useCallback(() => put(mode, null), [put, mode]),
    /** Set a mode's page: null puts it away. */
    put,
  };
}
