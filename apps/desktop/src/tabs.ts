// Tabs in the main pane: more than one page, skill, project or conversation
// open, each in a tab with its own back and forward (history.ts). One row
// of tabs, whatever they hold: selecting one shows it, and the sidebar
// shows its mode (modes.ts). What shows goes in the selected tab. They're
// kept on this device, in the window's local storage, so they're there
// after a restart; they never sync. Each workspace has tabs of its own,
// like a window of its own: switching workspaces switches tabs.

import { useEffect, useRef, useState } from "react";
import type { ProjectSummary, ChatSummary, PageSummary } from "./api.ts";
import { type History, NO_HISTORY, type Place, step, visit } from "./history.ts";
import { type ItemRef, sameItem } from "./inbox.ts";
import { type Mode, modeOf } from "./modes.ts";
import type { ShortcutId } from "./shortcuts.ts";
import { listenForSwipes } from "./swipe.ts";

export interface Tab {
  /** Tells the tabs apart while the window is open; not kept. */
  id: number;
  history: History;
  /** When it was last the selected tab, to find the one a mode was left on; not kept. */
  seen: number;
}

/** The tabs, in order, and which is selected (-1: none yet). */
export interface Tabs {
  tabs: Tab[];
  at: number;
}

export const NO_TABS: Tabs = { tabs: [], at: -1 };

let lastId = 0;
let clock = 0;
const newTab = (history: History): Tab => ({ id: ++lastId, history, seen: ++clock });

/** What a tab shows. */
export const placeOf = (tab: Tab | undefined): Place | null => tab?.history.places[tab.history.at] ?? null;

/** What the selected tab shows. */
export const shownIn = (tabs: Tabs): Place | null => placeOf(tabs.tabs[tabs.at]);

function withTab(tabs: Tabs, at: number, change: Partial<Tab>): Tabs {
  return { ...tabs, tabs: tabs.tabs.map((t, i) => (i === at ? { ...t, ...change } : t)) };
}

/**
 * `place` shows: in the selected tab, or with `fresh` in a new tab after
 * it, which is selected. With no tabs yet it gets the first.
 */
export function showIn(tabs: Tabs, place: Place, fresh = false): Tabs {
  const tab = tabs.tabs[tabs.at];
  if (!tab || fresh) {
    const at = tabs.at + 1;
    return { tabs: [...tabs.tabs.slice(0, at), newTab(visit(NO_HISTORY, place)), ...tabs.tabs.slice(at)], at };
  }
  const history = visit(tab.history, place);
  return history === tab.history ? tabs : withTab(tabs, tabs.at, { history });
}

/** Tab `at` is selected. */
export function selectTab(tabs: Tabs, at: number): Tabs {
  return at === tabs.at || !tabs.tabs[at] ? tabs : { ...withTab(tabs, at, { seen: ++clock }), at };
}

/**
 * Tab `at` closes. When it was the selected one, the tab after it is
 * selected, or the one before when it was the last. With the last tab
 * closed there are none: the main pane is empty.
 */
export function closeTab(tabs: Tabs, at: number): Tabs {
  if (!tabs.tabs[at]) return tabs;
  const list = tabs.tabs.filter((_, i) => i !== at);
  const selected = at < tabs.at ? tabs.at - 1 : Math.min(tabs.at, list.length - 1);
  return { tabs: list, at: selected };
}

/**
 * The tabs without those that show a place that's `gone`. The selected
 * tab stays selected; if it's closed, the one that comes into its place
 * is, as with `closeTab`.
 */
export function closeTabsShowing(tabs: Tabs, gone: (place: Place) => boolean): Tabs {
  const kept = (tab: Tab) => {
    const place = placeOf(tab);
    return !place || !gone(place);
  };
  const list = tabs.tabs.filter(kept);
  if (list.length === tabs.tabs.length) return tabs;
  const before = tabs.tabs.slice(0, Math.max(tabs.at, 0)).filter(kept).length;
  return { tabs: list, at: Math.min(before, list.length - 1) };
}

