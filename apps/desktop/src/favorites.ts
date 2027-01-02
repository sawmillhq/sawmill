// A person's favorite pages. They're theirs alone, yet kept in each
// workspace (a file per person, `docsync::Workspace::favorites`), so their
// other devices show the same ones. The workspace's info lists them.
// A project's skills, and the pages under them, are Work's: they show there,
// the rest in Library.
import type { ProjectSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import type { Mode } from "./modes.ts";

export interface Favorite {
  page: PageSummary;
  /** It has pages inside it: the sidebar's icon for a page without one of its own says so. */
  hasPages: boolean;
  /** A project's skill, or a page under one: that project's name, shown beside it. */
  project?: string;
}

/**
 * The favorites to show: those of `workspace` whose page is there, in the
 * order they were added. One whose page is gone stays kept, in case the
 * page comes back.
 */
export function favoritePages(workspace: WorkspaceInfo, pages: PageSummary[], projects: ProjectSummary[] = []): Favorite[] {
  return workspace.favorites.flatMap((id) => {
    const page = pages.find((p) => p.id === id);
    // A task is Work's, under its project: not one of Library's favorites, even one made so before.
    if (!page || page.kind === "task") return [];
    const hasPages = pages.some((p) => p.parent === id && p.kind !== "row");
    const project = page.project ? projects.find((a) => a.id === page.project)?.name : undefined;
    return [{ page, hasPages, project }];
  });
}

/** The favorites `mode` lists: a project's skills and the pages under them in Work, every other page in Library. */
export function favoritesOf(favorites: Favorite[], mode: Mode): Favorite[] {
  return favorites.filter((f) => (mode === "work") === Boolean(f.page.project));
}
