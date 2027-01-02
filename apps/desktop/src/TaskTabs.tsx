// Under a task's header (TaskHead.tsx), what the task has: its chats as
// tabs, the oldest first, "New chat", and its page (tasks-design.md, "The
// task"). A click on a chat shows it in the same place. The page is the
// column beside the chats, which then has "Page" over it; put away, or in
// a window too narrow for both, "Page" is at the end of the tabs.
import { ChevronDown, FileText, Plus } from "lucide-react";
import type { ActivityRow } from "./activity.ts";
import { StateSign } from "./Activity.tsx";
import { Popover } from "./Popover.tsx";

/** How many chats have a tab before the oldest go under "3 more". */
export const TABS = 4;

/**
 * The chats that get a tab, the oldest first, of `chats` (the newest
 * first): the newest `max`, and always the one showing (`chat`); and the
 * `rest`, the oldest first.
 */
export function tabbed(chats: ActivityRow[], chat: string | null, max = TABS): { tabs: ActivityRow[]; rest: ActivityRow[] } {
  const shown = new Set(chats.slice(0, max).map((c) => c.id));
  if (chat && !shown.has(chat) && chats.some((c) => c.id === chat)) {
    shown.delete(chats[max - 1].id);
    shown.add(chat);
  }
  const oldestFirst = [...chats].reverse();
  return { tabs: oldestFirst.filter((c) => shown.has(c.id)), rest: oldestFirst.filter((c) => !shown.has(c.id)) };
}

export interface TaskTabsProps {
  /** The task's conversations on this device, the newest first. */
  chats: ActivityRow[];
  /** The conversation that shows under the tabs; null: a new one, or with `own` none. */
  chat: string | null;
  /** The task's page shows under the tabs, not a conversation. */
  own: boolean;
  /** A page shows beside, under its own "Page" (SidePage.tsx): none here then. */
  pageBeside: boolean;
  /** How many chats get a tab. */
  max?: number;
  onOpenChat: (chat: ActivityRow) => void;
  /** A new conversation in the task, with its project's agent. */
  onNewChat: () => void;
  /** Show the task's page: beside the conversation where there is room, otherwise in its place. */
  onPage: () => void;
}

export function TaskTabs({ chats, chat, own, pageBeside, max, onOpenChat, onNewChat, onPage }: TaskTabsProps) {
  const { tabs, rest } = tabbed(chats, own ? null : chat, max);
  // A new conversation, which starts with its first question.
  const fresh = !own && !chats.some((c) => c.id === chat);
  return (
    <div className="task-tabs" role="tablist" aria-label="The task's chats and its page">
      {rest.length > 0 && (
        <Popover
          label="Its earlier chats"
          trigger={(toggle, expanded) => (
            <button className="task-tab" title="Its earlier chats" aria-haspopup="menu" aria-expanded={expanded} onClick={toggle}>
              {rest.length} more <ChevronDown size={12} aria-hidden />
            </button>
          )}
        >
          {(close) =>
            rest.map((one) => (
              <button
                key={one.id}
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  close();
                  onOpenChat(one);
                }}
              >
                <span className="menu-check">
                  <StateSign state={one.state} />
                </span>
                <span className="menu-label">{one.title || "Untitled"}</span>
              </button>
            ))
          }
        </Popover>
      )}
      {tabs.map((one) => {
        const on = !own && one.id === chat;
        return (
          <button
            key={one.id}
            role="tab"
            aria-selected={on}
            className={"task-tab" + (on ? " selected" : "")}
            title={one.title || "Untitled"}
            onClick={() => !on && onOpenChat(one)}
          >
            <StateSign state={one.state} />
            <span className="task-tab-name">{one.title || "Untitled"}</span>
          </button>
        );
      })}
      {fresh ? (
        <span role="tab" aria-selected className="task-tab selected">
          <span className="task-tab-name">New chat</span>
        </span>
      ) : (
        <button className="task-tab task-tab-new" title="A new chat in this task" onClick={onNewChat}>
          <Plus size={13} aria-hidden /> New chat
        </button>
      )}
      <div className="spacer" />
      {!pageBeside && (
        <button
          role="tab"
          aria-selected={own}
          className={"task-tab task-tab-page" + (own ? " selected" : "")}
          title={own ? "The task's page" : "The task's page: what there is to do, and what was done"}
          onClick={() => !own && onPage()}
        >
          <PageSign /> Page
        </button>
      )}
    </div>
  );
}

/** What stands for the task's page in the tabs. */
export const PageSign = () => <FileText size={13} aria-hidden />;
