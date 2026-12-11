// "…" in the page's title bar: what moves a page between Library and Work,
// which never show at once, so a drag can't. On a page of Library, "Move to
// an agent…": an agent, to be its skill, or a skill or a page under one, to
// go under it. On a skill or a page under one, "Move to Library…": where in
// Library's tree. The pages under it go along (pageMoves.ts).
import { useState } from "react";
import { BookOpen, Bot, Ellipsis } from "lucide-react";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { WorkspaceAvatar } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import { agentPlaces, libraryPlaces, type MovePlace, moveTo, type PageMove, placeTitle } from "./pageMoves.ts";
import { PageSummaryIcon } from "./PageTree.tsx";
import { titleRank } from "./pageTree.ts";
import { Popover } from "./Popover.tsx";

type PageMenuSpace = Pick<WorkspaceInfo, "path" | "name" | "icon">;

export function PageMenu({
  page,
  pages,
  agents,
  space,
  onMove,
}: {
  /** The open page. */
  page: PageSummary;
  /** Its space's pages and agents. */
  pages: PageSummary[];
  agents: AgentSummary[];
  space: PageMenuSpace;
  onMove: (move: PageMove) => void;
}) {
  const [open, setOpen] = useState(false);
  // The first step lists the commands; the second, where it goes.
  const [choosing, setChoosing] = useState(false);
  // A page of an agent's goes to Library; a page of Library's (no database, no row) to an agent.
  const toLibrary = !!page.agent;
  if (!toLibrary && page.kind !== "page") return null;
  const label = toLibrary ? "Move to Library" : "Move to an agent";

  return (
    <Popover
      label="Page"
      open={open}
      onOpenChange={(on) => {
        setOpen(on);
        setChoosing(false);
      }}
      trigger={(toggle, expanded) => (
        <button
          className="icon-button"
          title="More"
          aria-label="More"
          aria-haspopup="menu"
          aria-expanded={expanded}
          onClick={toggle}
        >
          <Ellipsis size={15} />
        </button>
      )}
    >
      {() =>
        choosing ? (
          <PlaceChoices
            title={label}
            places={toLibrary ? libraryPlaces(pages) : agentPlaces(pages, agents)}
            space={space}
            empty={toLibrary ? "No page found." : agents.length ? "Nothing found." : "This space has no agents yet."}
            onChoose={(place) => {
              setOpen(false);
              onMove(moveTo(page.id, place));
            }}
          />
        ) : (
          <button role="menuitem" className="menu-item" autoFocus onClick={() => setChoosing(true)}>
            <span className="menu-check" aria-hidden>
              {toLibrary ? <BookOpen size={14} /> : <Bot size={14} />}
            </span>
            <span className="menu-label">{label}…</span>
          </button>
        )
      }
    </Popover>
  );
}

/** A tree of places to choose from, indented; a search narrows it to the places it finds, best first. */
function PlaceChoices({
  title,
  places,
  space,
  empty,
  onChoose,
}: {
  title: string;
  places: MovePlace[];
  space: PageMenuSpace;
  /** What shows when there is nothing to choose. */
  empty: string;
  onChoose: (place: MovePlace) => void;
}) {
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searching
    ? places
        .map((place) => ({ place, rank: titleRank(placeTitle(place, space.name), query) }))
        .filter((p) => p.rank >= 0)
        .sort((a, b) => a.rank - b.rank)
        .map(({ place }) => place)
    : places;
  return (
    <>
      <div className="db-menu-title">{title}</div>
      <input
        className="input menu-filter"
        aria-label="Search"
        placeholder="Search"
        autoFocus
        // No macOS typing suggestions: while one shows, the first click only closes it.
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        {...{ writingsuggestions: "false" }}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            e.currentTarget.parentElement?.querySelector<HTMLElement>(".menu-places [role=menuitem]")?.focus();
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (shown[0]) onChoose(shown[0]);
          }
        }}
      />
      <div className="menu-places">
        {shown.map((place) => (
          <button
            key={place.kind === "top" ? "" : place.kind === "agent" ? `agent ${place.agent.id}` : place.page.id}
            role="menuitem"
            className="menu-item"
            style={{ paddingLeft: 4 + (searching ? 0 : place.depth) * 14 }}
            onClick={() => onChoose(place)}
          >
            <span className="menu-check" aria-hidden>
              {place.kind === "top" ? (
                <WorkspaceAvatar name={space.name} icon={space.icon} workspace={space.path} size={16} />
              ) : place.kind === "agent" ? (
                <AgentIcon icon={place.agent.icon} agent={place.agent.id} workspace={space.path} size={16} />
              ) : (
                <PageSummaryIcon page={place.page} size={16} />
              )}
            </span>
            <span className="menu-label">{placeTitle(place, space.name)}</span>
          </button>
        ))}
        {shown.length === 0 && <div className="menu-empty muted small">{empty}</div>}
      </div>
    </>
  );
}
