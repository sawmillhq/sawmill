// Moving pages in the sidebar by dragging, kept apart from React so it can
// be tested: what a drop does to a page's parent and position, in Library's
// tree and among the agents' skills in Work.
import type { PageSummary } from "./api.ts";
import { childrenOf, pagesInside } from "./pageTree.ts";
import { dropPositions } from "./positions.ts";

/**
 * Where a dragged page would land: inside another page (last, among the
 * pages nobody arranged), or in a level (under `parent`, null for the top)
 * before the page at `index` of the pages there other than itself.
 */
export type PageDrop = { inside: string } | { parent: string | null; index: number };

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
 * removes one). With `agent` it becomes that agent's skill.
 */
export interface PageMove {
  parent: string | null;
  positions: Record<string, number | null>;
  agent?: string;
}

const key = (p: PageSummary) => p.position ?? Infinity;

/** Whether `id` may go under `parent`: not into itself or a page inside it. */
export function canMoveInto(pages: PageSummary[], id: string, parent: string | null): boolean {
  return parent === null || (parent !== id && !pagesInside(pages, id).includes(parent));
}

/** What dropping page `id` at `drop` changes, or null when it changes nothing or isn't allowed. `pages` are in sidebar order. */
export function planMove(pages: PageSummary[], id: string, drop: PageDrop): PageMove | null {
  const shown = pages.filter((p) => p.kind !== "row");
  const page = shown.find((p) => p.id === id);
  if (!page) return null;
  if ("inside" in drop) {
    if (drop.inside === page.parent || !canMoveInto(shown, id, drop.inside)) return null;
    return { parent: drop.inside, positions: { [id]: null } };
  }
  if (!canMoveInto(shown, id, drop.parent)) return null;
  const others = (childrenOf(shown).get(drop.parent) ?? []).filter((p) => p.id !== id);
  if (page.parent === drop.parent) {
    const at = (childrenOf(shown).get(drop.parent) ?? []).findIndex((p) => p.id === id);
    if (at === drop.index) return null;
  }
  return { parent: drop.parent, positions: dropPositions(others, drop.index, page, key) };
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
