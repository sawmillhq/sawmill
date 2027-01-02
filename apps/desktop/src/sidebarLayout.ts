// The widths of what's beside the main pane (the sidebar, and the side pane
// for a conversation and for a page) and whether the sidebar is shown. Kept per device (in
// the window's local storage), not in the workspace: it's how this screen is
// set up, not something to sync.
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { MAIN_ROOM, sideLiesOver } from "./panes.ts";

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

/** The strip of the main pane that stays in sight beside a side pane that lies over it. */
const OVER_GAP = 48;

/**
 * Where the side pane holding `kind` (none when it's closed) goes: beside
 * the main pane, or over it in a window too narrow for both (`pageOver`:
 * whether a page would); and `columns`, the layout's grid and the side
 * pane's widths.
 */
export function useSidePaneLayout(
  sidebarWidth: number,
  kind: "page" | "chat" | null,
  chatWidth: number,
  sidePageWidth: number,
): { sideOver: boolean; pageOver: boolean; columns: CSSProperties } {
  const lastKind = useRef<"page" | "chat">("chat");
  if (kind) lastKind.current = kind;
  const chatOver = useLiesOver(sidebarWidth, CHAT_WIDTH.min);
  const pageOver = useLiesOver(sidebarWidth, SIDE_PAGE_WIDTH.min);
  const sideOver = lastKind.current === "page" ? pageOver : chatOver;
  // Beside the main pane it gets the width asked for, as long as the main
  // pane keeps room to read (but never less than its own minimum). Over
  // it, as long as a strip of the main pane stays in sight.
  const sideWidth = (want: number, min: number) =>
    sideOver
      ? `min(${want}px, max(${min}px, calc(100vw - ${sidebarWidth + OVER_GAP}px)))`
      : `clamp(${min}px, calc(100vw - ${sidebarWidth + MAIN_ROOM}px), ${want}px)`;
  const sideColumn = sideOver || !kind ? "0px" : kind === "page" ? "var(--side-page-width)" : "var(--chat-width)";
  // The side pane's column is always there, so it slides open and closed
  // as the sidebar's does.
  const columns = {
    "--chat-width": sideWidth(chatWidth, CHAT_WIDTH.min),
    "--side-page-width": sideWidth(sidePageWidth, SIDE_PAGE_WIDTH.min),
    gridTemplateColumns: `${sidebarWidth}px 1fr ${sideColumn}`,
  } as CSSProperties;
  return { sideOver, pageOver, columns };
}

/** Whether the window is too narrow for a side pane at least `sideMin` wide beside the main one (panes.ts). */
function useLiesOver(sidebar: number, sideMin: number): boolean {
  const [over, setOver] = useState(() => sideLiesOver(window.innerWidth, sidebar, sideMin));
  useEffect(() => {
    const check = () => setOver(sideLiesOver(window.innerWidth, sidebar, sideMin));
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [sidebar, sideMin]);
  return over;
}
