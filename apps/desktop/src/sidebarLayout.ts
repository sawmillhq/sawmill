// The widths of what's beside the main pane (the sidebar, and the side pane
// for a conversation and for a page) and whether the sidebar is shown. Kept per device (in
// the window's local storage), not in the workspace: it's how this screen is
// set up, not something to sync.
import { useCallback, useEffect, useState } from "react";

export interface WidthLimits {
  min: number;
  default: number;
  max: number;
}

export const SIDEBAR_WIDTH = { min: 180, default: 260, max: 520 } as const;
export const CHAT_WIDTH = { min: 300, default: 400, max: 760 } as const;
/** A page in the side pane: wider than a conversation, as it's read like a page. */
export const SIDE_PAGE_WIDTH = { min: 380, default: 640, max: 960 } as const;

export function clampWidth(width: number, limits: WidthLimits): number {
  if (!Number.isFinite(width)) return limits.default;
  return Math.round(Math.min(limits.max, Math.max(limits.min, width)));
}

/** State saved under `key`, read back with `read` (which gets `{}` when nothing usable was saved). */
function useSaved<T>(key: string, read: (saved: Record<string, unknown>) => T) {
  const [state, setState] = useState(() => {
    try {
      return read(JSON.parse(localStorage.getItem(key) ?? "{}") ?? {});
    } catch {
      return read({});
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      // Not saved: it resets on the next start, nothing worse.
    }
  }, [key, state]);
  return [state, setState] as const;
}

const savedWidth = (saved: Record<string, unknown>, limits: WidthLimits) =>
  clampWidth(typeof saved.width === "number" ? saved.width : limits.default, limits);

export function useSidebarLayout() {
  const [layout, setLayout] = useSaved("sidebar", (saved) => ({
    width: savedWidth(saved, SIDEBAR_WIDTH),
    hidden: saved.hidden === true,
  }));
  return {
    ...layout,
    setWidth: useCallback(
      (width: number) => setLayout((l) => ({ ...l, width: clampWidth(width, SIDEBAR_WIDTH) })),
      [setLayout],
    ),
    toggle: useCallback(() => setLayout((l) => ({ ...l, hidden: !l.hidden })), [setLayout]),
  };
}

/** A width kept under `key`, within `limits`. */
function useWidth(key: string, limits: WidthLimits) {
  const [layout, setLayout] = useSaved(key, (saved) => ({ width: savedWidth(saved, limits) }));
  return {
    width: layout.width,
    setWidth: useCallback((width: number) => setLayout({ width: clampWidth(width, limits) }), [setLayout, limits]),
  };
}

/** The side pane's width when it shows the conversation. */
export const useChatWidth = () => useWidth("chatWidth", CHAT_WIDTH);

/** The side pane's width when it shows a page. */
export const useSidePageWidth = () => useWidth("sidePageWidth", SIDE_PAGE_WIDTH);
