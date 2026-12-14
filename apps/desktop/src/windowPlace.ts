// Where this person left the window, kept on this device in the window's
// local storage: the page (or agent's page) that was open last in each workspace, which
// workspace that was in, and which page trees were hidden. Not part of any
// workspace: it never syncs.

import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import type { AgentSummary, PageSummary } from "./api.ts";
import type { MainPlace, Place } from "./history.ts";
import { chatPlace } from "./preferences.ts";

const KEY = (workspace: string) => `sawmill.lastPage.${workspace}`;

/** The page to open in the workspace at this path, if one was open before. */
export function readLastPage(workspace: string): string | null {
  try {
    return localStorage.getItem(KEY(workspace));
  } catch {
    return null;
  }
}

export function keepLastPage(workspace: string, page: string) {
  try {
    localStorage.setItem(KEY(workspace), page);
  } catch {
    // Not kept: the app starts without a page next time, nothing worse.
  }
}

const AGENT_KEY = (workspace: string) => `sawmill.lastAgent.${workspace}`;

/** The agent whose page was open last in the workspace at this path, in place of a page. */
export function readLastAgent(workspace: string): string | null {
  try {
    return localStorage.getItem(AGENT_KEY(workspace));
  } catch {
    return null;
  }
}

/** null: a page was open last, not an agent's. */
export function keepLastAgent(workspace: string, agent: string | null) {
  try {
    if (agent) localStorage.setItem(AGENT_KEY(workspace), agent);
    else localStorage.removeItem(AGENT_KEY(workspace));
  } catch {
    // Not kept: the app starts on the last page next time.
  }
}

const SPACE_KEY = "sawmill.lastSpace";

/** The workspace whose page was open last, to start in. */
export function readLastSpace(): string | null {
  try {
    return localStorage.getItem(SPACE_KEY);
  } catch {
    return null;
  }
}

export function keepLastSpace(workspace: string) {
  try {
    localStorage.setItem(SPACE_KEY, workspace);
  } catch {
    // Not kept: the app starts in the first workspace next time.
  }
}

const COLLAPSED_KEY = "sawmill.collapsedSpaces";

/** The workspaces whose page tree is hidden in the sidebar. */
export function readCollapsed(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((s) => typeof s === "string") : []);
  } catch {
    return new Set();
  }
}

export function keepCollapsed(spaces: Set<string>) {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...spaces]));
  } catch {
    // Not kept: every tree shows next time.
  }
}

/**
 * The workspaces whose page tree is hidden: `toggle` hides or shows one's
 * and keeps that; `expand` shows one's for now (it's being worked in).
 */
export function useCollapsedSpaces() {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = (space: string) =>
    setCollapsed((now) => {
      const next = new Set(now);
      if (!next.delete(space)) next.add(space);
      keepCollapsed(next);
      return next;
    });
  const expand = (space: string) =>
    setCollapsed((now) => (now.has(space) ? new Set([...now].filter((s) => s !== space)) : now));
  return { collapsed, toggle, expand };
}

/**
 * Start where the app was left (`start`: what its selected tab showed,
 * tabs.ts), once `space`'s pages and agents are listed, if it's still
 * there. Without one (from before there were tabs), on the page that was
 * open last in `space`, if it's still there, or the agent's page, once the
 * agents are listed; neither when the conversation filled the window: it
 * starts there then, nor when something was opened meanwhile. True once
 * the space's page list has arrived, and with it the page that was open
 * last.
 */
export function useStartPlace(
  space: string,
  pages: PageSummary[] | undefined,
  agents: AgentSummary[] | undefined,
  setMain: Dispatch<SetStateAction<MainPlace | null>>,
  start: { place: Place | null; exists: (place: Place) => boolean; show: (place: Place) => void },
): boolean {
  const [listed, setListed] = useState(false);
  const lastAgent = useRef<string | null>(null);
  const showLast = (place: MainPlace) => setMain((now) => now ?? place);
  useEffect(() => {
    if (listed || !pages || (start.place && !agents)) return;
    if (start.place && start.exists(start.place)) {
      start.show(start.place);
      setListed(true);
      return;
    }
    if (chatPlace.get() !== "main") {
      lastAgent.current = readLastAgent(space);
      const last = readLastPage(space);
      if (!lastAgent.current && last && pages.some((p) => p.id === last)) showLast({ kind: "page", space, page: last });
    }
    setListed(true);
  }, [listed, pages, agents, space]);
  useEffect(() => {
    const last = lastAgent.current;
    if (!last || !agents) return;
    lastAgent.current = null;
    if (agents.some((a) => a.id === last)) showLast({ kind: "agent", space, agent: last });
    else {
      // It's gone: the last page, then.
      keepLastAgent(space, null);
      const page = readLastPage(space);
      if (page && pages?.some((p) => p.id === page)) showLast({ kind: "page", space, page });
    }
  }, [listed, agents]);
  return listed;
}

/**
 * Notes where the window is as it changes: the page open (`selected`), the
 * agent's page open (`agent`), and the workspace (`space`).
 */
export function useKeepPlace(
  selected: { space: string; page: string } | null,
  agent: { space: string; agent: string } | null,
  space: string,
) {
  useEffect(() => {
    if (!selected) return;
    keepLastPage(selected.space, selected.page);
    keepLastAgent(selected.space, null);
  }, [selected]);
  useEffect(() => {
    if (agent) keepLastAgent(agent.space, agent.agent);
  }, [agent]);
  useEffect(() => keepLastSpace(space), [space]);
}

/**
 * Closes the open page (`selected`) or agent's page (`agent`) once it's
 * gone: deleted here or by a sync, or its space closed (`open`, the open
 * spaces' folders).
 */
export function useCloseGone(
  selected: { space: string; page: string } | null,
  agent: { space: string; agent: string } | null,
  lists: { pages: Record<string, PageSummary[]>; agents: Record<string, AgentSummary[]>; open: string[] },
  close: () => void,
) {
  const { pages, agents, open } = lists;
  const openKey = open.join("\n");
  useEffect(() => {
    if (!selected) return;
    const list = pages[selected.space];
    if (!open.includes(selected.space) || (list?.length && !list.some((p) => p.id === selected.page))) close();
  }, [pages, selected, openKey]);
  useEffect(() => {
    if (!agent) return;
    const list = agents[agent.space];
    if (!open.includes(agent.space) || (list && !list.some((a) => a.id === agent.agent))) close();
  }, [agents, agent, openKey]);
}
