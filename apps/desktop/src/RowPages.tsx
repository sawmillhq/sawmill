// "Pages inside" at the bottom of a database row's page, above "Linked
// from" and in its look: rows are shown in their database, not in the
// sidebar, so this is where the pages under one are found. At the bottom,
// so the text starts right below the properties. Clicking one opens it.
import type { PageSummary } from "./api.ts";
import { hrefTo } from "./links.ts";
import { PageSummaryIcon } from "./PageTree.tsx";

export function RowPages({ row, pages, onOpenLink }: { row: string; pages: PageSummary[]; onOpenLink: (href: string) => void }) {
  const under = pages.filter((p) => p.parent === row);
  if (under.length === 0) return null;
  return (
    <section className="backlinks row-pages" aria-label="Pages inside">
      <h2 className="backlinks-heading">Pages inside</h2>
      <ul>
        {under.map((page) => (
          <li key={page.id}>
            <button type="button" className="backlink" onClick={() => onOpenLink(hrefTo({ page: page.id }, { page: row }))}>
              <span className="backlink-title">
                <PageSummaryIcon page={page} size={15} hasPages={pages.some((p) => p.parent === page.id)} />
                <span className={page.title ? "" : "untitled"}>{page.title || "Untitled"}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
