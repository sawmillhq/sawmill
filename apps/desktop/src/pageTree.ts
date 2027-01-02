// The page tree as the sidebar shows it, for the sidebar, previous/next page
// and the page switcher.
import type { ProjectSummary, PageSummary } from "./api.ts";

type Children = Map<string | null, PageSummary[]>;

/** Pages by parent, in list order (the Rust side sorts by position, then title). */
export function childrenOf(pages: PageSummary[]): Children {
  const map: Children = new Map();
  for (const page of pages) {
    const list = map.get(page.parent) ?? [];
    list.push(page);
    map.set(page.parent, list);
  }
  return map;
}

/** Whether a page is in Library's tree: not a row, a task, or a project's skill or a page under one. */
const inLibrary = (page: PageSummary) => page.kind !== "row" && page.kind !== "task" && !page.project;

/**
 * The page before (-1) or after (1) `selected` in Library's tree, as
 * ⌥⌘↑ and ⌥⌘↓ go: from no page, the last or the first. Rows and a
 * project's pages aren't in the tree. Null when there are no pages.
 */
export function pageBeside(pages: PageSummary[], selected: string | null, by: 1 | -1): string | null {
  const order = displayOrder(pages.filter(inLibrary));
  if (!order.length) return null;
  const at = order.findIndex((p) => p.id === selected);
  return order[at < 0 ? (by > 0 ? 0 : order.length - 1) : Math.min(order.length - 1, Math.max(0, at + by))].id;
}

/** Every page, top to bottom as in the sidebar with everything expanded. */
export function displayOrder(pages: PageSummary[]): PageSummary[] {
  const children = childrenOf(pages);
  const out: PageSummary[] = [];
  const visit = (parent: string | null) => {
    for (const page of children.get(parent) ?? []) {
      out.push(page);
      visit(page.id);
    }
  };
  visit(null);
  return out;
}

/** The ids of the pages inside a page, at any depth: what moving or deleting it takes along. Rows aren't included. */
export function pagesInside(pages: PageSummary[], id: string): string[] {
  const children = childrenOf(pages.filter((p) => p.kind !== "row"));
  const seen = new Set([id]);
  const out: string[] = [];
  const visit = (parent: string) => {
    for (const page of children.get(parent) ?? []) {
      if (seen.has(page.id)) continue;
      seen.add(page.id);
      out.push(page.id);
      visit(page.id);
    }
  };
  visit(id);
  return out;
}

/**
 * Titles of a page's ancestors, outermost first. A skill, or a page under
 * one, starts with its project's name, from `projects` when given.
 */
export function ancestry(pages: PageSummary[], id: string, projects: ProjectSummary[] = []): string[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const titles: string[] = [];
  let current = byId.get(id)?.parent;
  while (current && titles.length < 20) {
    const page = byId.get(current);
    if (!page) break;
    titles.unshift(page.title || "Untitled");
    current = page.parent;
  }
  const project = projects.find((a) => a.id === byId.get(id)?.project);
  if (project) titles.unshift(project.name);
  return titles;
}

/** The skill page `id` is or is under, if any: the nearest page up from it that is one. */
export function skillOf(pages: PageSummary[], id: string): PageSummary | undefined {
  return trail(pages, id)
    .reverse()
    .find((p) => p.kind === "skill");
}

/** A page and its ancestors, outermost first: the breadcrumb in the title bar. */
export function trail(pages: PageSummary[], id: string): PageSummary[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const out: PageSummary[] = [];
  for (let page = byId.get(id); page && out.length < 20; page = page.parent ? byId.get(page.parent) : undefined) {
    out.unshift(page);
  }
  return out;
}

/** Pages matching a search, best first: title starts with it, then a word does, then it appears anywhere. */
export function search(pages: PageSummary[], query: string): PageSummary[] {
  const q = query.trim().toLowerCase();
  if (!q) return displayOrder(pages);
  const scored: [number, PageSummary][] = [];
  for (const page of displayOrder(pages)) {
    const score = titleRank(page.title, q);
    if (score >= 0) scored.push([score, page]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map(([, page]) => page);
}

/** How well a title matches a search, best first: 0 if it starts with it, 1 if a word does, 2 if it appears anywhere, -1 if not at all. */
export function titleRank(title: string, query: string): number {
  const t = (title || "Untitled").toLowerCase();
  const q = query.trim().toLowerCase();
  return t.startsWith(q) ? 0 : t.split(/\s+/).some((w) => w.startsWith(q)) ? 1 : t.includes(q) ? 2 : -1;
}
