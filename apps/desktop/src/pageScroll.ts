// Where each page was scrolled to, for as long as the app runs: back on a
// page, it's where you left it, and a page you haven't been on opens at its
// top (not wherever the page before it was scrolled to). The same for what
// else the main pane shows: what's done, a project's page, a skill.
import { useLayoutEffect } from "react";

const places = new Map<string, number>();

/**
 * Puts `scroller` where page `key` was left (or at the top), unless
 * `restore` is false, and keeps note of where it goes from then on. Returns
 * the function that stops: call it before the page leaves the screen, as
 * the scroller jumps when the next page replaces it.
 */
export function keepPlace(scroller: HTMLElement, key: string, restore = true): () => void {
  if (restore) scroller.scrollTop = places.get(key) ?? 0;
  const onScroll = () => places.set(key, scroller.scrollTop);
  scroller.addEventListener("scroll", onScroll, { passive: true });
  return () => scroller.removeEventListener("scroll", onScroll);
}

/**
 * `keepPlace` for a view in the main pane that isn't a page, under `key`,
 * from when what it shows is there (`ready`): until then it's at the top.
 * All such views scroll in the one `.main-scroll`, which would otherwise
 * stay where the view before left it.
 */
export function useKeptPlace(key: string, ready = true) {
  useLayoutEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".main-scroll");
    if (!scroller) return;
    if (ready) return keepPlace(scroller, key);
    scroller.scrollTop = 0;
  }, [key, ready]);
}
