// The task at the top of the main pane, the same over each of its steps
// (tasks-design.md, "The task"): over a step's conversation, and over a step
// without one or the task's notes (TaskView.tsx). Its name with where it
// stands and "Mark as done" or "Reopen"; its steps as dots (TaskDots.tsx);
// and the step that shows: who does it, what came of it, what it has in the
// Inbox and, when there are more, its conversations, the one showing marked.
// A click on a step or a conversation shows it in the same place, never
// beside. The steps are the person's to change here (TaskStepMenus.tsx).
// A task of one step has no dots: the step is the task.
import { type FormEvent, type ReactNode, useContext, useState } from "react";
import { ArrowRight, Check, ChevronDown, ChevronUp } from "lucide-react";
import { type ActivityRow, currentStep, stepChats, stepOpen, taskDone, whoName } from "./activity.ts";
import { StateSign, stateLabel } from "./Activity.tsx";
import type { AgentSummary, InboxItem, OnTask, PageSummary, StepEdit, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { WorkspaceContext } from "./workspace.ts";
import { editSteps, finishTask, markDone, reopenTask } from "./taskActions.ts";
import { TaskDots } from "./TaskDots.tsx";
import { useTaskNotes } from "./taskNotes.ts";
import { StepMenu, StepWho } from "./TaskStepMenus.tsx";
import { stepActions, stepState } from "./taskSteps.ts";

/** Where `task` stands, in a few words: from its row (activity.ts) while it has a conversation on this device. */
function taskStanding(task: TaskSummary, row: ActivityRow | undefined): string {
  if (taskDone(task)) {
    const skipped = task.steps.filter((s) => s.skipped !== null).length;
    return skipped ? `Done, ${skipped} skipped` : "Done";
  }
  const label = row ? stateLabel(row) : "";
  return label ? label[0].toUpperCase() + label.slice(1) : "Open";
}

export interface TaskTopProps {
  task: TaskSummary;
  /** The step that shows; null: the task's notes do. */
  step: string | null;
  /** The task's row, while it has one. */
  row: ActivityRow | undefined;
  /** The task's conversations on this device, the newest first. */
  chats: ActivityRow[];
  /** The conversation that shows; null: a new one, or none. */
  chat: string | null;
  /** The task's open Inbox items. */
  items: InboxItem[];
  agents: AgentSummary[];
  /** The workspace's pages: the agents' skills, and what the steps made. */
  pages: PageSummary[];
  /** Goes up when files changed on disk. */
  diskVersion: number;
  onOpenStep: (step: string) => void;
  onOpenNotes: () => void;
  onOpenChat: (chat: ActivityRow) => void;
  /** A new conversation on a step, with its agent (Sawyer for a person's), asked `ask` right away if that's given. */
  onNewChat: (start: { agent: string | null; task: OnTask; ask?: string }) => void;
  /** To the Trash. */
  onDeleteChat: (chat: ActivityRow) => void;
  onOpenItem: (item: InboxItem) => void;
  /** A page a step made, to look at. */
  onOpenPage: (page: string) => void;
  /** Something of the task changed: the workspace is read again. */
  onChanged: () => void;
  onError: (message: string) => void;
}

export function TaskTop(props: TaskTopProps) {
  const { task, row, chats, chat, items, agents, pages, onOpenStep, onChanged, onError } = props;
  const workspace = useContext(WorkspaceContext)!;
  const notes = useTaskNotes(task.id, props.diskVersion);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const index = task.steps.findIndex((s) => s.id === props.step);
  const step = index < 0 ? null : task.steps[index];
  const several = task.steps.length > 1;
  const done = taskDone(task);
  // A task marked done is as it was left: "Reopen" comes first.
  const editable = task.done === null;
  const title = task.title || "Untitled";
  const edit = (change: StepEdit) => editSteps(workspace, task.id, change, onChanged, onError);

  const under = step ? stepChats(task, step.id, chats) : [];
  const { state, text } = step ? stepState(step, under) : { state: "open" as const, text: "" };
  const can = step && stepActions(task, index, state, under.length);
  const showing = under.find((c) => c.id === chat);
  const now = done ? undefined : currentStep(task, chats, items)?.id;
  // Another step to go on with, once this one is done.
  const next = task.steps.find((s) => stepOpen(s) && s.id !== step?.id);
  const stepItems = items.filter((i) => i.step === step?.id || !task.steps.some((s) => s.id === i.step));
  const made = step?.pages.flatMap((id) => pages.find((p) => p.id === id) ?? []) ?? [];
  const sayDone = () =>
    step &&
    markDone(workspace, { task: task.id, step: step.id }, () => {
      onChanged();
      if (next) onOpenStep(next.id);
    }, onError);

  const about = [
    taskStanding(task, row),
    several && !done ? `${task.steps.filter((s) => s.done !== null).length} of ${task.steps.length} done` : null,
    `started ${chatWhen(task.made * 1000)}`,
  ].filter(Boolean);
  const rename = (to: string | null) => {
    setRenaming(false);
    if (step && to && to !== step.title) edit({ kind: "rename", step: step.id, title: to });
  };
  const menu = step && can && (
    <StepMenu
      title={step.title || "Untitled"}
      can={can}
      index={index}
      editable={editable}
      onRename={several ? () => setRenaming(true) : undefined}
      onEdit={(change) => edit({ ...change, step: step.id })}
      onNewChat={() => props.onNewChat({ agent: step.agent, task: { task: task.id, step: step.id } })}
      onDeleteChat={showing && (showing.state === "idle" || showing.state === "finished") ? () => props.onDeleteChat(showing) : undefined}
    />
  );
  return (
    <section className="chat-task" aria-label={`Task “${title}”`}>
      <div className="chat-task-head">
        <div className="chat-task-heading">
          <h2 className="chat-task-name">{title}</h2>
          <p className="chat-task-standing muted small" role="status">
            {row && !done && <StateSign state={row.state} />}
            <span>{about.join(" · ")}</span>
            {(!!notes?.trim() || !step) && (
              <button
                className="link"
                aria-pressed={!step}
                title={step ? "What its agents wrote in it" : "Back to its steps"}
                onClick={() => {
                  const back = step ? undefined : currentStep(task, chats, items);
                  if (back) onOpenStep(back.id);
                  else props.onOpenNotes();
                }}
              >
                {step ? "Notes" : "Close notes"}
              </button>
            )}
            {!several && editable && (
              <button className="link" onClick={() => setAdding(!adding)}>
                Add a step
              </button>
            )}
          </p>
        </div>
        {task.done !== null ? (
          <button className="button chat-task-button" title="Open this task again, with the steps that were skipped" onClick={() => reopenTask(workspace, task.id, onChanged, onError)}>
            Reopen
          </button>
        ) : (
          !done && (
            <button
              className="button chat-task-button"
              title={several ? "Say this task is finished: the steps left are skipped" : "Say this task is finished"}
              onClick={() => void finishTask(workspace, task, { items: items.length, chats }, onChanged, onError)}
            >
              Mark as done
            </button>
          )
        )}
        {!several && menu}
      </div>
      {several && <TaskDots task={task} chats={chats} step={step?.id ?? null} now={now} onOpenStep={onOpenStep} onAdd={editable ? () => setAdding(!adding) : undefined} />}
      {adding && editable && (
        <AddStep
          onAdd={(name) => edit({ kind: "add", title: name, agent: null, skill: null })}
          onClose={() => setAdding(false)}
        />
      )}
      {step && can && several && (
        <div className="task-step-row small">
          {renaming ? (
            <StepName key={step.id} title={step.title} onDone={rename} />
          ) : (
            <span className="task-step-title" onDoubleClick={() => editable && setRenaming(true)}>
              {step.title || "Untitled"}
            </span>
          )}
          {editable ? (
            <StepWho step={step} agents={agents} pages={pages} onAssign={(who) => edit({ kind: "assign", step: step.id, ...who })} />
          ) : (
            <span className="task-step-who muted">{step.agent ? whoName(agents, step) : "You"}</span>
          )}
          <span className="task-step-state muted">{state === "done" ? "Done" : text}</span>
          {can.done ? (
            <button className="button chat-task-button" onClick={sayDone}>
              Mark done
            </button>
          ) : (
            can.reopen &&
            next && (
              <button className="button chat-task-button task-step-next" title={`Go to “${next.title || "Untitled"}”`} onClick={() => onOpenStep(next.id)}>
                <span>Next: {next.title || "Untitled"}</span>
                <ArrowRight size={13} aria-hidden />
              </button>
            )
          )}
          {menu}
        </div>
      )}
      {step?.result && (
        <p className="chat-task-result small">
          <Check size={13} aria-hidden />
          <span>{step.result}</span>
        </p>
      )}
      {made.length > 0 && (
        <p className="task-step-pages small">
          {made.map((page) => (
            <button key={page.id} className="link" title="A page this step made or changed" onClick={() => props.onOpenPage(page.id)}>
              {page.title || "Untitled"}
            </button>
          ))}
        </p>
      )}
      {step && stepItems.length > 0 && (
        <ShortList key={`items ${step.id}`} label="In the Inbox">
          {stepItems.map((item) => (
            <li key={`${item.agent}\n${item.id}`}>
              <button className="row-button chat-task-row" title="Open it in the Inbox" onClick={() => props.onOpenItem(item)}>
                <span className="activity-waiting" aria-hidden />
                <span className="chat-task-row-title">{item.title || "Untitled"}</span>
              </button>
            </li>
          ))}
        </ShortList>
      )}
      {step && <StepChats key={step.id} chats={under} chat={chat} several={several} onOpenChat={props.onOpenChat} />}
    </section>
  );
}

/**
 * The conversations on the step that shows, when there are others than the
 * one showing (`chat`): each a row that opens it in this one's place, with
 * this one marked.
 */
function StepChats({ chats, chat, several, onOpenChat }: { chats: ActivityRow[]; chat: string | null; several: boolean; onOpenChat: (chat: ActivityRow) => void }) {
  if (!chats.some((one) => one.id !== chat)) return null;
  const on = several ? "on this step" : "in this task";
  return (
    <div className="chat-task-chats">
      <h3 className="chat-task-chats-title muted small">{chats.length === 1 ? `1 conversation ${on}` : `${chats.length} conversations ${on}`}</h3>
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

/** A step's title while it's renamed: kept on Enter or when focus leaves it, left as it was on Escape. */
function StepName({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  return (
    <input
      className="input task-step-name"
      aria-label="The step's title"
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

/** A new step's title, after "Add a step": a person's at first; who does it is set on the step. It stays for the next one, until Escape. */
function AddStep({ onAdd, onClose }: { onAdd: (title: string) => void; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd(title.trim());
    setTitle("");
  };
  return (
    <form className="task-step-add" onSubmit={add}>
      <input
        className="input"
        aria-label="The new step's title"
        placeholder="What's the next step?"
        value={title}
        maxLength={80}
        autoFocus
        onChange={(e) => setTitle(e.currentTarget.value)}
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
