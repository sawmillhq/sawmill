// The workspace's tasks (src-tauri/src/tasks.rs): pages with a checklist that
// gather the conversations and Inbox items of one piece of work, in one
// project (tasks-design.md).
import type { Call } from "./api.ts";

/** A line of a task's checklist: a part of the work, ticked or not. */
export interface TaskItem {
  id: string;
  title: string;
  /** When it was ticked, in seconds since the Unix epoch; null otherwise. */
  done: number | null;
}

/** A change to a task's checklist, as the person makes it in the task's view (`ChecklistEdit` in tasks.rs). */
export type ChecklistEdit =
  | { kind: "add"; title: string }
  | { kind: "rename"; item: string; title: string }
  /** To place `to` among the other items, counted from 0. */
  | { kind: "move"; item: string; to: number }
  | { kind: "tick" | "untick" | "remove"; item: string };

/** How many to-do items a page has, and how many of them are ticked. */
export interface TodoCount {
  ticked: number;
  total: number;
}

/** A task, as the window lists it. Its id is its page's. */
export interface TaskSummary {
  id: string;
  title: string;
  /** Seconds since the Unix epoch. */
  made: number;
  /** The project it's in, by id; null: of no project. */
  project: string | null;
  /** When someone said it's done, in seconds since the Unix epoch; null until someone did. Its checklist never says so. */
  done: number | null;
  /** As it shows: its items need no order. */
  checklist: TaskItem[];
  /** The to-do items in its page's text, counted when it was listed. */
  todos: TodoCount;
}

export function taskApi(call: Call) {
  return {
    /** Every task, the newest first. */
    list: () => call<TaskSummary[]>("task_list"),
    /** Start skill `skill` of `project` as the task `title`, in that project, by the person or by its schedule: the task's id, which its conversation works on. */
    start: (project: string, skill: string, title: string, scheduled: boolean) =>
      call<string>("task_start", { project, skill, title, scheduled }),
    /** The person changes the task's checklist, or ticks an item. */
    edit: (task: string, change: ChecklistEdit) => call<void>("task_edit", { task, change }),
    /** The person says the task is done: its Inbox items leave the Inbox. */
    finish: (task: string) => call<void>("task_finish", { task }),
    /** The person opens a done task again. */
    reopen: (task: string) => call<void>("task_reopen", { task }),
  };
}
