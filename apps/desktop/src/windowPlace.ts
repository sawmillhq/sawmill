// Where this person left the window, kept on this device in the window's
// local storage: the page (or agent's page) that was open last in each workspace, which
// workspace that was in, and which folders' pages were hidden. Not part of any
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

// Named from when a workspace was called a space: the name stays, so what was kept still is.
const WORKSPACE_KEY = "sawmill.lastSpace";

/** The workspace whose page was open last, to start in. */
export function readLastWorkspace(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_KEY);
  } catch {
    return null;
  }
}

function keepLastWorkspace(workspace: string) {
  try {
    localStorage.setItem(WORKSPACE_KEY, workspace);
  } catch {
    // Not kept: the app starts in the first workspace next time.
  }
}

// Named from when it held whole spaces (as workspaces were called), each one below the other in the sidebar.
const COLLAPSED_KEY = "sawmill.collapsedSpaces";

/** Where it's kept whose work is folded away in Work's sidebar: agents by id, Sawyer as "". */
const FOLDED_AGENTS_KEY = "sawmill.foldedAgents";

/** What's folded away in the sidebar, by id, as kept under `key`. */
function readCollapsed(key: string): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((s) => typeof s === "string") : []);
  } catch {
    return new Set();
  }
}

function keepCollapsed(key: string, ids: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Not kept: everything shows next time.
  }
}

/** What's folded away, kept under `key`: `toggle` hides or shows one's and keeps that. */
function useCollapsed(key: string) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed(key));
  const toggle = (id: string) =>
    setCollapsed((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      keepCollapsed(key, next);
      return next;
    });
  return { collapsed, toggle };
}

/** The folders whose pages are hidden, by id. */
export const useCollapsedFolders = () => useCollapsed(COLLAPSED_KEY);

/** Whose work is folded away in Work's sidebar: agents by id, Sawyer as "". */
export const useFoldedAgents = () => useCollapsed(FOLDED_AGENTS_KEY);

/**
 * Start where the app was left (`start`: what its selected tab showed,
 * tabs.ts), once `workspace`'s pages and agents are listed, if it's still
 * there. Without one (from before there were tabs), on the page that was
 * open last in `workspace`, if it's still there, or the agent's page, once the
 * agents are listed; neither when the conversation filled the window: it
 * starts there then, nor when something was opened meanwhile. True once
 * the workspace's page list has arrived, and with it the page that was open
 * last.
 */
export function useStartPlace(
  workspace: string,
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
      lastAgent.current = readLastAgent(workspace);
      const last = readLastPage(workspace);
      if (!lastAgent.current && last && pages.some((p) => p.id === last)) showLast({ kind: "page", page: last });
    }
    setListed(true);
  }, [listed, pages, agents, workspace]);
  useEffect(() => {
    const last = lastAgent.current;
    if (!last || !agents) return;
    lastAgent.current = null;
    if (agents.some((a) => a.id === last)) showLast({ kind: "agent", agent: last });
    else {
      // It's gone: the last page, then.
      keepLastAgent(workspace, null);
      const page = readLastPage(workspace);
      if (page && pages?.some((p) => p.id === page)) showLast({ kind: "page", page });
    }
  }, [listed, agents]);
  return listed;
}

/**
 * Notes where the window is in `workspace` as it changes: the page
 * open (`selected`) and the agent's page open (`agent`).
 */
export function useKeepPlace(selected: string | null, agent: string | null, workspace: string) {
  useEffect(() => {
    if (!selected) return;
    keepLastPage(workspace, selected);
    keepLastAgent(workspace, null);
  }, [selected]);
  useEffect(() => {
    if (agent) keepLastAgent(workspace, agent);
  }, [agent]);
  useEffect(() => keepLastWorkspace(workspace), [workspace]);
}

/**
 * Closes the open page (`selected`) or agent's page (`agent`) once it's
 * gone from the workspace's lists: deleted here or by a sync.
 */
export function useCloseGone(
  selected: string | null,
  agent: string | null,
  lists: { pages: PageSummary[] | undefined; agents: AgentSummary[] | undefined },
  close: () => void,
) {
  const { pages, agents } = lists;
  useEffect(() => {
    if (selected && pages?.length && !pages.some((p) => p.id === selected)) close();
  }, [pages, selected]);
  useEffect(() => {
    if (agent && agents && !agents.some((a) => a.id === agent)) close();
  }, [agents, agent]);
}
