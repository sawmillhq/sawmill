// Links between the texts of a workspace (pages, its projects' skills among
// them, and a project's notes), and what clicking a link in one does: open
// a page or a project here, or the address in the browser (or mail app).
import type { ProjectSummary, PageSummary } from "./api.ts";

/**
 * A text of the workspace that links and is linked to: a page (a project's
 * skill, and a page under one, are pages too), or a project's notes.
 */
export type LinkedText = { page: string } | { project: string };

/**
 * The address that the text of `from` links to `to` by: the way from its
 * file to the other's, so the link also works on GitHub, in other editors
 * and for projects. From a page to a page, `../<id>/page.md`; otherwise up to
 * the workspace's top and down, so the address always names the project.
 */
export function hrefTo(to: LinkedText, from: LinkedText): string {
  if ("page" in to && "page" in from) return `../${to.page}/page.md`;
  const folder = "page" in from ? ["pages", from.page] : ["projects", from.project];
  const file = "page" in to ? ["pages", to.page, "page.md"] : ["projects", to.project, "notes.md"];
  return "../".repeat(folder.length) + file.join("/");
}

type LinkTarget =
  | { kind: "page"; id: string }
  | { kind: "project"; project: string }
  | { kind: "external"; url: string }
  | { kind: "none" };

/**
 * Where a link goes. A link to another page is a relative path containing
 * its id (as `../<id>/page.md` from page.md, which is what other Markdown
 * tools and AI agents write), a project's skill too; one to a project
 * goes through `projects/<id>`, or `agents/<id>` as a chat from before
 * they were projects wrote it. An address without a scheme, such as
 * "example.com", gets https://.
 */
export function linkTarget(href: string, pages: PageSummary[], projects: ProjectSummary[] = []): LinkTarget {
  const link = href.trim();
  if (!link || link.startsWith("#")) return { kind: "none" };
  if (/^(https?|mailto):/i.test(link)) return { kind: "external", url: link };
  if (/^[a-z][a-z\d+.-]*:/i.test(link)) return { kind: "none" }; // file:, javascript:, …: not ours to open
  if (!link.startsWith("/") && !link.startsWith(".")) {
    if (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)/.test(link) && !/\.md([?#]|$)/i.test(link)) {
      return { kind: "external", url: `https://${link}` };
    }
  }
  const segments = link.split(/[?#]/)[0].split("/");
  const at = segments.findIndex((s) => s === "projects" || s === "agents");
  const project = at >= 0 ? projects.find((p) => p.id === segments[at + 1]) : undefined;
  if (project) return { kind: "project", project: project.id };
  const ids = new Set(pages.map((p) => p.id));
  const id = segments.find((s) => ids.has(s));
  if (id) return { kind: "page", id };
  return { kind: "none" };
}
