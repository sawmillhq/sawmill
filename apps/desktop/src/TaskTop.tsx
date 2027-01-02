// The task at the top of the main pane, the same over each of its
// conversations (tasks-design.md, "The task") and over its page when that
// fills the pane: its name with where it stands, how many of the to-do
// items in its page are ticked, and "Mark as done" or "Reopen"; "Page",
// which opens its page beside the conversation; what it has in the Inbox;
// and, when there are more, its conversations, the one showing marked. A
// click on a conversation shows it in the same place, never beside. The
// task is done when someone says so, whatever is ticked.
import { type ReactNode, useContext, useState } from "react";
import { ChevronDown, ChevronUp, Ellipsis, MessageSquarePlus, Trash2 } from "lucide-react";
import { type ActivityRow, taskChat, taskDone, ticked } from "./activity.ts";
import { StateSign, stateLabel } from "./Activity.tsx";
import type { InboxItem, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { Popover } from "./Popover.tsx";
import { WorkspaceContext } from "./workspace.ts";
import { finishTask, reopenTask } from "./taskActions.ts";

/** Where `task` stands, in a few words: from its row (activity.ts) while it has a conversation on this device. */
function taskStanding(task: TaskSummary, row: ActivityRow | undefined): string {
  if (taskDone(task)) return "Done";
  const label = row ? stateLabel(row) : "";
  return label ? label[0].toUpperCase() + label.slice(1) : "Open";
}

export interface TaskTopProps {
  task: TaskSummary;
  /** Its page shows under it, filling the pane, not a conversation. */
  own: boolean;
  /** The task's row, while it has one. */
  row: ActivityRow | undefined;
  /** The task's conversations on this device, the newest first. */
  chats: ActivityRow[];
  /** The conversation that shows; null: a new one, or none. */
  chat: string | null;
  /** The task's open Inbox items. */
  items: InboxItem[];
  /** Its page shows beside its conversation. */
  pageBeside: boolean;
  /** Open its page beside the conversation, or close it there. */
  onPage: () => void;
  onOpenChat: (chat: ActivityRow) => void;
  /** A new conversation in the task, with its project's agent (Sawyer for a task of no project). */
  onNewChat: (start: { agent: string | null; task: string }) => void;
  /** To the Trash. */
  onDeleteChat: (chat: ActivityRow) => void;
  onOpenItem: (item: InboxItem) => void;
  /** Something of the task changed: the workspace is read again. */
  onChanged: () => void;
  onError: (message: string) => void;
}

export function TaskTop(props: TaskTopProps) {
  const { task, own, row, chats, chat, items, onChanged, onError } = props;
  const workspace = useContext(WorkspaceContext)!;
  const done = taskDone(task);
  const title = task.title || "Untitled";
  const showing = chats.find((c) => c.id === chat);
  // From its page, back to the conversation it opens on.
  const back = own ? taskChat(chats) : undefined;

  const about = [taskStanding(task, row), ticked(task), `started ${chatWhen(task.made * 1000)}`].filter(Boolean);
  return (
    <section className="chat-task" aria-label={`Task “${title}”`}>
      <div className="chat-task-head">
        <div className="chat-task-heading">
          {/* Over its page, that has the name, to change there. */}
          {!own && <h2 className="chat-task-name">{title}</h2>}
          <p className="chat-task-standing muted small" role="status">
            {row && !done && <StateSign state={row.state} />}
            <span>{about.join(" · ")}</span>
            {!own && (
              <button
                className="link"
                title={props.pageBeside ? "Close its page" : "Its page, beside the conversation: what there is to do, and what was done"}
                aria-expanded={props.pageBeside}
                onClick={props.onPage}
              >
                {props.pageBeside ? "Close page" : "Page"}
              </button>
            )}
            {back && (
              <button className="link" title="Show its conversation here, in place of its page" onClick={() => props.onOpenChat(back)}>
                Back to conversation
              </button>
            )}
          </p>
        </div>
        {done ? (
          <button className="button chat-task-button" title="Open this task again" onClick={() => reopenTask(workspace, task.id, onChanged, onError)}>
            Reopen
          </button>
        ) : (
          <button
            className="button chat-task-button"
            title="Say this task is finished, whatever is ticked"
            onClick={() => void finishTask(workspace, task, { items: items.length, chats }, onChanged, onError)}
          >
            Mark as done
          </button>
        )}
        <Popover
          label={`Task “${title}”`}
          trigger={(toggle, expanded) => (
            <button className="icon-button" title="More for this task" aria-label={`More for “${title}”`} aria-haspopup="menu" aria-expanded={expanded} onClick={toggle}>
              <Ellipsis size={15} />
            </button>
          )}
        >
          {(close) => (
            <>
              {menuItem(close, <MessageSquarePlus size={14} />, "New chat in this task", () => props.onNewChat({ agent: task.project, task: task.id }))}
              {showing && (showing.state === "idle" || showing.state === "finished") &&
                menuItem(close, <Trash2 size={14} />, "Move this chat to the Trash", () => props.onDeleteChat(showing))}
            </>
          )}
        </Popover>
      </div>
      {items.length > 0 && (
        <ShortList label="In the Inbox">
          {items.map((item) => (
            <li key={`${item.agent}\n${item.id}`}>
              <button className="row-button chat-task-row" title="Open it in the Inbox" onClick={() => props.onOpenItem(item)}>
                <span className="activity-waiting" aria-hidden />
                <span className="chat-task-row-title">{item.title || "Untitled"}</span>
              </button>
            </li>
          ))}
        </ShortList>
      )}
      <TaskChats chats={chats} chat={chat} onOpenChat={props.onOpenChat} />
    </section>
  );
}

/** A line of a menu at the task's top, which closes it. */
const menuItem = (close: () => void, icon: ReactNode, label: string, run: () => void, danger = false) => (
  <button
    role="menuitem"
    className={"menu-item" + (danger ? " danger" : "")}
    onClick={() => {
      close();
      run();
    }}
  >
    <span className="menu-check">{icon}</span>
    <span className="menu-label">{label}</span>
  </button>
);

/**
 * The task's conversations, when there are others than the one showing
 * (`chat`): each a row that opens it in this one's place, with this one
 * marked.
 */
function TaskChats({ chats, chat, onOpenChat }: { chats: ActivityRow[]; chat: string | null; onOpenChat: (chat: ActivityRow) => void }) {
  if (!chats.some((one) => one.id !== chat)) return null;
  return (
    <div className="chat-task-chats">
      <h3 className="chat-task-chats-title muted small">{chats.length === 1 ? "1 conversation in this task" : `${chats.length} conversations in this task`}</h3>
      <ShortList label="Its conversations" openAt={chats.findIndex((one) => one.id === chat)}>
        {chats.map((one) => {
          const on = one.id === chat;
          return (
            <li key={one.id}>
              <button
                className={"row-button chat-task-row" + (on ? " selected" : "")}
                aria-current={on ? "true" : undefined}
                title={on ? "The conversation showing" : "Show this conversation here"}
                onClick={() => !on && onOpenChat(one)}
              >
                <StateSign state={one.state} />
                <span className="chat-task-row-title">{one.title || "Untitled"}</span>
                <span className="muted">{on ? "Showing" : chatWhen(one.answered ?? one.asked)}</span>
              </button>
            </li>
          );
        })}
      </ShortList>
    </div>
  );
}

/** How many rows a list at the top shows before "Show … more": the conversation under it keeps its room. */
const SHORT_LIST = 3;

/**
 * A list at the top of a conversation, its Inbox items or its conversations:
 * the first few rows, then one that shows the rest, which scroll inside it
 * when there are many. `openAt`: a row that has to show, the one marked, so
 * the list starts open when it's past the first few.
 */
function ShortList({ label, openAt = -1, children }: { label: string; openAt?: number; children: ReactNode[] }) {
  // Until it's clicked, it's open where it has to be, also when another conversation shows in this one's place.
  const [chosen, setOpen] = useState<boolean | null>(null);
  const open = chosen ?? openAt >= SHORT_LIST;
  const more = children.length - SHORT_LIST;
  const long = more > 1;
  const shown = long && !open ? children.slice(0, SHORT_LIST) : children;
  return (
    <>
      <ul className={"chat-task-list small" + (long && open ? " open" : "")} aria-label={label}>
        {shown}
      </ul>
      {long && (
        <button className="row-button chat-task-row chat-task-more small muted" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
          <span className="chat-task-row-title">{open ? "Show fewer" : `Show ${more} more`}</span>
        </button>
      )}
    </>
  );
}
