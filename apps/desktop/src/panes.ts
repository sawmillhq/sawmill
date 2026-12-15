// The window's panes: one thing, or two side by side (product-design.md,
// "Panes"). The main pane holds a page, the Inbox, an agent or the
// conversation. The side pane holds a page opened beside what's in the
// main one (a database's row in Library, a document in Work) or the
// conversation. This is the logic, apart from how it's drawn (WorkspaceView.tsx);
// which mode the main pane's thing belongs to is in modes.ts.

/** Where the conversation shows: filling the main pane, beside it, or put away. */
export type ChatPlace = "main" | "side" | "off";

/** What a setting saved before stands for; "on" is from when the chat was only ever beside the page or floating. */
export function chatPlaceOf(saved: string | null): ChatPlace {
  if (saved === "main") return "main";
  return saved === "side" || saved === "on" ? "side" : "off";
}

/** The least room the main pane keeps beside a side pane. */
export const MAIN_ROOM = 420;

/**
 * A page in the side pane. It was opened from what the main pane held then
 * (`host`), and shows only while that is still there: a row goes when
 * another page takes its database's place. `find`: text to select in it,
 * when it was opened from a search.
 */
export interface Beside {
  space: string;
  host: string;
  page: string;
  find?: string | null;
}

/**
 * Work as a side page's `host`, whatever its main pane holds: a document
 * beside stays from one conversation to the next, and to the Inbox.
 */
export const WORK_HOST = "work";

/** A page in the main pane, as a side page's `host`. */
export const pageHost = (page: string) => `page:${page}`;

/**
 * The page the side pane shows, given what the main pane holds in `space`
 * (`host`; null: nothing a page opens beside). None when its host is gone,
 * or when it is the main pane's own page: one page never shows twice.
 */
export function sidePageShown(side: Beside | null, space: string, host: string | null): string | null {
  if (!side || !host || side.space !== space || side.host !== host) return null;
  return pageHost(side.page) === host ? null : side.page;
}

/**
 * Whether a window of this `width` is too narrow for two panes side by
 * side: the side pane then lies over the main one. `sideMin` is the least
 * width of what the side pane shows.
 */
export function sideLiesOver(width: number, sidebar: number, sideMin: number): boolean {
  return width - sidebar < MAIN_ROOM + sideMin;
}

/**
 * What the conversation's key does: puts it away when it shows beside the
 * main pane, and otherwise shows it (beside what's open, in front of a page
 * that lay over it, or where it already is, to type in).
 */
export function chatKey(chat: ChatPlace, covered: boolean): "show" | "close" {
  return chat === "side" && !covered ? "close" : "show";
}
