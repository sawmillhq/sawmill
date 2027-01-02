// The task at the top of the main pane, the same over each of its
// conversations (tasks-design.md, "The task") and over its page when that
// fills the pane: its name with where it stands and "Mark as done" or
// "Reopen"; "Page", which opens its page beside the conversation; its
// checklist, which anyone ticks and the person changes here; what it has
// in the Inbox; and, when there are more, its conversations, the one
// showing marked. A click on a conversation shows it in the same place,
// never beside. The checklist says what parts are completed and nothing
// else: a tick starts nothing, and the task is done when someone says so.
// How many are ticked counts the to-do items in its page too (`ticked` in
// activity.ts); the checklist here moves into the page with #551.
import { type FormEvent, type ReactNode, useContext, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Ellipsis, MessageSquarePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { type ActivityRow, taskChat, taskDone, ticked } from "./activity.ts";
import { StateSign, stateLabel } from "./Activity.tsx";
import type { ChecklistEdit, InboxItem, TaskItem, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { Popover } from "./Popover.tsx";
import { WorkspaceContext } from "./workspace.ts";
import { editChecklist, finishTask, reopenTask } from "./taskActions.ts";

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
  const [adding, setAdding] = useState(false);
  const done = taskDone(task);
  const title = task.title || "Untitled";
  const edit = (change: ChecklistEdit) => editChecklist(workspace, task.id, change, onChanged, onError);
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
            {!task.checklist.length && !adding && (
              <button className="link" title="The parts of this task, to tick as they're completed" onClick={() => setAdding(true)}>
                Add a checklist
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
      {(task.checklist.length > 0 || adding) && (
        <ul className="task-checklist small" aria-label="Checklist">
          {task.checklist.map((item, index) => (
            <ChecklistItem key={item.id} item={item} index={index} count={task.checklist.length} onEdit={edit} />
          ))}
          <li>
            {adding ? (
              <AddItem onAdd={(name) => edit({ kind: "add", title: name })} onClose={() => setAdding(false)} />
            ) : (
              <button className="row-button chat-task-row task-item-add muted" onClick={() => setAdding(true)}>
                <Plus size={13} aria-hidden />
                <span className="chat-task-row-title">Add an item</span>
              </button>
            )}
          </li>
        </ul>
      )}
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
 * A line of the checklist: its box, which ticks it or takes the tick
 * back; its title, renamed with a double click; and "…" with what else
 * changes it. `index` of `count`: its place, for moving it up or down.
 */
function ChecklistItem({ item, index, count, onEdit }: { item: TaskItem; index: number; count: number; onEdit: (change: ChecklistEdit) => void }) {
  const [renaming, setRenaming] = useState(false);
  const title = item.title || "Untitled";
  const is = item.done !== null;
  const rename = (to: string | null) => {
    setRenaming(false);
    if (to && to !== item.title) onEdit({ kind: "rename", item: item.id, title: to });
  };
  return (
    <li className={"task-item" + (is ? " ticked" : "")}>
      <input
        type="checkbox"
        className="task-item-box"
        aria-label={title}
        title={is ? `Ticked ${chatWhen(item.done! * 1000)}: take the tick back` : "Tick it: this part is completed"}
        checked={is}
        onChange={(e) => onEdit({ kind: e.currentTarget.checked ? "tick" : "untick", item: item.id })}
      />
      {renaming ? (
        <ItemName title={item.title} onDone={rename} />
      ) : (
        <span className="task-item-title" onDoubleClick={() => setRenaming(true)}>
          {title}
        </span>
      )}
      <Popover
        label={`Item “${title}”`}
        trigger={(toggle, expanded) => (
          <button className="icon-button task-item-more" title="More for this item" aria-label={`More for “${title}”`} aria-haspopup="menu" aria-expanded={expanded} onClick={toggle}>
            <Ellipsis size={14} />
          </button>
        )}
      >
        {(close) => (
          <>
            {menuItem(close, <Pencil size={14} />, "Rename", () => setRenaming(true))}
            {index > 0 && menuItem(close, <ArrowUp size={14} />, "Move up", () => onEdit({ kind: "move", item: item.id, to: index - 1 }))}
            {index < count - 1 && menuItem(close, <ArrowDown size={14} />, "Move down", () => onEdit({ kind: "move", item: item.id, to: index + 1 }))}
            <div className="menu-separator" role="separator" />
            {menuItem(close, <Trash2 size={14} />, "Remove", () => onEdit({ kind: "remove", item: item.id }), true)}
          </>
        )}
      </Popover>
    </li>
  );
}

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

/** An item's title while it's renamed: kept on Enter or when focus leaves it, left as it was on Escape. */
function ItemName({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  return (
    <input
      className="input task-item-name"
      aria-label="The item's title"
      defaultValue={title}
      maxLength={80}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => onDone(e.currentTarget.value.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          onDone(null);
        }
      }}
    />
  );
}

/** A new item's title, at the checklist's end. It stays for the next one, until Escape or until it's left empty. */
function AddItem({ onAdd, onClose }: { onAdd: (title: string) => void; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd(title.trim());
    setTitle("");
  };
  return (
    <form className="task-item-form" onSubmit={add}>
      <input
        className="input"
        aria-label="The new item's title"
        placeholder="A part of this task"
        value={title}
        maxLength={80}
        autoFocus
        onChange={(e) => setTitle(e.currentTarget.value)}
        onBlur={() => !title.trim() && onClose()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onClose();
        }}
      />
      <button className="button chat-task-button" type="submit" disabled={!title.trim()}>
        Add
      </button>
    </form>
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
