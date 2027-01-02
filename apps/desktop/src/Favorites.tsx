// "Favorites" at the top of each mode's list: the pages this person added to
// them from a page's menu, Work's being the projects' skills and the pages
// under them (favoritesOf). It folds away as a folder does, and isn't there
// while there are none. Each row has its page's menu (pageRows.tsx), which
// also takes it off the list, and a skill can be started from its row.
import { ChevronDown, ChevronRight, Play, Star } from "lucide-react";
import type { PageSummary } from "./api.ts";
import type { Favorite } from "./favorites.ts";
import type { Mode } from "./modes.ts";
import { RowPageMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { TreeIcon } from "./PageTree.tsx";
import { favoritesOpen, workFavoritesOpen } from "./preferences.ts";

interface FavoritesProps {
  /** Whose list it is: each folds on its own. */
  mode: Mode;
  favorites: Favorite[];
  /** The open page. */
  selected: string | null;
  onSelect: (page: string) => void;
  /** Start a skill of `project`; without it, no row offers to. */
  onRun?: (project: string, skill: PageSummary) => void;
}

export function Favorites({ mode, favorites, selected, onSelect, onRun }: FavoritesProps) {
  const expanded = (mode === "work" ? workFavoritesOpen : favoritesOpen).use() === "on";
  const rows = useRowMenus();
  if (!favorites.length) return null;
  return (
    <section className="favorites" aria-label="Favorites">
      <div className="section-header">
        <button
          className="section-toggle"
          aria-expanded={expanded}
          onClick={() => (mode === "work" ? workFavoritesOpen : favoritesOpen).set(expanded ? "off" : "on")}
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
          {favorites.map(({ page, hasPages, project }) => {
            const on = selected === page.id;
            const key = page.id;
            const icon = <TreeIcon page={page} hasPages={hasPages} />;
            const title = page.title || "Untitled";
            const skillOf = page.project;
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
                        {title}
                        {project && <span className="tree-detail"> · {project}</span>}
                      </span>
                    </button>
                  )}
                  {onRun && page.kind === "skill" && skillOf && (
                    <button
                      className="icon-button row-action"
                      title="Run"
                      aria-label={`Run ${title}`}
                      onClick={() => onRun(skillOf, page)}
                    >
                      <Play size={14} />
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
