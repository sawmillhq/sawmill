// "…" for a page or a skill: in the title bar for the open page, and on
// its row in the sidebar, also on a right-click (pageRows.tsx). One menu,
// the same everywhere, headed by what kind of page it is: rename,
// duplicate, Favorites, moving it between Library and Work, and the Trash;
// in the title bar also locking it, so it isn't edited by accident.
// Moving is what a drag can't do, as Library and Work never show at once,
// and a project's skills are only on its page: "Move to a project…": a
// project, to be its skill, or a skill or a page under one, to go under it.
// A skill or a page under one has that too, for another project or another
// page, with "New page inside" and "Move to Library…": where in Library's
// tree. In a workspace with more than one folder, a page of Library's
// also has "Move to folder…", to the top of another folder; dragging does
// that too, but only between folders that show at once. The pages under it
// go along (pageMoves.ts).
import { type ReactNode, useState } from "react";
import { AppWindow, BookOpen, Bot, Copy, Ellipsis, FilePlus, FolderInput, Lock, LockOpen, Pencil, Star, StarOff, Trash2 } from "lucide-react";
import type { ProjectSummary, FolderInfo, PageSummary, WorkspaceInfo } from "./api.ts";
import { WorkspaceAvatar } from "./Graphics.tsx";
import { ProjectIcon } from "./IconPicker.tsx";
import { projectPlaces, folderPlaces, libraryPlaces, type MovePlace, moveTo, type PageMove, placeTitle } from "./pageMoves.ts";
import { FolderIcon } from "./FolderHeader.tsx";
import { PageSummaryIcon } from "./PageTree.tsx";
import { titleRank } from "./pageTree.ts";
import { type Point, Popover } from "./Popover.tsx";

export type PageMenuWorkspace = Pick<WorkspaceInfo, "path" | "name" | "icon">;

/** What the menu does to its page. */
export interface PageMenuActions {
  /** Its title, edited in place: in the page, or in its row. */
  rename: () => void;
  duplicate: () => void;
  setFavorite: (favorite: boolean) => void;
  move: (move: PageMove) => void;
  remove: () => void;
  /** On a row in the sidebar: the page in a new tab (tabs.ts). */
  openInNewTab?: () => void;
  /** In the title bar, for a page that can be locked: lock or unlock it. */
  setLocked?: (locked: boolean) => void;
  /** For a page of a project's, which no tree lists: a new page under it. */
  newInside?: () => void;
}

/** A command in a menu of the sidebar's or the title bar's, with its icon; the first takes the keyboard. */
export function MenuItem({
  icon,
  label,
  onClick,
  danger = false,
  first = false,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  first?: boolean;
}) {
  return (
    <button role="menuitem" className={"menu-item" + (danger ? " danger" : "")} autoFocus={first} onClick={onClick}>
      <span className="menu-check" aria-hidden>
        {icon}
      </span>
      <span className="menu-label">{label}</span>
    </button>
  );
}

/** The moves that ask where to, and what each is called. */
const MOVES = { folder: "Move to folder", project: "Move to a project", library: "Move to Library" };

/** What the menu's heading calls each kind of page. */
const KIND: Record<string, string> = { page: "Page", skill: "Skill", database: "Database", row: "Row" };

