// What Work's main pane holds under a task's top (TaskTop.tsx) when there
// is no conversation to show: a step without one, with what to do about it
// ("Start", or that it's the person's), or the task's notes, which are its
// agents' to write, so they're only read here.
import { useEffect } from "react";
import { Check, CircleDashed, Minus, UserRound } from "lucide-react";
import type { Reader } from "@sawmill/editor";
import { type ActivityRow, stepChat, stepChats, whoName } from "./activity.ts";
import { WhoIcon } from "./Activity.tsx";
import type { AgentSummary, OnTask, PageSummary, TaskStep, TaskSummary } from "./api.ts";
import { imageUrl } from "./pageAssets.ts";
import { PageBody } from "./PageBody.tsx";
import type { Linkable } from "./pageLinks.tsx";
import { useTaskNotes } from "./taskNotes.ts";
import { startQuestion, stepActions, stepState } from "./taskSteps.ts";
import { useWorkspace } from "./workspace.ts";

interface TaskViewProps {
  /** A task of the workspace at hand. */
  task: TaskSummary;
  /** The step that shows; null: its notes. */
  step: string | null;
  /** Its conversations on this device, the newest first (`taskChats`). */
  chats: ActivityRow[];
  agents: AgentSummary[];
  pages: PageSummary[];
  /** Goes up when files changed on disk: its text is read again. */
  diskVersion: number;
  linkable: Linkable;
  reader: Reader;
  onOpenChat: (chat: ActivityRow) => void;
  onNewChat: (start: { agent: string | null; task: OnTask; ask?: string }) => void;
  onOpenLink: (href: string) => void;
  onError: (message: string) => void;
  /** It's on screen. */
  onLoaded?: () => void;
}

export function TaskView(props: TaskViewProps) {
  const { task, onLoaded } = props;
  useEffect(() => onLoaded?.(), [onLoaded]);
  const index = task.steps.findIndex((s) => s.id === props.step);
  return index < 0 ? <Notes {...props} /> : <Step {...props} index={index} />;
}

function Step({ task, index, chats, agents, pages, onOpenChat, onNewChat }: TaskViewProps & { index: number }) {
  const step = task.steps[index];
  const under = stepChats(task, step.id, chats);
  const { state } = stepState(step, under);
  const can = stepActions(task, index, state, under.length);
  const last = stepChat(under);
  const on = { task: task.id, step: step.id };
  return (
    <div className="empty task-step-empty">
      <span className="choice-icon tint-accent" aria-hidden>
        {state === "done" ? (
          <Check size={20} />
        ) : state === "skipped" ? (
          <Minus size={20} />
        ) : step.agent ? (
          <WhoIcon agents={agents} who={step} size={20} />
        ) : (
          <UserRound size={20} />
        )}
      </span>
      <h2>{step.title || "Untitled"}</h2>
      <p>{last ? "This step has a conversation on this device." : about(step, agents, pages)}</p>
      <div className="row">
        {can.start && (
          <button className="button primary" onClick={() => onNewChat({ agent: step.agent, task: on, ask: startQuestion(step, pages) })}>
            Start
          </button>
        )}
        {last ? (
          <button className="button primary" onClick={() => onOpenChat(last)}>
            Open the conversation
          </button>
        ) : (
          <button className="button" onClick={() => onNewChat({ agent: step.agent, task: on })}>
            New chat on this step
          </button>
        )}
      </div>
    </div>
  );
}

/** What there is to say of a step without a conversation here. */
function about(step: TaskStep, agents: AgentSummary[], pages: PageSummary[]): string {
  if (step.done !== null) return step.agent ? "This step is done. It has no conversation on this device." : "This step is done.";
  if (step.skipped !== null) return "This step was skipped.";
  if (!step.agent) return "This step is yours: mark it done when it is. A chat can help you with it.";
  const skill = pages.find((p) => p.id === step.skill && p.kind === "skill");
  const who = whoName(agents, step);
  return skill ? `${who} does this step, with its skill “${skill.title}”. It hasn't started on this device.` : `${who} does this step. It hasn't started on this device.`;
}

function Notes({ task, diskVersion, linkable, reader, onOpenLink, onError }: TaskViewProps) {
  const { workspace } = useWorkspace();
  const text = useTaskNotes(task.id, diskVersion);
  if (text === null) return null;
  if (!text.trim()) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <CircleDashed size={20} />
        </span>
        <h2>No notes</h2>
        <p>What its agents write about this task shows here.</p>
      </div>
    );
  }
  return (
    <article className="page task-notes" aria-label="Notes">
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
    </article>
  );
}
