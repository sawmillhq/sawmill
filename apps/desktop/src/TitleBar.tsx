// The window's title bar, drawn by the app: one strip across the top of the
// sidebar and one across each pane, the same height, so they read as one bar.
// Over the main pane that strip is its tabs (TabBar.tsx), with the pane's
// own bar under them.
// Empty parts move the window and double-clicking them zooms it (see
// windowChrome.ts); on macOS the window's own buttons sit in its top left
// corner. The button that shows and hides the sidebar stays in one place,
// right of those, whether the sidebar is open or not.
import { Fragment, type ReactNode, useContext } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Inbox, Lock, Maximize2, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import type { AgentSummary, PageDisplay, PageDisplayKey, PageSummary } from "./api.ts";
import { WorkspaceAvatar } from "./Graphics.tsx";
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

/** What leads the main pane's tab bar (TabBar.tsx): back and forward, and with the sidebar hidden search and the Inbox. */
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

export function NavButtons({ onBack, onForward, sidebarHidden, onSearch, inboxCount, onInbox }: NavProps) {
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
 * buttons on the right.
 */
export function PaneTitleBar({ title, children }: { title?: ReactNode; children?: ReactNode }) {
  return (
    <TitleBar>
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
 * Over the main pane, under its tabs, when it holds a page, the Inbox or an
 * agent: where the page is (its workspace, or for a skill its agent, then
 * the page tree), and what can be done with it: how it's shown, and its
 * "…" menu (PageMenu.tsx, AgentMenu.tsx).
 */
export function PageTitleBar({
  space: workspace,
  trail,
  agent,
  onAgent,
  draftTitle,
  ask,
  onSelect,
  display,
  onDisplayChange,
  menu,
}: {
  /** The workspace the open page is in: the breadcrumb starts with it. */
  space: { path: string; name: string; icon: string | null };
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
  /** The open page's display options (null while it loads); undefined for what isn't styled as a page (a task). */
  display: PageDisplay | null | undefined;
  onDisplayChange: <K extends PageDisplayKey>(key: K, value: PageDisplay[K]) => void;
  /** "…": what else can be done with the open page or agent. */
  menu?: ReactNode;
}) {
  const space = useContext(SpaceContext);
  return (
    <TitleBar>
      <nav className="breadcrumb" aria-label="Page location">
        {/* Not for an agent's skill or page: where the agent lives means little to the person. */}
        {!agent && trail.length > 0 && (
          <span className="breadcrumb-item breadcrumb-space" title={workspace.name}>
            <WorkspaceAvatar name={workspace.name} icon={workspace.icon} workspace={workspace.path} size={16} />
            <span className="breadcrumb-title">{workspace.name}</span>
          </span>
        )}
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
              <ChevronRight size={13} className="breadcrumb-sep" aria-hidden />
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
      {/* Locked from its "…" menu: a click unlocks it. */}
      {display?.locked === "on" && (
        <button className="titlebar-locked" title="Unlock the page to edit it" onClick={() => onDisplayChange("locked", null)}>
          <Lock size={13} aria-hidden />
          <span>Locked</span>
        </button>
      )}
      {ask}
      {trail.length > 0 && display !== undefined && <PageStyleMenu display={display} onChange={onDisplayChange} />}
      {menu}
    </TitleBar>
  );
}
