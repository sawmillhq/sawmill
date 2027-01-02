// Moving pages, kept apart from React so it can be tested: what a drop in
// Library's tree does to a page's parent and position, what a skill
// dragged on its project's page does to the order of its skills, and what
// the page menu's "Move to a project…", "Move to Library…" and "Move to
// folder…" do.
import type { ProjectSummary, FolderInfo, PageSummary } from "./api.ts";
import { childrenOf, pagesInside } from "./pageTree.ts";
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
 * What a drop changes: the page's parent, and positions by page id (null
 * removes one). With `project` it becomes that project's skill; with `library`
 * it leaves Work for Library's tree and is no skill any more. At Library's
 * top level, `folder` is the folder it goes in (without one, it stays in
 * its own).
 */
export interface PageMove {
  parent: string | null;
  positions: Record<string, number | null>;
  project?: string;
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
  const shown = pages.filter((p) => p.kind !== "row");
  const page = shown.find((p) => p.id === id);
  if (!page) return null;
  if ("inside" in drop) {
    if (drop.inside === page.parent || !canMoveInto(shown, id, drop.inside)) return null;
    return { parent: drop.inside, positions: { [id]: null } };
  }
  if (!("parent" in drop)) {
    if (page.parent === null && page.folder === drop.folder) return null;
    return { parent: null, folder: drop.folder, positions: { [id]: null } };
  }
  if (!canMoveInto(shown, id, drop.parent)) return null;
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

/** A project's skills, in their order. */
export function skillsOf(pages: PageSummary[], project: string): PageSummary[] {
  return pages.filter((p) => p.kind === "skill" && p.project === project);
}

/**
 * What putting skill `id` before the one at `index` of its project's other
 * skills changes, or null when that's where it is. `pages` are one
 * workspace's, in the order they're listed.
 */
export function planSkillOrder(pages: PageSummary[], id: string, index: number): PageMove | null {
  const page = pages.find((p) => p.id === id);
  if (page?.kind !== "skill" || !page.project) return null;
  const skills = skillsOf(pages, page.project);
  if (skills.findIndex((p) => p.id === id) === index) return null;
  const others = skills.filter((p) => p.id !== id);
  return { parent: null, project: page.project, positions: dropPositions(others, index, page, key) };
}

/**
 * A place the page menu's "Move to a project…", "Move to Library…" and
 * "Move to folder…" offer (PageMenu.tsx), with how deep it is in its tree:
 * Library's top level (before its folders are listed), a folder's top, a
 * project (the page becomes its skill), or a page to go under, Library's or
 * a project's.
 */
export type MovePlace =
  | { kind: "top"; depth: 0 }
  | { kind: "folder"; folder: FolderInfo; depth: 0 }
  | { kind: "project"; project: ProjectSummary; depth: 0 }
  | { kind: "page"; page: PageSummary; depth: number };

/** A place's name, as listed and searched. */
export function placeTitle(place: MovePlace, workspace: string): string {
  if (place.kind === "top") return workspace;
  if (place.kind === "folder") return place.folder.name || "Untitled";
  return place.kind === "project" ? place.project.name : place.page.title || "Untitled";
}

/** Pages (no rows) top to bottom as in their tree with everything open, from those under `parent`, at `depth`. */
function treePlaces(pages: PageSummary[], parent: string | null, depth: number): MovePlace[] {
  const children = childrenOf(pages.filter((p) => p.kind !== "row"));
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
 * Where a page of a project's can go in Library: its top level, then its
 * pages; with folders, each folder, then the pages in it.
 */
export function libraryPlaces(pages: PageSummary[], folders: FolderInfo[] = []): MovePlace[] {
  const library = pages.filter((p) => !p.project);
  if (!folders.length) return [{ kind: "top", depth: 0 }, ...treePlaces(library, null, 1)];
  return folders.flatMap((folder): MovePlace[] => [
    { kind: "folder", folder, depth: 0 },
    ...treePlaces(
      library.filter((p) => p.folder === folder.id),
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

/**
 * Where a page can go in Work: each project (`projects` in the sidebar's
 * order), then its skills and the pages under them. For a page that is a
 * project's already (`moving`): without where it is, itself and what's
 * inside it.
 */
export function projectPlaces(pages: PageSummary[], projects: ProjectSummary[], moving?: PageSummary): MovePlace[] {
  const places = projects.flatMap((project): MovePlace[] => {
    const own = pages.filter((p) => p.project === project.id);
    return [
      { kind: "project", project, depth: 0 },
      ...skillsOf(own, project.id).flatMap((skill): MovePlace[] => [
        { kind: "page", page: skill, depth: 1 },
        ...treePlaces(own, skill.id, 2),
      ]),
    ];
  });
  if (!moving) return places;
  return places.filter((place) =>
    place.kind === "project"
      ? !(moving.kind === "skill" && moving.project === place.project.id)
      : place.kind === "page" && place.page.id !== moving.parent && canMoveInto(pages, moving.id, place.page.id),
  );
}

/**
 * What moving page `id` to `place` changes, the pages under it going
 * along: last among the pages nobody arranged there. Onto a project it
 * becomes its skill; under a page of a project's, a page of that project's;
 * into Library, a page of Library's, no longer a skill.
 */
export function moveTo(id: string, place: MovePlace): PageMove {
  const positions = { [id]: null };
  if (place.kind === "project") return { parent: null, project: place.project.id, positions };
  if (place.kind === "top") return { parent: null, library: true, positions };
  if (place.kind === "folder") return { parent: null, library: true, folder: place.folder.id, positions };
  return place.page.project ? { parent: place.page.id, positions } : { parent: place.page.id, library: true, positions };
}
