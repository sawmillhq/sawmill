// The window's title bar, drawn by the app: one strip across the top of the
// sidebar and one across each pane, the same height, so they read as one bar.
// Empty parts move the window and double-clicking them zooms it (see
// windowChrome.ts); on macOS the window's own buttons sit in its top left
// corner. The button that shows and hides the sidebar stays in one place,
// right of those, whether the sidebar is open or not.
import { Fragment, type ReactNode, useContext } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Inbox, Maximize2, PanelLeftClose, PanelLeftOpen, Search, Star, Trash2, X } from "lucide-react";
import type { AgentSummary, PageDisplay, PageDisplayKey, PageSummary } from "./api.ts";
import { AgentIcon, PageIcon } from "./IconPicker.tsx";
import { PageStyleMenu } from "./PageStyleMenu.tsx";
import { tip } from "./shortcuts.ts";
import { SpaceContext } from "./space.ts";
import { WINDOW_DRAG } from "./windowChrome.ts";

function TitleBar({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <div className={"titlebar" + (className ? ` ${className}` : "")} {...WINDOW_DRAG}>
      {children}
    </div>
  );
}

/** Over the sidebar. Empty: the sidebar button floats over its left end. */
export function SidebarTitleBar() {
  return <TitleBar className="titlebar-sidebar" />;
}

