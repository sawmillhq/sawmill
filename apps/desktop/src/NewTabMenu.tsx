// Opening something from the sidebar in a new tab (tabs.ts): a ⌘-click on
// its row, or "Open in new tab" in the menu a right-click on it shows: a
// page's or an agent's own (pageRows.tsx), or for a row without one this.
// The rows themselves don't change: a ⌘-click marks the next opening as one
// for a new tab, and the menu opens the row with that mark set.
import { type MouseEvent, type PointerEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import { onMenuKeyDown, useDismiss } from "./menu.ts";
import { modHeld } from "./shortcuts.ts";

/** The rows that open something in the main pane: an item in the sidebar's lists, a page in a tree, Inbox and Scheduled. */
const ROWS = ".row-button, [data-page], [data-tab]";

/**
 * `openPage`: what a page tree's row opens, as its row is no button. Gives
 * the events for the sidebar, the menu, and `take`, which says whether the
 * opening under way is for a new tab (once: it clears the mark).
 */
export function useNewTabMenu(openPage: (space: string, page: string) => void) {
  const marked = useRef(false);
  const [menu, setMenu] = useState<{ x: number; y: number; row: HTMLElement } | null>(null);

  const take = useCallback(() => {
    const was = marked.current;
    marked.current = false;
    return was;
  }, []);

  /** `run` opens something, which goes in a new tab. */
  const inNewTab = useCallback((run: () => void) => {
    marked.current = true;
    run();
    marked.current = false;
  }, []);

  const open = (row: HTMLElement) =>
    inNewTab(() => {
      const button = row.matches("button") ? row : row.querySelector<HTMLElement>(".row-button");
      const space = row.closest<HTMLElement>("[data-space]")?.dataset.space;
      if (button) button.click();
      else if (row.dataset.page && space) openPage(space, row.dataset.page);
    });

  const events = {
    // A ⌘-click: what it opens goes in a new tab. A page tree's row opens
    // as the pointer is let go, a button as it's clicked right after: the
    // mark lasts until both are done.
    onPointerDownCapture: (e: PointerEvent) => {
      if (e.button !== 0 || !modHeld(e) || !(e.target as HTMLElement).closest(ROWS)) return;
      marked.current = true;
      const clear = () => setTimeout(() => (marked.current = false));
      window.addEventListener("pointerup", clear, { once: true, capture: true });
    },
    onContextMenu: (e: MouseEvent) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>(ROWS);
      // A row with a menu of its own has opened it.
      if (!row || e.defaultPrevented) return;
      e.preventDefault();
      // From the keyboard (the menu key) it has no place: under the row.
      const r = row.getBoundingClientRect();
      setMenu(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY, row } : { x: r.left + 16, y: r.bottom, row });
    },
  };

  const close = useCallback(() => setMenu(null), []);
  const root = useRef<HTMLDivElement>(null);
  useDismiss(root, !!menu, close);
  useLayoutEffect(() => root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus(), [menu]);

  const shown = menu && (
    <div
      ref={root}
      className="menu new-tab-menu"
      role="menu"
      aria-label="Row"
      style={{ left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 48) }}
      onKeyDown={onMenuKeyDown}
    >
      <button
        role="menuitem"
        className="menu-item"
        onClick={() => {
          close();
          open(menu.row);
        }}
      >
        <span className="menu-label">Open in new tab</span>
      </button>
    </div>
  );

  return { events, menu: shown, take, inNewTab };
}
