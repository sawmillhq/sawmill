// The main pane's tabs (tabs.ts), in a bar across its top as Notion has
// them: back and forward first, then a tab for each place open, with its
// icon, its title and a button to close it (shown on hover), and + for a new tab. A tab
// dragged along the bar changes the order (tabDrag.ts). The selected tab is
// the page's colour and opens onto it; the bar around it is the sidebar's.
// Its empty parts move the window, as the title bar's do.
import type { ReactNode } from "react";
import { CalendarClock, CircleCheckBig, Inbox, MessagesSquare, Plus, X } from "lucide-react";
import { WhoIcon } from "./Activity.tsx";
import type { AgentSummary, ChatSummary, PageSummary, TaskSummary } from "./api.ts";
import type { Place } from "./history.ts";
import { AgentIcon } from "./IconPicker.tsx";
import { PageSummaryIcon } from "./PageTree.tsx";
import { tip } from "./shortcuts.ts";
import { WorkspaceContext } from "./workspace.ts";
import { useTabDrag } from "./tabDrag.ts";
import { placeOf, type useTabs } from "./tabs.ts";
import { NavButtons, type NavProps } from "./TitleBar.tsx";
import { WINDOW_DRAG } from "./windowChrome.ts";

const ICON = 14;

/** The workspace's lists, and its folder. */
interface Lists {
  workspace: string;
  pages: PageSummary[];
  agents: AgentSummary[];
  chats: ChatSummary[] | undefined;
  tasks: TaskSummary[];
}

/** A tab's title and icon, from what it shows. */
function label(place: Place | null, { workspace, pages, agents, chats, tasks }: Lists): { title: string; icon: ReactNode } {
  switch (place?.kind) {
    case "page": {
      const page = pages.find((p) => p.id === place.page);
      return {
        title: page?.title || "Untitled",
        // The page's own picture is a file in the workspace.
        icon: page && (
          <WorkspaceContext.Provider value={workspace}>
            <PageSummaryIcon page={page} size={ICON} />
          </WorkspaceContext.Provider>
        ),
      };
    }
    case "agent": {
      const agent = agents.find((a) => a.id === place.agent);
      return {
        title: agent?.name ?? "Agent",
        icon: agent && <AgentIcon icon={agent.icon} agent={agent.id} workspace={workspace} size={ICON} />,
      };
    }
    case "inbox":
      return { title: "Inbox", icon: <Inbox size={ICON} /> };
    case "chats":
      return { title: "Chats", icon: <MessagesSquare size={ICON} /> };
    case "done":
      return { title: "Done tasks", icon: <CircleCheckBig size={ICON} /> };
    case "schedules":
      return { title: "Scheduled", icon: <CalendarClock size={ICON} /> };
    case "chat": {
      const chat = place.chat ? chats?.find((c) => c.id === place.chat) : undefined;
      const who = { agent: chat ? chat.agent : (place.agent ?? null) };
      // On a task, the tab is the task's, whichever step shows.
      const task = chat?.task ? tasks.find((t) => t.id === chat.task) : undefined;
      return { title: task?.title || chat?.title || "New chat", icon: <WhoIcon agents={agents} who={who} size={ICON} /> };
    }
    case "new":
      return { title: "New tab", icon: null };
    default:
      return { title: "Untitled", icon: null };
  }
}

export function TabBar({
  tabs: { strip, backTo, forwardTo, goTo, select: onSelect, close: onClose, move },
  lists,
  nav,
  work,
  onNew,
}: {
  tabs: ReturnType<typeof useTabs>;
  lists: Lists;
  /** Search and the Inbox, while the sidebar is hidden; back and forward come from `tabs`. */
  nav: Omit<NavProps, "onBack" | "onForward">;
  /** In Work, the bar takes Work's tint, as the sidebar does. */
  work: boolean;
  onNew: () => void;
}) {
  const onBack = backTo === null ? undefined : () => goTo(backTo);
  const onForward = forwardTo === null ? undefined : () => goTo(forwardTo);
  const drag = useTabDrag(move);
  return (
    <div className={"tab-bar" + (work ? " work" : "")} {...WINDOW_DRAG}>
      <div className="tab-nav">
        <NavButtons {...nav} onBack={onBack} onForward={onForward} />
      </div>
      <div className={"tab-strip" + (drag.dragging ? " dragging" : "")} role="tablist" aria-label="Tabs">
        {strip.tabs.map((tab, i) => {
          const { title, icon } = label(placeOf(tab), lists);
          const selected = i === strip.at;
          const { className, ...dragProps } = drag.bind(i);
          return (
            <div key={tab.id} className={"tab" + (selected ? " selected" : "") + className} {...dragProps}>
              <button
                role="tab"
                className="tab-button"
                aria-selected={selected}
                title={title}
                onClick={() => drag.wasDrag() || onSelect(i)}
                // The middle button closes it, as in a browser.
                onAuxClick={(e) => e.button === 1 && onClose(i)}
              >
                {icon && (
                  <span className="tab-icon" aria-hidden>
                    {icon}
                  </span>
                )}
                <span className="tab-title">{title}</span>
              </button>
              <button className="icon-button tab-close" title={tip("Close tab", "closeTab")} aria-label={`Close ${title}`} onClick={() => onClose(i)}>
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <button className="icon-button tab-new" title={tip("New tab", "newTab")} aria-label="New tab" onClick={onNew}>
        <Plus size={16} />
      </button>
    </div>
  );
}
