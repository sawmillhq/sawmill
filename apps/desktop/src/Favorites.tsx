// "Favorites" at the top of the sidebar: the pages this person added to
// them from a page's menu, from every open space, in one list. It folds
// away as a space does, and isn't there while there are none. Each row has
// its page's menu (pageRows.tsx), which also takes it off the list.
import { ChevronDown, ChevronRight, Star } from "lucide-react";
import type { Favorite } from "./favorites.ts";
import { RowPageMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { TreeIcon } from "./PageTree.tsx";
import { favoritesOpen } from "./preferences.ts";
import { SpaceContext } from "./space.ts";

interface FavoritesProps {
  favorites: Favorite[];
  /** The open page. */
  selected: { space: string; page: string } | null;
  /** Say which space each is in: there are several. */
  several: boolean;
  onSelect: (space: string, page: string) => void;
}

export function Favorites({ favorites, selected, several, onSelect }: FavoritesProps) {
  const expanded = favoritesOpen.use() === "on";
  const rows = useRowMenus();
  if (!favorites.length) return null;
  return (
    <section className="favorites" aria-label="Favorites">
      <div className="space-header">
        <button
          className="space-toggle"
          aria-expanded={expanded}
          onClick={() => favoritesOpen.set(expanded ? "off" : "on")}
        >
          <span className="space-chevron" aria-hidden>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <Star className="section-icon" size={16} aria-hidden />
          <span className="space-name">Favorites</span>
        </button>
      </div>
      {expanded && (
        <ul className="tree-level">
          {favorites.map(({ space, page, hasPages, agent }) => {
            const on = selected?.space === space.path && selected.page === page.id;
            const key = `${space.path}\n${page.id}`;
            // The page's own picture is a file in its space.
            const icon = (
              <SpaceContext.Provider value={space.path}>
                <TreeIcon page={page} hasPages={hasPages} />
              </SpaceContext.Provider>
            );
            return (
              <li key={key}>
                <div className={"tree-row" + (on ? " selected" : "")} onContextMenu={rows.onContextMenu(key)}>
                  {rows.renaming === key ? (
                    <>
                      {icon}
                      <RowTitleInput rows={rows} space={space.path} page={page} />
                    </>
                  ) : (
                    <button
                      className="row-button"
                      title={several ? `In “${space.name}”` : undefined}
                      aria-current={on ? "page" : undefined}
                      onClick={() => onSelect(space.path, page.id)}
                    >
                      {icon}
                      <span className={"tree-title" + (page.title ? "" : " untitled")}>
                        {page.title || "Untitled"}
                        {agent && <span className="tree-detail"> · {agent}</span>}
                      </span>
                    </button>
                  )}
                  <RowPageMenu rows={rows} rowKey={key} space={space.path} page={page} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