/** The tab at `from` moves to `to`, the others making room; the selected tab stays selected. */
export function moveTab(tabs: Tabs, from: number, to: number): Tabs {
  if (from === to || !tabs.tabs[from] || !tabs.tabs[to]) return tabs;
  const list = tabs.tabs.filter((_, i) => i !== from);
  list.splice(to, 0, tabs.tabs[from]);
  return { tabs: list, at: list.indexOf(tabs.tabs[tabs.at]) };
}

/** The selected tab steps to place `at` of its history (back or forward). */
export function stepTo(tabs: Tabs, at: number): Tabs {
  const tab = tabs.tabs[tabs.at];
  return tab ? withTab(tabs, tabs.at, { history: { ...tab.history, at } }) : tabs;
}

/**
 * The tab a key goes to: the next or previous one, round the ends, or by
 * its number, counted from 1, with 9 the last as in a browser. -1: none.
 */
export function tabFor(tabs: Tabs, to: "next" | "previous" | number): number {
  const n = tabs.tabs.length;
  if (!n) return -1;
  if (to === "next") return (tabs.at + 1) % n;
  if (to === "previous") return (tabs.at - 1 + n) % n;
  return to === 9 ? n - 1 : to <= n ? to - 1 : -1;
}

/** The tab showing something of `mode` that was selected last, for the sidebar's switch; -1 when none does. */
export function lastTabIn(tabs: Tabs, mode: Mode, exists: (place: Place) => boolean): number {
  let found = -1;
  tabs.tabs.forEach((tab, i) => {
    const place = placeOf(tab);
    if (place && modeOf(place) === mode && exists(place) && (found < 0 || tab.seen > tabs.tabs[found].seen)) found = i;
  });
  return found;
}

/** What's in the window's workspace, for `placeExists`; undefined: not listed yet. `inbox`: every item of the Inbox. */
export interface Open {
  pages: PageSummary[] | undefined;
  projects: ProjectSummary[] | undefined;
  chats: ChatSummary[] | undefined;
  inbox: ItemRef[];
}

/**
 * Whether `place` is still there, to go back to or show in a tab. A chat
 * is, until the chats are listed without it; a new tab and the lists
 * always are.
 */
export function placeExists(place: Place, { pages, projects, chats, inbox }: Open): boolean {
  switch (place.kind) {
    case "chat":
      return !place.chat || !chats || chats.some((c) => c.id === place.chat);
    case "page":
      return !!pages?.some((p) => p.id === place.page);
    case "project":
      return !!projects?.some((p) => p.id === place.project);
    case "inbox":
      return !place.item || inbox.some((item) => sameItem(item, place.item!));
    default:
      return true;
  }
}

// ---- kept on this device ----------------------------------------------------

const KEY = (workspace: string) => `sawmill.tabs.${workspace}`;
/** Where the tabs of every workspace were kept, before each had its own. */
const SHARED_KEY = "sawmill.tabs";

const isString = (v: unknown): v is string => typeof v === "string";
const isOptional = (v: unknown) => v === undefined || isString(v);

/**
 * Whether something read back is a place, as this version knows them, or
 * as one before did: `asPlace` makes it this version's. One kept before
 * places left out their workspace still says it (`space`), and one kept
 * before a project was called one says `agent` for it.
 */
export function isPlace(v: unknown): v is Place {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  switch (p.kind) {
    case "page":
      return isString(p.page) && isOptional(p.project) && isOptional(p.agent) && (p.task === undefined || p.task === true) && (p.notes === undefined || p.notes === true);
    case "project":
      return isString(p.project);
    case "agent": // A project's page, from before it was called one (`asPlace`)
      return isString(p.agent);
    case "inbox": {
      const item = p.item as Record<string, unknown> | null;
      return item === null || (!!item && isString(item.agent) && isString(item.id));
    }
    case "activity": // What was in the sidebar's Activity, and
    case "all": // in "All work", is under its agent now, or in "Done" (`asPlace`)
    case "done":
    case "schedules": // "Scheduled" is gone: the Inbox, which says what starts next (`asPlace`)
      return true;
    case "new":
      return p.mode === "work" || p.mode === "library";
    case "chat":
      return isOptional(p.chat) && (p.agent === null || isOptional(p.agent));
    default:
      return false;
  }
}

