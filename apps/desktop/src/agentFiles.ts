// The side pane of an agent's files, in developer mode (FilesPane.tsx):
// which agent's files show, and what the tree shows of them. The folder
// comes from the backend in order, each folder before what's in it
// (src-tauri/src/agents/files.rs).
import { useRef, useState } from "react";
import type { AgentFileEntry } from "./agentApi.ts";
import { developerMode } from "./preferences.ts";
import { useSlide } from "./slide.ts";

/** An agent, by its space and id. */
export interface AgentRef {
  space: string;
  agent: string;
}

const same = (a: AgentRef | null, b: AgentRef | null) => !!a && !!b && a.space === b.space && a.agent === b.agent;

/**
 * The files pane beside an agent's page (`agent`: the one the main pane
 * shows, if any). It shows only beside the agent it was opened for, in
 * developer mode, and not while a page lies in the side pane (`covered`).
 */
export function useFilesPane(agent: AgentRef | null, covered: boolean) {
  const developer = developerMode.use() === "on";
  const [opened, setOpened] = useState<AgentRef | null>(null);
  const shown = developer && !covered && same(opened, agent) ? opened : null;
  const slide = useSlide<HTMLElement>(!!shown);
  const last = useRef(shown);
  if (shown) last.current = shown;
  return {
    shown,
    /** The one in the pane: that one too while it slides out. */
    agent: shown ?? (slide.closing ? last.current : null),
    slide,
    /** Open it for the agent the main pane shows, or put it away if it's open. */
    toggle: () => setOpened(shown ? null : agent),
    close: () => setOpened(null),
  };
}

/** The last part of a path: a file's or folder's name. */
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The folders a path is in, outermost first. */
export function foldersOf(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

/**
 * The rows of the tree: what's in the open folders (`open`), or with a
 * search (`query`), every entry whose name has it, in the folders it's in.
 */
export function visibleEntries(entries: AgentFileEntry[], open: Set<string>, query: string): AgentFileEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries.filter((entry) => foldersOf(entry.path).every((folder) => open.has(folder)));
  const keep = new Set<string>();
  for (const entry of entries) {
    if (!nameOf(entry.path).toLowerCase().includes(q)) continue;
    keep.add(entry.path);
    for (const folder of foldersOf(entry.path)) keep.add(folder);
  }
  return entries.filter((entry) => keep.has(entry.path));
}

/** The folders "Expand all" opens: every one but the runtime folders, which aren't looked in. */
export const openableFolders = (entries: AgentFileEntry[]) => entries.filter((e) => e.folder && !e.runtime).map((e) => e.path);

/** A size in bytes, for people. */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
