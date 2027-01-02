// "[[" in the editor: what to link to in the workspace (its pages, its projects'
// skills and the pages under them among them, and its projects), and a new
// page with the typed title. Pages and a project's notes link this way.
import type { PageChoice, PageLinks } from "@sawmill/editor/react";
import { useMemo } from "react";
import { type ProjectSummary, type PageSummary, failed } from "./api.ts";
import { ProjectIcon } from "./IconPicker.tsx";
import { PageSummaryIcon } from "./PageTree.tsx";
import { type LinkedText, hrefTo } from "./links.ts";
import { search as searchTitles, titleRank } from "./pageTree.ts";
import { useWorkspace } from "./workspace.ts";

/** What "[[" can link to in a workspace. */
export interface Linkable {
  pages: PageSummary[];
  projects: ProjectSummary[];
  /** A page was made from "[[": reread the page list. */
  onPageCreated: () => void;
}

/** How many choices "[[" offers at most. */
const MAX_CHOICES = 20;

/**
 * "[[" in the text of `from`: the workspace's other pages (a skill, or a page
 * under one, with its project's name) and its projects, best match first; and
 * a new page with the typed title (in a page: a subpage of it, so under a
 * skill in a skill; elsewhere, at the top).
 */
export function usePageLinks(from: LinkedText, linkable: Linkable, onError: (message: string) => void): PageLinks {
  const api = useWorkspace();
  const key = JSON.stringify(from);
  return useMemo(() => {
    const self = (text: LinkedText) => JSON.stringify(text) === key;
    const page = (p: PageSummary): PageChoice => ({
      title: p.title,
      href: hrefTo({ page: p.id }, from),
      icon: <PageSummaryIcon page={p} size={15} />,
      detail: linkable.projects.find((a) => a.id === p.project)?.name,
    });
    const projectChoices = (query: string) =>
      linkable.projects
        .filter((project) => !self({ project: project.id }) && (!query || titleRank(project.name, query) >= 0))
        .map(
          (project): PageChoice => ({
            title: project.name,
            href: hrefTo({ project: project.id }, from),
            detail: "Project",
            icon: <ProjectIcon icon={project.icon} project={project.id} workspace={api.workspace} size={14} />,
          }),
        );
    return {
      find: (typed) => {
        const query = typed.trim();
        const choices = [...searchTitles(linkable.pages, query).filter((p) => !self({ page: p.id })).map(page), ...projectChoices(query)];
        // Best match first; on a tie, pages before projects.
        if (query) choices.sort((a, b) => titleRank(a.title, query) - titleRank(b.title, query));
        return choices.slice(0, MAX_CHOICES);
      },
      create: async (title) => {
        try {
          const made = await api.createPage(title, "page" in from ? from.page : null);
          linkable.onPageCreated();
          return hrefTo({ page: made }, from);
        } catch (e) {
          onError(failed("make the page", e));
          return null;
        }
      },
    };
  }, [api, key, linkable, onError]);
}
