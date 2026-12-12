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
  pageIcon?: { space: string; page: string; icon: string };
  title: string;
  /** Where it is: the space (when there's more than one) and the parent pages. */
  detail?: string;
  /** For text matches: the line, split around the match. */
  snippet?: { before: string; matched: string; after: string };
  action: SearchAction;
}

interface SearchSection {
  label: string;
  results: SearchResult[];
}

/** An open space, as search sees it. */
export interface SearchSpace {
  path: string;
  name: string;
  pages: PageSummary[];
  /** Its agents: a skill, or a page under one, shows its agent's name. */
  agents?: AgentSummary[];
}

/** Every open space, as search sees it, `current` first: a new page goes there. */
export function spacesToSearch(
  open: { path: string; name: string }[],
  current: { path: string },
  pages: Record<string, PageSummary[]>,
  agents: Record<string, AgentSummary[]>,
): SearchSpace[] {
  return [...open.filter((w) => w.path === current.path), ...open.filter((w) => w.path !== current.path)].map((w) => ({
    path: w.path,
    name: w.name,
    pages: pages[w.path] ?? [],
    agents: agents[w.path] ?? [],
  }));
}

const MAX_TITLES = 30;

/**
 * Sections for `query` over every open space, the current one (where a new
 * page goes) first. `text` holds each space's matches in page text for the
 * same query, by its path (missing until they arrive). In a new tab
 * (`inTab`) a new page, a new database and a new chat come first, and a query can start a
 * chat too.
 */
export function searchSections(
  spaces: SearchSpace[],
  query: string,
  text: Record<string, TextMatch[]>,
  inTab = false,
): SearchSection[] {
  const q = query.trim();
  const several = spaces.length > 1;
  const where = (space: SearchSpace, path?: string) =>
    [several ? space.name : null, path || null].filter(Boolean).join(" · ") || undefined;
  const pathOf = (space: SearchSpace, id: string) => ancestry(space.pages, id, space.agents).join(" / ");
  const sections: SearchSection[] = [];
  const here = spaces[0];
  if (inTab && !q) {
    sections.push({
      label: "New",
      results: [
        { key: "new-page", icon: "create", title: "New page", detail: several && here ? `in ${here.name}` : undefined, action: { kind: "createPage", title: "" } },
        { key: "new-database", icon: "database", title: "New database", detail: several && here ? `in ${here.name}` : undefined, action: { kind: "createPage", title: "", database: true } },
        { key: "new-chat", icon: "chat", title: "New chat", action: { kind: "newChat", draft: "" } },
      ],
    });
  }

  // Best matches first, from any space; a tie keeps the spaces' order.
  const titled = spaces
    .flatMap((space) => searchTitles(space.pages, q).map((page) => ({ space, page })))
    .sort((a, b) => (q ? titleRank(a.page.title, q) - titleRank(b.page.title, q) : 0))
    .slice(0, MAX_TITLES);
  if (titled.length) {
    sections.push({
      label: q ? "Pages" : "All pages",
      results: titled.map(({ space, page }) => ({
        key: `page:${space.path}\n${page.id}`,
        icon: page.kind === "database" ? "database" : page.kind === "skill" ? "skill" : "page",
        pageIcon: page.icon ? { space: space.path, page: page.id, icon: page.icon } : undefined,
        title: page.title || "Untitled",
        detail: where(space, pathOf(space, page.id)),
        action: { kind: "openPage", space: space.path, id: page.id },
      })),
    });
  }

  const inText = q
    ? spaces.flatMap((space) => {
        const byId = new Map(space.pages.map((p) => [p.id, p]));
        return (text[space.path] ?? []).flatMap((m) => {
          const page = byId.get(m.page);
          return page ? [{ space, page, m }] : [];
        });
      })
    : [];
  if (inText.length) {
    sections.push({
      label: "In pages",
      results: inText.map(({ space, page, m }) => ({
        key: `text:${space.path}\n${m.page}`,
        icon: "text",
        pageIcon: page.icon ? { space: space.path, page: page.id, icon: page.icon } : undefined,
        title: page.title || "Untitled",
        detail: where(space, m.count > 1 ? `${m.count} matches` : undefined),
        snippet: { before: m.before, matched: m.matched, after: m.after },
        action: { kind: "openPage", space: space.path, id: m.page, reveal: q },
      })),
    });
  }

  const create: SearchResult[] = [];
  if (q && here && !here.pages.some((p) => p.title.toLowerCase() === q.toLowerCase())) {
    create.push({
      key: "create",
      icon: "create",
      title: `New page “${q}”`,
      detail: several ? `in ${here.name}` : undefined,
      action: { kind: "createPage", title: q },
    });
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
