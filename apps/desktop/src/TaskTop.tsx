// The task at the top of a conversation that works on one
// (tasks-design.md, "In a conversation"). For a task of several steps, a
// line: the task's name, which leads to it, and whether this conversation's
// step is done. A task of one step is this conversation (it opens as it,
// activity.ts), so then all of it is here: where it stands, "Mark as done"
// or "Reopen", what came of it in full, and what it has in the Inbox. Either
// way, where the task has more than one conversation, they're all listed
// under "Conversations", this one marked, so the list stays the same
// whichever of them is open and it's clear which one shows.
import { Check } from "lucide-react";
import { useContext } from "react";
import { type ActivityRow, taskDone } from "./activity.ts";
import { StateSign } from "./Activity.tsx";
import type { InboxItem, OnTask, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { WorkspaceContext } from "./workspace.ts";
import { finishTask, markDone, reopenTask } from "./taskActions.ts";
import { taskStanding } from "./TaskView.tsx";

export interface TaskTopProps {
  on: OnTask;
  /** An answer is being written in this conversation. */
  working: boolean;
  task: TaskSummary | undefined;
  /** The task's row in Activity, while it lists it. */
  row: ActivityRow | undefined;
  /** The task's conversations on this device, the newest first. */
  chats: ActivityRow[];
  /** This conversation. */
  chat: string | null;
  /** The task's open Inbox items. */
  items: InboxItem[];
  onOpenTask: (task: string) => void;
  onOpenChat: (chat: ActivityRow) => void;
  onOpenItem: (item: InboxItem) => void;
  /** Something of the task was said to be done, or it was opened again: the workspace is read again. */
  onChanged: () => void;
  onError: (message: string) => void;
}

export function TaskTop({ on, working, task, row, chats, chat, items, onOpenTask, onOpenChat, onOpenItem, onChanged, onError }: TaskTopProps) {
  const workspace = useContext(WorkspaceContext)!;
  if (!task) return null;
  const step = task.steps.find((s) => s.id === on.step);
  const title = task.title || "Untitled";
  const list = <TaskChats chats={chats} chat={chat} steps={task.steps.length > 1 ? task.steps : null} onOpenChat={onOpenChat} />;
  if (task.steps.length > 1) {
    return (
      <section className="chat-task chat-task-steps" aria-label={`Task “${title}”`}>
        <div className="chat-task-line small" role="status">
          <button className="link chat-task-title" title={step && step.title !== title ? `${title} › ${step.title}` : title} onClick={() => onOpenTask(task.id)}>
            {title}
          </button>
          {step?.done != null ? (
            <span className="chat-task-done">
              <Check size={13} aria-hidden />
              {step.result ? `Done: ${step.result}` : "Done"}
            </span>
          ) : step?.skipped ? (
            <span className="muted">Skipped</span>
          ) : (
            step &&
            !working && (
              <>
                <span className="muted">Not done yet</span>
                <button className="button chat-task-button" onClick={() => markDone(workspace, on, onChanged, onError)}>
                  Mark done
                </button>
              </>
            )
          )}
        </div>
        {list}
      </section>
    );
  }
  const state = row && !taskDone(task) ? row.state : null;
  return (
    <section className="chat-task chat-task-full" aria-label={`Task “${title}”`}>
      <div className="chat-task-head">
        <div className="chat-task-heading">
          <h2 className="chat-task-name">{title}</h2>
          <p className="chat-task-standing muted small" role="status">
            {state && <StateSign state={state} />}
            {taskStanding(task, row)} · started {chatWhen(task.made * 1000)}
          </p>
        </div>
        {task.done !== null ? (
          <button className="button chat-task-button" title="Open this task again" onClick={() => reopenTask(workspace, task.id, onChanged, onError)}>
            Reopen
          </button>
        ) : (
          !taskDone(task) && (
            <button
              className="button chat-task-button"
              title="Say this task is finished"
              onClick={() => void finishTask(workspace, task, { items: items.length, chats }, onChanged, onError)}
            >
              Mark as done
            </button>
          )
        )}
      </div>
      {step?.result && (
        <p className="chat-task-result small">
          <Check size={13} aria-hidden />
          <span>{step.result}</span>
        </p>
      )}
      {items.length > 0 && (
        <ul className="chat-task-list small" aria-label="In the Inbox">
          {items.map((item) => (
            <li key={`${item.agent}\n${item.id}`}>
              <button className="row-button chat-task-row" onClick={() => onOpenItem(item)}>
                <span className="activity-waiting" aria-hidden />
                <span className="chat-task-row-title">{item.title || "Untitled"}</span>
                <span className="muted">In the Inbox</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list}
    </section>
  );
}

/**
 * A task's conversations, when it has more than one: each a row that opens
 * it in this one's place, with this one marked. `steps`: the task's, to
 * name each one's step where there are several.
 */
function TaskChats({
  chats,
  chat,
  steps,
  onOpenChat,
}: {
  chats: ActivityRow[];
  chat: string | null;
  steps: TaskSummary["steps"] | null;
  onOpenChat: (chat: ActivityRow) => void;
}) {
  if (chats.length < 2) return null;
  return (
    <div className="chat-task-chats">
      <h3 className="chat-task-chats-title muted small">{chats.length} conversations in this task</h3>
      <ul className="chat-task-list small" aria-label="Its conversations">
        {chats.map((one) => {
          const on = one.id === chat;
          const step = steps?.find((s) => s.id === one.step)?.title;
          return (
            <li key={one.id}>
              <button
                className={"row-button chat-task-row" + (on ? " selected" : "")}
                aria-current={on ? "true" : undefined}
                title={on ? "The conversation showing" : "Show this conversation in this one's place"}
                onClick={() => !on && onOpenChat(one)}
              >
                <StateSign state={one.state} />
                <span className="chat-task-row-title">{one.title || "Untitled"}</span>
                <span className="muted">{[step, on ? "Showing" : chatWhen(one.answered ?? one.asked)].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