/** Shows or hides the sidebar, from the same spot in either state. */
export function SidebarToggle({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const label = hidden ? "Show the sidebar" : "Hide the sidebar";
  return (
    <button className="icon-button sidebar-toggle" title={tip(label, "toggleSidebar")} aria-label={label} onClick={onToggle}>
      {hidden ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
    </button>
  );
}

/** What leads the main pane's bar: back and forward, and with the sidebar hidden search and the Inbox. */
export interface NavProps {
  /** To the place shown before, or after going back; undefined when there's none. */
  onBack?: () => void;
  onForward?: () => void;
  sidebarHidden: boolean;
  onSearch: () => void;
  /** How many items the Inbox holds, and opening it. */
  inboxCount: number;
  onInbox: () => void;
}

function NavButtons({ onBack, onForward, sidebarHidden, onSearch, inboxCount, onInbox }: NavProps) {
  return (
    <>
      {sidebarHidden && (
        <button className="icon-button" title={tip("Search", "search")} aria-label="Search" onClick={onSearch}>
          <Search size={15} />
        </button>
      )}
      {sidebarHidden && (
        <button
          className={"icon-button titlebar-inbox" + (inboxCount ? " counted" : "")}
          title="Inbox"
          aria-label={inboxCount ? `Inbox, ${inboxCount} to look at` : "Inbox"}
          onClick={onInbox}
        >
          <Inbox size={15} />
          {inboxCount > 0 && <span className="sidebar-count">{inboxCount}</span>}
        </button>
      )}
      <button className="icon-button" title={tip("Back", "back")} aria-label="Back" disabled={!onBack} onClick={onBack}>
        <ArrowLeft size={15} />
      </button>
      <button className="icon-button" title={tip("Forward", "forward")} aria-label="Forward" disabled={!onForward} onClick={onForward}>
        <ArrowRight size={15} />
      </button>
    </>
  );
}

/**
 * Over a pane that isn't a page in the main pane: the conversation in
 * either pane, a page in the side pane. What it shows, if it says, and its
 * buttons on the right. With `nav` it's the main pane's, and starts as the
 * page's bar does.
 */
export function PaneTitleBar({ title, nav, children }: { title?: ReactNode; nav?: NavProps; children?: ReactNode }) {
  return (
    <TitleBar className={nav ? "titlebar-page" : undefined}>
      {nav && <NavButtons {...nav} />}
      {title && <span className="titlebar-name">{title}</span>}
      <div className="spacer" />
      {children}
    </TitleBar>
  );
}

/** The side pane's two buttons, the same whatever it shows: fill the window with it, and close it. */
export function SidePaneButtons({
  what,
  closeTip,
  onFill,
  onClose,
}: {
  /** What closing puts away: "the page", "the chat". */
  what: string;
  /** The close button's tooltip, when it names a key. */
  closeTip?: string;
  onFill: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <button className="icon-button" title={tip("Fill the window", "togglePeek")} aria-label="Fill the window" onClick={onFill}>
        <Maximize2 size={14} />
      </button>
      <button className="icon-button" title={closeTip ?? `Close ${what}`} aria-label={`Close ${what}`} onClick={onClose}>
        <X size={16} />
      </button>
    </>
  );
}

/**
 * Over the main pane, when it holds a page, the Inbox or an agent: back and
 * forward, where the page is in the page tree, and what can be done with
 * it. With the sidebar hidden it also has a search button.
 */
export function PageTitleBar({
  nav,
  trail,
  agent,
  onAgent,
  draftTitle,
  ask,
  onSelect,
  onDelete,
  favorite,
  onFavorite,
  display,
  onDisplayChange,
  menu,
}: {
  nav: NavProps;
  /** The open page and its ancestors, outermost first; empty with no page open. */
  trail: PageSummary[];
  /** The agent whose skill the open page is, or is under: before the trail, and opened by `onAgent`. */
  agent?: AgentSummary;
  onAgent?: (id: string) => void;
  /** The open page's title as it's being typed, before it's saved. */
  draftTitle: string | null;
  /** The button that opens the conversation beside what's shown, while it isn't showing. */
  ask?: ReactNode;
  onSelect: (id: string) => void;
  onDelete?: () => void;
  /** Whether the open page is one of this person's favorites, and the star that changes it. */
  favorite: boolean;
  onFavorite: (favorite: boolean) => void;
  /** The open page's display options (null while it loads). */
  display: PageDisplay | null;
  onDisplayChange: <K extends PageDisplayKey>(key: K, value: PageDisplay[K]) => void;
  /** "…": what else can be done with the open page (PageMenu.tsx). */
  menu?: ReactNode;
}) {
  const space = useContext(SpaceContext);
  return (
    <TitleBar className="titlebar-page">
      <NavButtons {...nav} />
      <nav className="breadcrumb" aria-label="Page location">
        {agent && space && (
          <button className="breadcrumb-item" title={agent.name} onClick={() => onAgent?.(agent.id)}>
            <AgentIcon icon={agent.icon} agent={agent.id} workspace={space} size={16} />
            <span className="breadcrumb-title">{agent.name}</span>
          </button>
        )}
        {trail.map((page, i) => {
          const last = i === trail.length - 1;
          const title = (last && draftTitle !== null ? draftTitle : page.title) || "Untitled";
          return (
            <Fragment key={page.id}>
              {(i > 0 || agent) && <ChevronRight size={13} className="breadcrumb-sep" aria-hidden />}
              <button
                className={"breadcrumb-item" + (last ? " current" : "")}
                aria-current={last ? "page" : undefined}
                title={title}
                onClick={() => onSelect(page.id)}
              >
                {page.icon && <PageIcon icon={page.icon} page={page.id} size={16} />}
                <span className="breadcrumb-title">{title}</span>
              </button>
            </Fragment>
          );
        })}
      </nav>
      <div className="spacer" />
      {ask}
      {trail.length > 0 && (
        <button
          className="icon-button favorite-toggle"
          title={favorite ? "Remove from favorites" : "Add to favorites"}
          aria-label="Favorite"
          aria-pressed={favorite}
          onClick={() => onFavorite(!favorite)}
        >
          <Star size={15} />
        </button>
      )}
      {trail.length > 0 && <PageStyleMenu display={display} onChange={onDisplayChange} />}
      {menu}
      {onDelete && (
        <button className="icon-button danger" title={tip("Move to Trash", "deletePage")} aria-label="Move to Trash" onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      )}
    </TitleBar>
  );
}
