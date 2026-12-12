// Where a menu fixed to the window goes (a database's column, a view, a
// row's property): under what opened it when it fits there, above it when
// it fits there instead, and otherwise as low as the window lets it, never
// taller than the window, scrolling what doesn't fit.
import { type CSSProperties, type RefObject, useLayoutEffect, useState } from "react";

/** How close to the window's edges a menu may come. */
export const MARGIN = 8;
/** The space between a menu and what opened it. */
const GAP = 4;

interface Size {
  width: number;
  height: number;
}

/** What opened the menu: a button's box, or a point (a right-click). */
export interface Anchor {
  left: number;
  top: number;
  bottom: number;
}

/** The menu's place and, when it's taller than the window, its height. */
export interface MenuPlace {
  left: number;
  top: number;
  maxHeight?: number;
}

export function placeMenuIn(anchor: Anchor, menu: Size, window: Size): MenuPlace {
  const left = Math.max(MARGIN, Math.min(anchor.left, window.width - menu.width - MARGIN));
  const below = anchor.bottom + GAP;
  if (below + menu.height <= window.height - MARGIN) return { left, top: below };
  const above = anchor.top - GAP - menu.height;
  if (above >= MARGIN) return { left, top: above };
  const room = window.height - 2 * MARGIN;
  if (menu.height > room) return { left, top: MARGIN, maxHeight: room };
  return { left, top: window.height - MARGIN - menu.height };
}

/**
 * The style for `menu`, fixed to the window, opened from `anchor` (null
 * while it's closed). Placed again when the menu changes size (a step with
 * a list) and when the window does.
 */
export function useMenuPlace(menu: RefObject<HTMLElement | null>, anchor: Anchor | null): CSSProperties | null {
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const [, setWindowSize] = useState(0);

  useLayoutEffect(() => {
    if (!anchor) return setPlace(null);
    const resized = () => setWindowSize((n) => n + 1);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, [anchor]);

  // Placed first where it would go, then measured and placed for good; its
  // natural height is what counts, so the cap is taken off to measure it.
  useLayoutEffect(() => {
    const el = menu.current;
    if (!anchor || !el) return;
    const capped = el.style.maxHeight;
    el.style.maxHeight = "none";
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    el.style.maxHeight = capped;
    const next = placeMenuIn(anchor, size, { width: window.innerWidth, height: window.innerHeight });
    if (next.left !== place?.left || next.top !== place?.top || next.maxHeight !== place?.maxHeight) setPlace(next);
  });

  if (!anchor) return null;
  if (place?.maxHeight) return { ...place, overflowY: "auto" };
  // Before it's measured: under its anchor, out of sight, so it never shows in the wrong place.
  return place ?? { left: anchor.left, top: anchor.bottom + GAP, visibility: "hidden" };
}
