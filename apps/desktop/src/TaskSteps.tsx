// A task in Work's main pane (tasks-design.md, "The task"): it's a page, so
// PageView shows its title and text, and this shows its steps under the
// title, each with who does it, where it stands and what came of it, and
// its conversations on this device under it. A conversation opens beside
// the task; a new one can start on any step, and a step can be said to be
// done, or the whole task, whatever its steps say (its open steps are then
// skipped), and opened again.
import { Check, Circle, MessageSquarePlus, Minus } from "lucide-react";
import { useContext } from "react";
import { type ActivityRow, taskDone, whoName } from "./activity.ts";
import { StateSign, WhoIcon } from "./Activity.tsx";
import type { AgentSummary, OnTask, TaskStep, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { SpaceContext } from "./space.ts";

/** Where a step stands, from whether it's done and its conversations. */
function stepState(step: TaskStep, chats: ActivityRow[]): { state: ActivityRow["state"] | "open" | "skipped"; text: string } {
  if (step.done !== null) return { state: "done", text: step.result ? `Done: ${step.result}` : "Done" };
  if (step.skipped !== null) return { state: "skipped", text: "Skipped" };
  if (chats.some((c) => c.state === "waiting")) return { state: "waiting", text: "Waits for you" };
  if (chats.some((c) => c.state === "working")) return { state: "working", text: "Working" };
  if (chats[0]?.failed) return { state: "stuck", text: "Stuck" };
  return { state: "open", text: chats.length ? "Not done yet" : "" };
}

export function TaskSteps({
  task,
  rows,
  agents,
  showing,
  onChat,
  onDone,
  onFinish,
  onReopen,
}: {
  /** A task of the space at hand. */
  task: TaskSummary;
  /** Activity's rows: the task's has its conversations on this device. */
  rows: ActivityRow[];
  agents: Record<string, AgentSummary[]>;
  /** The conversation beside, if any: its row is marked. */
  showing: { space: string; chat: string } | null;
  /**
   * The conversation beside, with `chat` one of the task's, or a new one
   * on step `task` with its agent (Sawyer for a person's step).
   */
  onChat: (start: { agent: string | null; chat?: string; task?: OnTask }) => void;
  /** The person says a step is done. */
  onDone: (on: OnTask) => void;
  /** The person marks the whole task done, with its conversations on this device (to stop those at work). */
  onFinish: (chats: ActivityRow[]) => void;
  /** The person opens the task again, which was marked done. */
  onReopen: () => void;
}) {
  const space = useContext(SpaceContext)!;
  const chats = rows.find((r) => r.space === space && r.of?.task.id === task.id)?.of?.chats ?? [];
  const done = task.steps.filter((s) => s.done !== null).length;
  const skipped = task.steps.filter((s) => s.skipped !== null).length;
  const progress = taskDone(task)
    ? skipped ? `Done, ${skipped} skipped` : "Done"
    : `${done} of ${task.steps.length} done`;
  return (
    <section className="task-steps" aria-label="Steps">
      <div className="task-progress">
        <p className="muted small">
          {progress} · started {chatWhen(task.made * 1000)}
        </p>
        {task.done !== null ? (
          <button className="button task-step-button" title="Open this task again, with the steps that were skipped" onClick={onReopen}>
            Reopen
          </button>
        ) : (
          !taskDone(task) && (
            <button className="button task-step-button" title="Say this task is finished: the steps left are skipped" onClick={() => onFinish(chats)}>
              Mark as done
            </button>
          )
        )}
      </div>
      <ul className="task-step-list">
        {task.steps.map((step) => {
          const under = chats.filter((c) => c.step === step.id);
          const { state, text } = stepState(step, under);
          const who = { space, agent: step.agent };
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
                <span className="task-step-title">{step.title || "Untitled"}</span>
                <span className="task-step-who muted">{step.agent ? whoName(agents, who) : "You"}</span>
                <span className="task-step-state muted" title={text}>
                  {text}
                </span>
                {state !== "done" && state !== "skipped" && state !== "working" && (
                  <button className="button task-step-button" onClick={() => onDone({ task: task.id, step: step.id })}>
                    Mark done
                  </button>
                )}
              </div>
              <ul className="task-step-chats" aria-label={`Conversations on “${step.title || "Untitled"}”`}>
                {under.map((chat) => {
                  const on = showing?.space === chat.space && showing.chat === chat.id;
                  return (
                    <li key={chat.id}>
                      <button
                        className={"row-button task-step-chat" + (on ? " selected" : "")}
                        aria-current={on ? "true" : undefined}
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
                <li>
                  <button className="row-button task-step-chat task-step-new muted" onClick={() => onChat({ agent: step.agent, task: { task: task.id, step: step.id } })}>
                    <MessageSquarePlus size={14} aria-hidden />
                    New chat on this step
                  </button>
                </li>
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
