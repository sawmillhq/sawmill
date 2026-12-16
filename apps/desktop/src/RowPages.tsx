// The pages under a database row, on the row's page, below its properties:
// rows are shown in their database, not in the sidebar, so this is where
// the pages under one are found. Clicking one opens it.
import type { PageSummary } from "./api.ts";
import { hrefTo } from "./links.ts";
import { PageSummaryIcon } from "./PageTree.tsx";

export function RowPages({ row, pages, onOpenLink }: { row: string; pages: PageSummary[]; onOpenLink: (href: string) => void }) {
  const under = pages.filter((p) => p.parent === row);
  if (under.length === 0) return null;
  return (
    <nav className="row-pages" aria-label="Pages">
      <ul>
        {under.map((page) => (
          <li key={page.id}>
            <button type="button" className="row-page" onClick={() => onOpenLink(hrefTo({ page: page.id }, { page: row }))}>
              <PageSummaryIcon page={page} size={16} hasPages={pages.some((p) => p.parent === page.id)} />
              <span className={page.title ? "" : "untitled"}>{page.title || "Untitled"}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
