// Moving pages, kept apart from React so it can be tested: what a drop in
// the sidebar does to a page's parent and position, in Library's tree and
// among the agents' skills in Work, and what the page menu's "Move to an
// agent…", "Move to Library…" and "Move to folder…" do.
import type { AgentSummary, FolderInfo, PageSummary } from "./api.ts";
import { childrenOf, pagesInside, treePages } from "./pageTree.ts";
import { dropPositions } from "./positions.ts";

/**
 * Where a dragged page would land: inside another page (last, among the
 * pages nobody arranged), or in a level (under `parent`, null for the top
 * of `folder`'s tree) before the page at `index` of the pages there other
 * than itself, or onto a folder, last at its top among the pages nobody
 * arranged.
 */
export type PageDrop = { inside: string } | { parent: string | null; index: number; folder?: string } | { folder: string };

/**
 * Where a page dragged among the agents' skills would land: inside a skill
 * or a page under one (last, among the pages nobody arranged); onto an
 * agent, as one of its skills nobody arranged; among an agent's skills,
 * before the one at `index` of those other than itself; or among the
 * pages under `parent`, likewise.
 */
export type SkillDrop =
  | { inside: string }
  | { agent: string }
  | { agent: string; index: number }
  | { parent: string; index: number };

/**
 * What a drop changes: the page's parent, and positions by page id (null
 * removes one). With `agent` it becomes that agent's skill; with `library`
 * it leaves Work for Library's tree and is no skill any more. At Library's
 * top level, `folder` is the folder it goes in (without one, it stays in
 * its own).
 */
export interface PageMove {
  parent: string | null;
  positions: Record<string, number | null>;
  agent?: string;
  library?: true;
  folder?: string;
}

const key = (p: PageSummary) => p.position ?? Infinity;

/** Whether `id` may go under `parent`: not into itself or a page inside it. */
export function canMoveInto(pages: PageSummary[], id: string, parent: string | null): boolean {
  return parent === null || (parent !== id && !pagesInside(pages, id).includes(parent));
}

/** What dropping page `id` at `drop` changes, or null when it changes nothing or isn't allowed. `pages` are in sidebar order. */
export function planMove(pages: PageSummary[], id: string, drop: PageDrop): PageMove | null {
  const shown = treePages(pages);
  // A row stays in its database; pages can go under one.
  const page = shown.find((p) => p.id === id && p.kind !== "row");
  if (!page) return null;
  if ("inside" in drop) {
    if (drop.inside === page.parent || !canMoveInto(pages, id, drop.inside)) return null;
    return { parent: drop.inside, positions: { [id]: null } };
  }
  if (!("parent" in drop)) {
    if (page.parent === null && page.folder === drop.folder) return null;
    return { parent: null, folder: drop.folder, positions: { [id]: null } };
  }
  if (!canMoveInto(pages, id, drop.parent)) return null;
  // At the top, the level is the folder's.
  const folder = drop.parent === null ? drop.folder : undefined;
  const level = (childrenOf(shown).get(drop.parent) ?? []).filter((p) => folder === undefined || p.folder === folder);
  const others = level.filter((p) => p.id !== id);
  if (page.parent === drop.parent && (folder === undefined || page.folder === folder)) {
    if (level.findIndex((p) => p.id === id) === drop.index) return null;
  }
  const positions = dropPositions(others, drop.index, page, key);
  return folder === undefined ? { parent: drop.parent, positions } : { parent: null, folder, positions };
}

/** An agent's skills, in sidebar order. */
export function skillsOf(pages: PageSummary[], agent: string): PageSummary[] {
  return pages.filter((p) => p.kind === "skill" && p.agent === agent);
}

/**
 * What dropping page `id` (a skill, or a page under one) at `drop` changes,
 * or null when it changes nothing or isn't allowed. `pages` are one space's,
 * in sidebar order.
 */