export function PageMenu({
  page,
  pages,
  projects,
  folders = [],
  workspace,
  favorite,
  locked = false,
  actions,
  open: controlled,
  onOpenChange,
  at,
  triggerClass = "icon-button",
}: {
  page: PageSummary;
  /** Its workspace's pages, projects and folders of pages. */
  pages: PageSummary[];
  projects: ProjectSummary[];
  folders?: FolderInfo[];
  workspace: PageMenuWorkspace;
  /** It's one of this person's favorites. */
  favorite: boolean;
  /** It's locked: shown, not edited. */
  locked?: boolean;
  actions: PageMenuActions;
  /** Set by a row, which also opens it on a right-click, `at` the pointer. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  at?: Point | null;
  triggerClass?: string;
}) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = onOpenChange ?? setOwn;
  // The first step lists the commands; the second, where it goes: to a project, to Library, or to a folder.
  const [choosing, setChoosing] = useState<keyof typeof MOVES | null>(null);
  const title = page.title || "Untitled";
  // A page of a project's goes to Library, or to another project or page of one; a page of Library's (no database, no row) to a project.
  const toLibrary = !!page.project;
  const toProject = toLibrary || page.kind === "page";
  // A page of Library's, in a workspace with more than one folder.
  const toFolder = !page.project && (page.kind === "page" || page.kind === "database") && folders.length > 1;
  // The first item shown takes the keyboard, whichever it is.
  let shownYet = false;
  const item = (icon: ReactNode, label: string, act: () => void, options: { danger?: boolean } = {}) => {
    const first = !shownYet;
    shownYet = true;
    return <MenuItem icon={icon} label={label} {...options} first={first} onClick={() => (setOpen(false), act())} />;
  };
  // A command that leads to the second step.
  const choose = (move: keyof typeof MOVES, icon: ReactNode) => (
    <button role="menuitem" className="menu-item" onClick={() => setChoosing(move)}>
      <span className="menu-check" aria-hidden>
        {icon}
      </span>
      <span className="menu-label">{MOVES[move]}…</span>
    </button>
  );

  return (
    <Popover
      label={title}
      open={open}
      at={at}
      onOpenChange={(on) => {
        setOpen(on);
        setChoosing(null);
      }}
      trigger={(toggle, expanded) => (
        <button
          className={triggerClass}
          title="More"
          aria-label={`More for “${title}”`}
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
            title={MOVES[choosing]}
            places={
              choosing === "folder"
                ? folderPlaces(page, folders)
                : choosing === "library"
                  ? libraryPlaces(pages, folders)
                  : projectPlaces(pages, projects, toLibrary ? page : undefined)
            }
            workspace={workspace}
            empty={
              choosing === "folder"
                ? "No folder found."
                : choosing === "library"
                  ? "No page found."
                  : projects.length
                    ? "Nothing found."
                    : "This workspace has no projects yet."
            }
            onChoose={(place) => {
              setOpen(false);
              const move = moveTo(page.id, place);
              // A page of Library's stays one: it only changes folder.
              actions.move(choosing === "folder" ? { ...move, library: undefined } : move);
            }}
          />
        ) : (
          <>
            <div className="db-menu-title">{KIND[page.kind] ?? "Page"}</div>
            {actions.openInNewTab && item(<AppWindow size={14} />, "Open in new tab", actions.openInNewTab)}
            {/* A locked page's title isn't edited. */}
            {!locked && item(<Pencil size={14} />, "Rename", actions.rename)}
            {page.kind !== "row" && item(<Copy size={14} />, "Duplicate", actions.duplicate)}
            {favorite
              ? item(<StarOff size={14} />, "Remove from Favorites", () => actions.setFavorite(false))
              : item(<Star size={14} />, "Add to Favorites", () => actions.setFavorite(true))}
            {actions.setLocked &&
              (locked
                ? item(<LockOpen size={14} />, "Unlock page", () => actions.setLocked!(false))
                : item(<Lock size={14} />, "Lock page", () => actions.setLocked!(true)))}
            {actions.newInside && item(<FilePlus size={14} />, "New page inside", actions.newInside)}
            {toFolder && choose("folder", <FolderInput size={14} />)}
            {toProject && choose("project", <Bot size={14} />)}
            {toLibrary && choose("library", <BookOpen size={14} />)}
            <div className="menu-separator" role="separator" />
            {item(<Trash2 size={14} />, "Move to Trash", actions.remove, { danger: true })}
          </>
        )
      }
    </Popover>
  );
}

/** A tree of places to choose from, indented; a search narrows it to the places it finds, best first. */
function PlaceChoices({
  title,
  places,
  workspace,
  empty,
  onChoose,
}: {
  title: string;
  places: MovePlace[];
  workspace: PageMenuWorkspace;
  /** What shows when there is nothing to choose. */
  empty: string;
  onChoose: (place: MovePlace) => void;
}) {
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searching
    ? places
        .map((place) => ({ place, rank: titleRank(placeTitle(place, workspace.name), query) }))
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
            key={
              place.kind === "top"
                ? ""
                : place.kind === "folder"
                  ? `folder ${place.folder.id}`
                  : place.kind === "project"
                    ? `project ${place.project.id}`
                    : place.page.id
            }
            role="menuitem"
            className="menu-item"
            style={{ paddingLeft: 4 + (searching ? 0 : place.depth) * 14 }}
            onClick={() => onChoose(place)}
          >
            <span className="menu-check" aria-hidden>
              {place.kind === "top" ? (
                <WorkspaceAvatar name={workspace.name} icon={workspace.icon} workspace={workspace.path} size={16} />
              ) : place.kind === "folder" ? (
                <FolderIcon icon={place.folder.icon} size={16} />
              ) : place.kind === "project" ? (
                <ProjectIcon icon={place.project.icon} project={place.project.id} workspace={workspace.path} size={16} />
              ) : (
                <PageSummaryIcon page={place.page} size={16} />
              )}
            </span>
            <span className="menu-label">{placeTitle(place, workspace.name)}</span>
          </button>
        ))}
        {shown.length === 0 && <div className="menu-empty muted small">{empty}</div>}
      </div>
    </>
  );
}
