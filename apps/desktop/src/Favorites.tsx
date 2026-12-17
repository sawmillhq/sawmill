// "Favorites" at the top of the sidebar: the pages this person added to
// them from a page's menu. It folds away as a folder does, and isn't there while there are none. Each row has
// its page's menu (pageRows.tsx), which also takes it off the list.
import { ChevronDown, ChevronRight, Star } from "lucide-react";
import type { Favorite } from "./favorites.ts";
import { RowPageMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { TreeIcon } from "./PageTree.tsx";
import { favoritesOpen } from "./preferences.ts";

interface FavoritesProps {
  favorites: Favorite[];
  /** The open page. */
  selected: string | null;
  onSelect: (page: string) => void;
}

export function Favorites({ favorites, selected, onSelect }: FavoritesProps) {
  const expanded = favoritesOpen.use() === "on";
  const rows = useRowMenus();
  if (!favorites.length) return null;
  return (
    <section className="favorites" aria-label="Favorites">
      <div className="section-header">
        <button
          className="section-toggle"
          aria-expanded={expanded}
          onClick={() => favoritesOpen.set(expanded ? "off" : "on")}
        >
          <span className="section-chevron" aria-hidden>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <Star className="section-icon" size={16} aria-hidden />
          <span className="section-name">Favorites</span>
        </button>
      </div>
      {expanded && (
        <ul className="tree-level">
          {favorites.map(({ page, hasPages, agent }) => {
            const on = selected === page.id;
            const key = page.id;
            const icon = <TreeIcon page={page} hasPages={hasPages} />;
            return (
              <li key={key}>
                <div className={"tree-row" + (on ? " selected" : "")} onContextMenu={rows.onContextMenu(key)}>
                  {rows.renaming === key ? (
                    <>
                      {icon}
                      <RowTitleInput rows={rows} page={page} />
                    </>
                  ) : (
                    <button
                      className="row-button"
                      aria-current={on ? "page" : undefined}
                      onClick={() => onSelect(page.id)}
                    >
                      {icon}
                      <span className={"tree-title" + (page.title ? "" : " untitled")}>
                        {page.title || "Untitled"}
                        {agent && <span className="tree-detail"> · {agent}</span>}
                      </span>
                    </button>
                  )}
                  <RowPageMenu rows={rows} rowKey={key} page={page} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