export function planSkillMove(pages: PageSummary[], id: string, drop: SkillDrop): PageMove | null {
  const shown = pages.filter((p) => p.kind !== "row");
  const page = shown.find((p) => p.id === id);
  if (!page?.agent) return null;
  // Inside a page or among the pages under one, as in Library's tree.
  if (!("agent" in drop)) return planMove(shown, id, drop);
  const already = page.kind === "skill" && page.agent === drop.agent;
  if (!("index" in drop)) return already ? null : { parent: null, agent: drop.agent, positions: { [id]: null } };
  const skills = skillsOf(shown, drop.agent);
  if (already && skills.findIndex((p) => p.id === id) === drop.index) return null;
  const others = skills.filter((p) => p.id !== id);
  return { parent: null, agent: drop.agent, positions: dropPositions(others, drop.index, page, key) };
}

/**
 * A place the page menu's "Move to an agent…", "Move to Library…" and
 * "Move to folder…" offer (PageMenu.tsx), with how deep it is in its tree:
 * Library's top level (before its folders are listed), a folder's top, an
 * agent (the page becomes its skill), or a page to go under, Library's or
 * an agent's.
 */
export type MovePlace =
  | { kind: "top"; depth: 0 }
  | { kind: "folder"; folder: FolderInfo; depth: 0 }
  | { kind: "agent"; agent: AgentSummary; depth: 0 }
  | { kind: "page"; page: PageSummary; depth: number };

/** A place's name, as listed and searched. */
export function placeTitle(place: MovePlace, space: string): string {
  if (place.kind === "top") return space;
  if (place.kind === "folder") return place.folder.name || "Untitled";
  return place.kind === "agent" ? place.agent.name : place.page.title || "Untitled";
}

/** Pages (rows only when they hold pages) top to bottom as in their tree with everything open, from those under `parent`, at `depth`. */
function treePlaces(pages: PageSummary[], parent: string | null, depth: number): MovePlace[] {
  const children = childrenOf(treePages(pages));
  const out: MovePlace[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const page of children.get(parent) ?? []) {
      out.push({ kind: "page", page, depth });
      visit(page.id, depth + 1);
    }
  };
  visit(parent, depth);
  return out;
}

/**
 * Where a page of an agent's can go in Library: its top level, then its
 * pages; with folders, each folder, then the pages in it.
 */
export function libraryPlaces(pages: PageSummary[], folders: FolderInfo[] = []): MovePlace[] {
  const library = pages.filter((p) => !p.agent);
  if (!folders.length) return [{ kind: "top", depth: 0 }, ...treePlaces(library, null, 1)];
  return folders.flatMap((folder): MovePlace[] => [
    { kind: "folder", folder, depth: 0 },
    ...treePlaces(
      // A row is in no folder, but a row under a page of this one is in its tree.
      library.filter((p) => p.folder === folder.id || (p.kind === "row" && p.parent !== null)),
      null,
      1,
    ),
  ]);
}

/** The folders a page of Library's can go to the top of: all but the one whose top it's at. */
export function folderPlaces(page: PageSummary, folders: FolderInfo[]): MovePlace[] {
  return folders
    .filter((folder) => page.parent !== null || page.folder !== folder.id)
    .map((folder): MovePlace => ({ kind: "folder", folder, depth: 0 }));
}

/** Where a page of Library's can go in Work: each agent (`agents` in the sidebar's order), then its skills and the pages under them. */
export function agentPlaces(pages: PageSummary[], agents: AgentSummary[]): MovePlace[] {
  return agents.flatMap((agent): MovePlace[] => {
    const own = pages.filter((p) => p.agent === agent.id);
    return [
      { kind: "agent", agent, depth: 0 },
      ...skillsOf(own, agent.id).flatMap((skill): MovePlace[] => [
        { kind: "page", page: skill, depth: 1 },
        ...treePlaces(own, skill.id, 2),
      ]),
    ];
  });
}

/**
 * What moving page `id` to `place` changes, the pages under it going
 * along: last among the pages nobody arranged there. Onto an agent it
 * becomes its skill; under a page of an agent's, a page of that agent's;
 * into Library, a page of Library's, no longer a skill.
 */
export function moveTo(id: string, place: MovePlace): PageMove {
  const positions = { [id]: null };
  if (place.kind === "agent") return { parent: null, agent: place.agent.id, positions };
  if (place.kind === "top") return { parent: null, library: true, positions };
  if (place.kind === "folder") return { parent: null, library: true, folder: place.folder.id, positions };
  return place.page.agent ? { parent: place.page.id, positions } : { parent: place.page.id, library: true, positions };
}
