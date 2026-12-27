// A task's steps as a line of dots, as in a wizard, at the top of the task
// (TaskTop.tsx): a check on what's done, a sign on what's at work or waits,
// and the one that shows marked. A click shows another step, before or
// after it.
import { useEffect, useRef } from "react";
import { Check, Minus, Plus } from "lucide-react";
import type { ActivityRow } from "./activity.ts";
import { StateSign } from "./Activity.tsx";
import type { TaskSummary } from "./api.ts";
import { chatsByStep, stepState } from "./taskSteps.ts";

export function TaskDots({
  task,
  chats,
  step,
  now,
  onOpenStep,
  onAdd,
}: {
  task: TaskSummary;
  /** Its conversations on this device, the newest first. */
  chats: ActivityRow[];
  /** The step that shows; null: none (the task's notes do). */
  step: string | null;
  /** The step the task is at, to find the way back to from another. */
  now: string | undefined;
  onOpenStep: (step: string) => void;
  /** "Add", after the last step; none when the steps can't change. */
  onAdd?: () => void;
}) {
  const byStep = chatsByStep(chats);
  // With many steps the line scrolls sideways: the one that shows is in view.
  const line = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = line.current;
    const shown = el?.querySelector<HTMLElement>("[aria-current]")?.parentElement;
    if (el && shown) el.scrollLeft = shown.offsetLeft - (el.clientWidth - shown.offsetWidth) / 2;
  }, [step, task.steps.length]);
  return (
    <ol className="task-dots" aria-label="The task's steps" ref={line}>
      {task.steps.map((one) => {
        const { state, text } = stepState(one, byStep.get(one.id) ?? []);
        const title = one.title || "Untitled";
        const here = one.id === step;
        return (
          <li key={one.id} className={`task-dot-item ${state}` + (one.id === now ? " now" : "")}>
            <button
              className={"task-dot-step" + (here ? " current" : "")}
              aria-current={here ? "step" : undefined}
              aria-label={`${title}: ${text || "Not started"}`}
              title={`${title}: ${text || "Not started"}`}
              onClick={() => onOpenStep(one.id)}
            >
              <span className="task-dot" aria-hidden>
                {state === "done" ? <Check size={12} strokeWidth={3} /> : state === "skipped" ? <Minus size={12} /> : state !== "open" && <StateSign state={state} />}
              </span>
              <span className="task-dot-title">{title}</span>
            </button>
          </li>
        );
      })}
      {onAdd && (
        <li className="task-dot-item add">
          <button className="task-dot-step" title="Add a step at the end" aria-label="Add a step" onClick={onAdd}>
            <span className="task-dot" aria-hidden>
              <Plus size={12} />
            </span>
            <span className="task-dot-title">Add</span>
          </button>
        </li>
      )}
    </ol>
  );
}
