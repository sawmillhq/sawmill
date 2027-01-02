// The workspace's tasks (src-tauri/src/tasks.rs): pages that gather the
// conversations and Inbox items of one piece of work, in one project
// (tasks-design.md). A task's checklist is the to-do items in its page.
import type { Call } from "./api.ts";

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
  /** When someone said it's done, in seconds since the Unix epoch; null until someone did. What's ticked in its page never says so. */
  done: number | null;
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
    /** The person says the task is done: its Inbox items leave the Inbox. */
    finish: (task: string) => call<void>("task_finish", { task }),
    /** The person opens a done task again. */
    reopen: (task: string) => call<void>("task_reopen", { task }),
  };
}
