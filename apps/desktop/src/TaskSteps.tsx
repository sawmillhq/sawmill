// A task's steps, in its view (TaskView.tsx): each with who does it, where
// it stands and what came of it, and its conversations on this device under
// it. A conversation opens beside the task; a new one can start on any
// step, and a step can be said to be done.
import { Check, Circle, MessageSquarePlus, Minus } from "lucide-react";
import { useContext } from "react";
import { type ActivityRow, whoName } from "./activity.ts";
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
  chats,
  agents,
  showing,
  onChat,
  onDone,
}: {
  /** A task of the space at hand. */
  task: TaskSummary;
  /** Its conversations on this device, the newest first. */
  chats: ActivityRow[];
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
}) {
  const space = useContext(SpaceContext)!;
  return (
    <section className="task-steps" aria-label="Steps">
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
                {/* One step: "Mark as done" above is the one way to say so. */}
                {task.steps.length > 1 && state !== "done" && state !== "skipped" && state !== "working" && (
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
