// A task in Work's main pane (tasks-design.md, "The task"). It's kept as a
// page, but shown for what it is: what's needed to see where it stands at
// a glance, from the top. Its title with where it stands and "Mark as done"
// (or "Reopen"), its steps (TaskSteps.tsx), which the person adds to and
// changes there, what it has in the Inbox, and what its agents wrote in it,
// only when there's something. Its title and text are read-only: what's in
// them is its agents' to write.
import { useEffect, useState } from "react";
import { type ActivityRow, taskDone } from "./activity.ts";
import { StateSign, WhoIcon, stateLabel } from "./Activity.tsx";
import type { AgentSummary, InboxItem, PageSummary, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import type { Reader } from "@sawmill/editor";
import { imageUrl } from "./pageAssets.ts";
import { PageBody } from "./PageBody.tsx";
import type { Linkable } from "./pageLinks.tsx";
import { useWorkspace } from "./workspace.ts";
import { editSteps, finishTask, markDone, reopenTask } from "./taskActions.ts";
import { TaskSteps } from "./TaskSteps.tsx";

/** Where `task` stands, in a few words: from its row in Activity while it's there. */
export function taskStanding(task: TaskSummary, row: ActivityRow | undefined): string {
  if (taskDone(task)) {
    const skipped = task.steps.filter((s) => s.skipped !== null).length;
    return skipped ? `Done, ${skipped} skipped` : "Done";
  }
  const label = row ? stateLabel(row) : "";
  return label ? label[0].toUpperCase() + label.slice(1) : "Open";
}

export function TaskView({
  task,
  row,
  chats,
  items,
  agents,
  pages,
  showing,
  diskVersion,
  linkable,
  reader,
  onChat,
  onChanged,
  onOpenItem,
  onOpenPage,
  onOpenLink,
  onError,
  onLoaded,
}: {
  /** A task of the workspace at hand. */
  task: TaskSummary;
  /** Its row in Activity, while it lists it. */
  row: ActivityRow | undefined;
  /** Its conversations on this device, the newest first (`taskChats`). */
  chats: ActivityRow[];
  /** Its open Inbox items. */
  items: InboxItem[];
  agents: AgentSummary[];
  /** The workspace's pages: the agents' skills, and what the steps made. */
  pages: PageSummary[];
  /** The conversation beside, if any: its row is marked. */
  showing: string | null;
  /** Goes up when files changed on disk: its text is read again. */
  diskVersion: number;
  linkable: Linkable;
  reader: Reader;
  onChat: Parameters<typeof TaskSteps>[0]["onChat"];
  /** A step or the task was said to be done, or it was opened again: the workspace is read again. */
  onChanged: () => void;
  onOpenItem: (item: InboxItem) => void;
  /** A page a step made, to look at. */
  onOpenPage: (page: string) => void;
  onOpenLink: (href: string) => void;
  onError: (message: string) => void;
  /** It's on screen. */
  onLoaded?: () => void;
}) {
  const api = useWorkspace();
  // What its agents wrote in it; null until it's read.
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    api.readPage(task.id).then(
      (page) => current && setText(page.body),
      () => current && setText(""),
    );
    return () => void (current = false);
  }, [api.workspace, task.id, diskVersion]);
  useEffect(() => onLoaded?.(), [onLoaded]);
  const workspace = api.workspace;
  const done = task.steps.filter((s) => s.done !== null).length;
  const agentsOf = [...new Set(task.steps.map((s) => s.agent).filter((a): a is string => !!a))];
  const state = row && !taskDone(task) ? row.state : null;
  const about = [
    taskStanding(task, row),
    task.steps.length > 1 && !taskDone(task) ? `${done} of ${task.steps.length} done` : null,
    `started ${chatWhen(task.made * 1000)}`,
  ].filter(Boolean);
  return (
    <article className="page task-page">
      <header className="task-header">
        <div className="task-heading">
          <h1 className="page-title">{task.title || "Untitled"}</h1>
          <p className="task-standing muted small" role="status">
            {agentsOf.length === 1 && <WhoIcon agents={agents} who={{ agent: agentsOf[0] }} size={14} />}
            {state && <StateSign state={state} />}
            <span>{about.join(" · ")}</span>
          </p>
        </div>
        {task.done !== null ? (
          <button className="button" title="Open this task again, with the steps that were skipped" onClick={() => reopenTask(workspace, task.id, onChanged, onError)}>
            Reopen
          </button>
        ) : (
          !taskDone(task) && (
            <button className="button" title="Say this task is finished: the steps left are skipped" onClick={() => void finishTask(workspace, task, { items: items.length, chats }, onChanged, onError)}>
              Mark as done
            </button>
          )
        )}
      </header>
      <TaskSteps
        task={task}
        chats={chats}
        agents={agents}
        pages={pages}
        showing={showing}
        onChat={onChat}
        onDone={(on) => markDone(workspace, on, onChanged, onError)}
        onEdit={(change) => editSteps(workspace, task.id, change, onChanged, onError)}
        onOpenPage={onOpenPage}
      />
      {items.length > 0 && (
        <section className="task-section" aria-label="In the Inbox">
          <h2 className="inbox-group">
            In the Inbox <span className="muted">{items.length}</span>
          </h2>
          <ul className="task-step-chats task-items">
            {items.map((item) => (
              <li key={`${item.agent}\n${item.id}`}>
                <button className="row-button task-step-chat" onClick={() => onOpenItem(item)}>
                  <span className="activity-waiting" aria-hidden />
                  <span className="task-step-chat-title">{item.title || "Untitled"}</span>
                  <span className="muted">{item.summary}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!text?.trim() && (
        <section className="task-section" aria-label="Notes">
          <h2 className="inbox-group">Notes</h2>
          <PageBody
            key={text}
            place={{ page: task.id }}
            linkable={linkable}
            onError={onError}
            markdown={text}
            readOnly
            reader={reader}
            onOpenLink={onOpenLink}
            imageSrc={(src) => imageUrl(workspace, task.id, src)}
          />
        </section>
      )}
    </article>
  );
}
