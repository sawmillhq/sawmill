// The search palette's results (⌘K), grouped in sections. Each kind of thing
// that can be found (pages by title, text in pages, and later databases,
// rows, …) adds a section here; the palette only shows them.
import type { AgentSummary, PageSummary, TextMatch } from "./api.ts";
import { ancestry, search as searchTitles, titleRank } from "./pageTree.ts";

export type SearchAction =
  | { kind: "openPage"; space: string; id: string; reveal?: string }
  /** With `database`, a page that shows a new database. */
  | { kind: "createPage"; title: string; database?: boolean }
  /** In a new tab: a chat, starting with `draft` typed in. */
  | { kind: "newChat"; draft: string };

export interface SearchResult {
  key: string;
  icon: "page" | "database" | "skill" | "text" | "create" | "chat";
  /** The page's own icon, shown instead of `icon` (see `PageSummary.icon`). */
  pageIcon?: { page: string; icon: string };
  title: string;
  /** Where it is: the parent pages. */
  detail?: string;
  /** For text matches: the line, split around the match. */
  snippet?: { before: string; matched: string; after: string };
  action: SearchAction;
}

interface SearchSection {
  label: string;
  results: SearchResult[];
}

/** The workspace, as search sees it. */
export interface SearchWorkspace {
  path: string;
  pages: PageSummary[];
  /** Its agents: a skill, or a page under one, shows its agent's name. */
  agents?: AgentSummary[];
}

const MAX_TITLES = 30;

/**
 * Sections for `query` over the workspace. `text` holds its matches in
 * page text for the same query (missing until they arrive). In a new tab
 * (`inTab`) a new page, a new database and a new chat come first, and a
 * query can start a chat too.
 */
export function searchSections(
  workspace: SearchWorkspace,
  query: string,
  text: TextMatch[] = [],
  inTab = false,
): SearchSection[] {
  const q = query.trim();
  const { path: space, pages } = workspace;
  const pathOf = (id: string) => ancestry(pages, id, workspace.agents).join(" / ") || undefined;
  const sections: SearchSection[] = [];
  if (inTab && !q) {
    sections.push({
      label: "New",
      results: [
        { key: "new-page", icon: "create", title: "New page", action: { kind: "createPage", title: "" } },
        { key: "new-database", icon: "database", title: "New database", action: { kind: "createPage", title: "", database: true } },
        { key: "new-chat", icon: "chat", title: "New chat", action: { kind: "newChat", draft: "" } },
      ],
    });
  }

  // Best matches first; a tie keeps the pages' order.
  const titled = searchTitles(pages, q)
    .sort((a, b) => (q ? titleRank(a.title, q) - titleRank(b.title, q) : 0))
    .slice(0, MAX_TITLES);
  if (titled.length) {
    sections.push({
      label: q ? "Pages" : "All pages",
      results: titled.map((page) => ({
        key: `page:${page.id}`,
        icon: page.kind === "database" ? "database" : page.kind === "skill" ? "skill" : "page",
        pageIcon: page.icon ? { page: page.id, icon: page.icon } : undefined,
        title: page.title || "Untitled",
        detail: pathOf(page.id),
        action: { kind: "openPage", space, id: page.id },
      })),
    });
  }

  const byId = new Map(pages.map((p) => [p.id, p]));
  const inText = q
    ? text.flatMap((m) => {
        const page = byId.get(m.page);
        return page ? [{ page, m }] : [];
      })
    : [];
  if (inText.length) {
    sections.push({
      label: "In pages",
      results: inText.map(({ page, m }) => ({
        key: `text:${m.page}`,
        icon: "text",
        pageIcon: page.icon ? { page: page.id, icon: page.icon } : undefined,
        title: page.title || "Untitled",
        detail: m.count > 1 ? `${m.count} matches` : undefined,
        snippet: { before: m.before, matched: m.matched, after: m.after },
        action: { kind: "openPage", space, id: m.page, reveal: q },
      })),
    });
  }

  const create: SearchResult[] = [];
  if (q && !pages.some((p) => p.title.toLowerCase() === q.toLowerCase())) {
    create.push({ key: "create", icon: "create", title: `New page “${q}”`, action: { kind: "createPage", title: q } });
  }
  if (q && inTab) create.push({ key: "new-chat", icon: "chat", title: `New chat “${q}”`, action: { kind: "newChat", draft: q } });
  if (create.length) sections.push({ label: "Create", results: create });
  return sections;
}

/** Splits `text` around the first place `query` appears, ignoring case, to highlight it. */
export function highlight(text: string, query: string): [string, string, string] | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const at = text.toLowerCase().indexOf(q);
  // Lowercasing can change the length (rare); then don't highlight.
  if (at < 0 || text.toLowerCase().length !== text.length) return null;
  return [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)];
}
