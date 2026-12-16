// The task at the top of a conversation that works on one
// (tasks-design.md, "In a conversation"). For a task of several steps, a
// line: the task's name, which leads to it, and whether this conversation's
// step is done. A task of one step is this conversation (it opens as it,
// activity.ts), so then all of it is here: where it stands, "Mark as done"
// or "Reopen", what came of it in full, what it has in the Inbox, and all
// its conversations, this one marked, so the list stays the same whichever
// of them is open.
import { Check } from "lucide-react";
import { useContext } from "react";
import { type ActivityRow, taskDone } from "./activity.ts";
import { StateSign } from "./Activity.tsx";
import type { InboxItem, OnTask, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { SpaceContext } from "./space.ts";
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
  /** Something of the task was said to be done, or it was opened again: the space is read again. */
  onChanged: () => void;
  onError: (message: string) => void;
}

export function TaskTop({ on, working, task, row, chats, chat, items, onOpenTask, onOpenChat, onOpenItem, onChanged, onError }: TaskTopProps) {
  const space = useContext(SpaceContext)!;
  if (!task) return null;
  const step = task.steps.find((s) => s.id === on.step);
  const title = task.title || "Untitled";
  if (task.steps.length > 1) {
    return (
      <div className="chat-task small" role="status">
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
              <button className="button chat-task-button" onClick={() => markDone(space, on, onChanged, onError)}>
                Mark done
              </button>
            </>
          )
        )}
      </div>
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
          <button className="button chat-task-button" title="Open this task again" onClick={() => reopenTask(space, task.id, onChanged, onError)}>
            Reopen
          </button>
        ) : (
          !taskDone(task) && (
            <button
              className="button chat-task-button"
              title="Say this task is finished"
              onClick={() => void finishTask(space, task, { items: items.length, chats }, onChanged, onError)}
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
      {chats.length > 1 && (
        <ul className="chat-task-list small" aria-label="Its conversations">
          {chats.map((one) => {
            const on = one.id === chat;
            return (
              <li key={one.id}>
                <button
                  className={"row-button chat-task-row" + (on ? " selected" : "")}
                  aria-current={on ? "true" : undefined}
                  onClick={() => !on && onOpenChat(one)}
                >
                  <StateSign state={one.state} />
                  <span className="chat-task-row-title">{one.title || "Untitled"}</span>
                  <span className="muted">{chatWhen(one.answered ?? one.asked)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