/**
 * A place read back, as this version writes it, since places compare as
 * they're written: without the workspace one kept before said it was in,
 * and with `project` where one kept before said `agent` for a project.
 */
function asPlace(place: Place): Place {
  const old = place as { kind: string; agent?: string };
  if (old.kind === "agent") return { kind: "project", project: old.agent! };
  if (place.kind === "inbox") return { kind: "inbox", item: place.item && { agent: place.item.agent, id: place.item.id } };
  if (["activity", "all"].includes(place.kind)) return { kind: "done" };
  if ((place.kind as string) === "schedules") return { kind: "inbox", item: null };
  // A task's step, from when it had those: the task itself, which opens where it is now.
  const { space: _, step: __, ...rest } = place as Place & { space?: unknown; step?: unknown };
  if (rest.kind !== "page" || old.agent === undefined) return rest as Place;
  const { agent: project, ...page } = rest as typeof rest & { agent?: string };
  return { ...page, project };
}

/**
 * Whether a place kept when every workspace shared the tabs is in
 * `workspace`: then it said which (`space`). One of no workspace in
 * particular (what's done, a new tab) is in every one.
 */
function placeIn(place: Place, workspace: string): boolean {
  const kept = place as Place & { space?: unknown; item?: { space?: unknown } | null };
  const said = place.kind === "inbox" ? kept.item?.space : kept.space;
  return said === undefined || said === workspace;
}

/**
 * The tabs kept last time, from what `savedTabs` wrote; none when there's
 * nothing (or nothing sound). With `workspace`, only its places, from
 * when every workspace shared the tabs.
 */
export function readTabs(saved: string | null, workspace?: string): Tabs {
  try {
    const v = JSON.parse(saved ?? "null") as { tabs?: unknown; at?: unknown } | null;
    if (!v || !Array.isArray(v.tabs)) return NO_TABS;
    const tabs = v.tabs.flatMap((t: { places?: unknown; at?: unknown } | null): Tab[] => {
      const places = Array.isArray(t?.places)
        ? t.places.filter((p: unknown) => isPlace(p) && (workspace === undefined || placeIn(p, workspace))).map(asPlace)
        : [];
      if (!places.length) return [];
      const at = typeof t?.at === "number" ? Math.max(0, Math.min(places.length - 1, t.at)) : places.length - 1;
      return [newTab({ places, at })];
    });
    const at = typeof v.at === "number" ? Math.max(0, Math.min(tabs.length - 1, v.at)) : 0;
    return tabs.length ? selectTab({ tabs, at: -1 }, at) : NO_TABS;
  } catch {
    return NO_TABS;
  }
}

/** What's kept of the tabs: their places, without the ids. */
export function savedTabs(tabs: Tabs): string {
  return JSON.stringify({ at: tabs.at, tabs: tabs.tabs.map((t) => t.history) });
}

/**
 * The tabs to open a workspace with in `mode` (the mode the window was in,
 * coming from another workspace): its tab of that mode selected last, or
 * without one, the Inbox in a new tab for Work, and no tab selected for
 * Library (its empty pane, or the page that was open last).
 */
export function inMode(tabs: Tabs, mode: Mode): Tabs {
  const at = lastTabIn(tabs, mode, () => true);
  if (at >= 0) return selectTab(tabs, at);
  return mode === "work" ? showIn({ ...tabs, at: tabs.tabs.length - 1 }, { kind: "inbox", item: null }, true) : { ...tabs, at: -1 };
}

/**
 * `workspace`'s tabs, in `mode` when it's given (`inMode`); the first
 * time, its places among the tabs every workspace shared before.
 */
function loadTabs(workspace: string, mode: Mode | null): Tabs {
  try {
    const own = localStorage.getItem(KEY(workspace));
    const tabs = own === null ? readTabs(localStorage.getItem(SHARED_KEY), workspace) : readTabs(own);
    return mode ? inMode(tabs, mode) : tabs;
  } catch {
    return NO_TABS;
  }
}

/** What `workspace` opens on: its selected tab as it was left, or in `mode` (`inMode`). */
export function startPlace(workspace: string, mode: Mode | null = null): Place | null {
  return shownIn(loadTabs(workspace, mode));
}

