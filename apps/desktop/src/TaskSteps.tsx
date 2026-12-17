// A task's steps, in its view (TaskView.tsx): each with who does it, where
// it stands and what came of it, and its conversations on this device under
// it. A conversation opens beside the task; a new one can start on any
// step, and "Start" on an agent's step that hasn't started asks it to do
// it. The steps are the person's to change (TaskStepMenus.tsx): add one,
// rename, say who does it, move, skip, say it's done, open again, remove.
// What each step offers is worked out in taskSteps.ts.
import { type FormEvent, useState } from "react";
import { Check, Circle, MessageSquarePlus, Minus, Plus } from "lucide-react";
import { type ActivityRow, whoName } from "./activity.ts";
import { StateSign, WhoIcon } from "./Activity.tsx";
import type { AgentSummary, OnTask, PageSummary, StepEdit, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { StepMenu, StepWho } from "./TaskStepMenus.tsx";
import { chatsByStep, startQuestion, stepActions, stepState } from "./taskSteps.ts";

export function TaskSteps({
  task,
  chats,
  agents,
  pages,
  showing,
  onChat,
  onDone,
  onEdit,
  onOpenPage,
}: {
  /** A task of the workspace at hand. */
  task: TaskSummary;
  /** Its conversations on this device, the newest first. */
  chats: ActivityRow[];
  agents: AgentSummary[];
  /** The workspace's pages: the agents' skills, and what the steps made. */
  pages: PageSummary[];
  /** The conversation beside, if any: its row is marked. */
  showing: string | null;
  /**
   * The conversation beside, with `chat` one of the task's, or a new one
   * on step `task` with its agent (Sawyer for a person's step), asked
   * `ask` right away if that's given.
   */
  onChat: (start: { agent: string | null; chat?: string; task?: OnTask; ask?: string }) => void;
  /** The person says a step is done. */
  onDone: (on: OnTask) => void;
  /** The person changes the steps. */
  onEdit: (change: StepEdit) => void;
  /** A page a step made, to look at. */
  onOpenPage: (page: string) => void;
}) {
  // The step being renamed.
  const [renaming, setRenaming] = useState<string | null>(null);
  // A task marked done is as it was left: "Reopen" comes first.
  const editable = task.done === null;
  const byStep = chatsByStep(chats);
  return (
    <section className="task-steps" aria-label="Steps">
      <ul className="task-step-list">
        {task.steps.map((step, index) => {
          const under = byStep.get(step.id) ?? [];
          const { state, text } = stepState(step, under);
          const can = stepActions(task, index, state, under.length);
          const on = { task: task.id, step: step.id };
          const title = step.title || "Untitled";
          const made = step.pages.flatMap((id) => pages.find((p) => p.id === id) ?? []);
          return (
            <li key={step.id} className={"task-step" + (state === "done" ? " task-step-done" : state === "skipped" ? " task-step-skipped" : "")}>
              <div className="task-step-row">
                <span className="task-step-sign" aria-hidden>
                  {state === "done" ? (
                    <Check size={14} />
                  ) : state === "skipped" ? (
                    <Minus size={14} />
                  ) : state === "open" ? (
                    <Circle size={12} />
                  ) : (
                    <StateSign state={state} />
                  )}
                </span>
                {renaming === step.id ? (
                  <StepName
                    title={step.title}
                    onDone={(to) => {
                      setRenaming(null);
                      if (to && to !== step.title) onEdit({ kind: "rename", step: step.id, title: to });
                    }}
                  />
                ) : (
                  <span className="task-step-title" onDoubleClick={() => editable && setRenaming(step.id)}>
                    {title}
                  </span>
                )}
                {editable ? (
                  <StepWho step={step} agents={agents} pages={pages} onAssign={(who) => onEdit({ kind: "assign", step: step.id, ...who })} />
                ) : (
                  <span className="task-step-who muted">{step.agent ? whoName(agents, step) : "You"}</span>
                )}
                <span className="task-step-state muted" title={text}>
                  {text}
                </span>
                {made.map((page) => (
                  <button key={page.id} className="link task-step-page" title="A page this step made or changed" onClick={() => onOpenPage(page.id)}>
                    {page.title || "Untitled"}
                  </button>
                ))}
                {can.start ? (
                  <button
                    className="button primary task-step-button"
                    title={`Ask ${whoName(agents, step)} to do this step, in a new conversation`}
                    onClick={() => onChat({ agent: step.agent, task: on, ask: startQuestion(step, pages) })}
                  >
                    Start
                  </button>
                ) : (
                  can.done && (
                    <button className="button task-step-button" onClick={() => onDone(on)}>
                      Mark done
                    </button>
                  )
                )}
                {editable && (
                  <StepMenu
                    title={title}
                    can={can}
                    onRename={() => setRenaming(step.id)}
                    onDone={() => onDone(on)}
                    onEdit={(change) => onEdit({ ...change, step: step.id })}
                    index={index}
                  />
                )}
              </div>
              <ul className="task-step-chats" aria-label={`Conversations on “${title}”`}>
                {under.map((chat) => {
                  const shown = showing === chat.id;
                  return (
                    <li key={chat.id}>
                      <button
                        className={"row-button task-step-chat" + (shown ? " selected" : "")}
                        aria-current={shown ? "true" : undefined}
                        onClick={() => onChat({ agent: chat.agent, chat: chat.id })}
                      >
                        <WhoIcon agents={agents} who={chat} size={14} />
                        <span className="task-step-chat-title">{chat.title || "Untitled"}</span>
                        <StateSign state={chat.state} />
                        <span className="muted">{chatWhen(chat.answered ?? chat.asked)}</span>
                      </button>
                    </li>
                  );
                })}
                {/* Before it has started, "Start" is the way in; a person's step has none. */}
                {!can.start && (
                  <li>
                    <button className="row-button task-step-chat task-step-new muted" onClick={() => onChat({ agent: step.agent, task: on })}>
                      <MessageSquarePlus size={14} aria-hidden />
                      New chat on this step
                    </button>
                  </li>
                )}
              </ul>
            </li>
          );
        })}
      </ul>
      {editable && <AddStep onAdd={(title) => onEdit({ kind: "add", title, agent: null, skill: null })} />}
    </section>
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

/** "Add a step", under the steps: a person's at first; who does it is set on its row. */
function AddStep({ onAdd }: { onAdd: (title: string) => void }) {
  const [title, setTitle] = useState("");
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd(title.trim());
    setTitle("");
  };
  return (
    <form className="task-step-add" onSubmit={add}>
      <span className="task-step-sign" aria-hidden>
        <Plus size={14} />
      </span>
      <input
        className="task-step-add-title"
        aria-label="Add a step"
        placeholder="Add a step"
        value={title}
        maxLength={80}
        onChange={(e) => setTitle(e.currentTarget.value)}
      />
      {title.trim() && (
        <button className="button task-step-button" type="submit">
          Add
        </button>
      )}
    </form>
  );
}
