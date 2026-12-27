// The workspace's tasks (src-tauri/src/tasks.rs): pages with steps that gather
// the conversations and Inbox items of one piece of work (tasks-design.md).
import type { Call } from "./api.ts";

/** A step of a task: one job for a person or an agent. */
export interface TaskStep {
  id: string;
  title: string;
  /** The agent that does it; null: a person's. */
  agent: string | null;
  /** The agent's skill it does, by page id. */
  skill: string | null;
  /** When it was said to be done, in seconds since the Unix epoch; null while it's open. */
  done: number | null;
  /** What came of it, in a line. */
  result: string | null;
  /** The pages it made or changed, by id. */
  pages: string[];
  /** When it was skipped, by itself or as its task was marked done; null otherwise. */
  skipped: number | null;
}

/** Who does a step: a person (no agent), or an agent with, if it's one of them, a skill of its own. */
export interface StepWho {
  agent: string | null;
  skill: string | null;
}

/** A change to a task's steps, as the person makes it in the task's view (`StepEdit` in tasks.rs). */
export type StepEdit =
  | ({ kind: "add"; title: string } & StepWho)
  | { kind: "rename"; step: string; title: string }
  | ({ kind: "assign"; step: string } & StepWho)
  /** To place `to` among the other steps, counted from 0. */
  | { kind: "move"; step: string; to: number }
  | { kind: "skip" | "reopen" | "remove"; step: string };

/** A task, as the window lists it. Its id is its page's. */
export interface TaskSummary {
  id: string;
  title: string;
  /** Seconds since the Unix epoch. */
  made: number;
  /** When someone marked it done, whatever its steps said, in seconds since the Unix epoch; null unless someone did. */
  done: number | null;
  /** In their order. */
  steps: TaskStep[];
}

/** The task and step a conversation works on. */
export interface OnTask {
  task: string;
  step: string;
}

export function taskApi(call: Call) {
  return {
    /** Every task, the newest first. */
    list: () => call<TaskSummary[]>("task_list"),
    /** Start skill `skill` of `agent` as the task `title`, by the person or by its schedule: its conversation goes on the step this gives. */
    start: (agent: string, skill: string, title: string, scheduled: boolean) =>
      call<OnTask>("task_start", { agent, skill, title, scheduled }),
    /** The person says the step is done. */
    done: (on: OnTask) => call<void>("task_done", { task: on.task, step: on.step }),
    /** The person changes the task's steps. */
    edit: (task: string, change: StepEdit) => call<void>("task_edit", { task, change }),
    /** The person marks the whole task done: its open steps are skipped, its Inbox items leave the Inbox. */
    finish: (task: string) => call<void>("task_finish", { task }),
    /** The person opens a task marked done again, with its skipped steps. */
    reopen: (task: string) => call<void>("task_reopen", { task }),
  };
}