// ---- in the window ------------------------------------------------------------

/**
 * The tabs of `workspace` in the window, whose main pane shows `shown`: each place shown
 * goes in the selected tab (`showIn`), or in a new one right after
 * `inNewTab`. `go` shows a place (null: nothing of `mode` is left to show,
 * or no tab is: Library's empty pane).
 * Back and forward step through the selected tab's history, also from the
 * mouse's back and forward buttons and a swipe with two fingers
 * (swipe.ts).
 */
export function useTabs(
  workspace: string,
  shown: Place | null,
  exists: (place: Place) => boolean,
  go: (place: Place | null, mode: Mode) => void,
  /** The mode it opens in (`inMode`); null: as it was left. */
  mode: Mode | null = null,
) {
  const [tabs, setTabs] = useState(() => loadTabs(workspace, mode));
  const history = tabs.tabs[tabs.at]?.history ?? NO_HISTORY;

  // Asked for by `inNewTab`: the next place shown opens a tab. `asked`
  // counts the times, so the same place shown again opens one too.
  const fresh = useRef(false);
  const [asked, setAsked] = useState(0);
  const shownKey = JSON.stringify(shown);
  useEffect(() => {
    const inNew = fresh.current;
    fresh.current = false;
    if (shown) setTabs((now) => showIn(now, shown, inNew));
  }, [shownKey, asked]);
  useEffect(() => {
    try {
      localStorage.setItem(KEY(workspace), savedTabs(tabs));
    } catch {
      // Not kept: the app starts with one tab next time, nothing worse.
    }
  }, [tabs]);

  const backTo = step(history, -1, shown, exists);
  const forwardTo = step(history, 1, shown, exists);
  const goTo = (at: number | null) => {
    if (at === null) return;
    setTabs((now) => stepTo(now, at));
    go(history.places[at], modeOf(history.places[at]));
  };
  /** Shows what tab `at` holds, or the last place before it in its history that's still there. */
  const showTab = (next: Tabs, at: number) => {
    const tab = next.tabs[at];
    if (!tab) return;
    let there: Place | null = null;
    for (let i = tab.history.at; i >= 0 && !there; i--) if (exists(tab.history.places[i])) there = tab.history.places[i];
    go(there, modeOf(there ?? placeOf(tab)));
  };
  const select = (at: number) => {
    if (at === tabs.at || !tabs.tabs[at]) return;
    const next = selectTab(tabs, at);
    setTabs(next);
    showTab(next, at);
  };
  const close = (at: number) => {
    const next = closeTab(tabs, at);
    if (next === tabs) return;
    setTabs(next);
    if (!next.tabs.length) go(null, "library");
    else if (at === tabs.at) showTab(next, next.at);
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

  return {
    /** The tabs, and which is selected. */
    strip: tabs,
    backTo,
    forwardTo,
    goTo,
    select,
    close,
    /** The keys for going from tab to tab (`tabFor`), for `useShortcuts`. */
    keys: {
      nextTab: () => select(tabFor(tabs, "next")),
      previousTab: () => select(tabFor(tabs, "previous")),
      ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`tab${n}`, () => select(tabFor(tabs, n))])),
    } as Partial<Record<ShortcutId, () => void>>,
    /** The tabs showing a place that's `gone` close, and the window shows what's selected then. */
    closeShowing: (gone: (place: Place) => boolean) => {
      const next = closeTabsShowing(tabs, gone);
      if (next === tabs) return;
      setTabs(next);
      if (!next.tabs.length) go(null, "library");
      else if (next.tabs[next.at] !== tabs.tabs[tabs.at]) showTab(next, next.at);
    },
    /** Tab `from` moves to `to` (dragged along the bar). */
    move: (from: number, to: number) => setTabs((now) => moveTab(now, from, to)),
    /** The tab showing something of `mode` that was selected last, or -1 (`lastTabIn`). */
    lastIn: (mode: Mode) => lastTabIn(tabs, mode, exists),
    /** What shows next opens in a new tab. Call it in the same step as what changes the main pane. */
    inNewTab: () => {
      fresh.current = true;
      setAsked((n) => n + 1);
    },
  };
}
