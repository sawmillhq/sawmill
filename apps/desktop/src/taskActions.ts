// What the window does with tasks (tasks-design.md): a skill started
// as one, and the task said to be done or opened again.
import type { ActivityRow } from "./activity.ts";
import { type PageSummary, type TaskSummary, failed, workspaceApi } from "./api.ts";
import { log } from "./devlog.ts";
import { ask } from "./Dialogs.tsx";
import { taskTitle } from "./schedules.ts";

/** Start `skill` of `project` as a task of its own, by the person: `then` gets the task its conversation works on. */
export function startSkill(workspace: string, project: string, skill: PageSummary, then: (task: string) => void, setError: (message: string) => void) {
  log("info", "agents", `Running skill ${skill.id} of project ${project}`);
  workspaceApi(workspace)
    .tasks.start(project, skill.id, taskTitle(skill.title), false)
    .then(then, (e) => setError(failed("start the skill", e)));
}

/** "its 2 Inbox items leave the Inbox, and the conversation at work on it is stopped": what marking a task done ends besides. */
export function whatEnds(items: number, working: number): string | null {
  const parts = [
    items === 1 ? "its Inbox item leaves the Inbox" : items > 1 ? `its ${items} Inbox items leave the Inbox` : null,
    working === 1 ? "the conversation at work on it is stopped" : working > 1 ? `the ${working} conversations at work on it are stopped` : null,
  ].filter(Boolean);
  if (!parts.length) return null;
  const text = parts.join(", and ");
  return text[0].toUpperCase() + text.slice(1) + ".";
}

/**
 * The person marks `task` of `workspace` done, whatever is ticked in its page: asked
 * first when it ends something still open (its `items` in the Inbox, its
 * `chats` at work on this device, which are stopped). The workspace is read
 * again after.
 */
export async function finishTask(
  workspace: string,
  task: TaskSummary,
  open: { items: number; chats: ActivityRow[] },
  reload: (workspace: string) => unknown,
  setError: (message: string) => void,
) {
  const working = open.chats.filter((c) => c.state === "working" || c.state === "waiting");
  const ends = whatEnds(open.items, working.length);
  const title = task.title || "Untitled";
  if (ends && !(await ask(ends, { title: `Mark “${title}” as done?`, okLabel: "Mark as done" }))) return;
  const api = workspaceApi(workspace);
  try {
    await Promise.all(working.map((c) => api.chat.stop(c.id)));
    await api.tasks.finish(task.id);
    log("info", "tasks", `Marked task ${task.id} done`);
  } catch (e) {
    setError(failed("mark the task as done", e));
  }
  await reload(workspace);
}

/** The person opens `task` of `workspace` again, which was marked done. */
export function reopenTask(workspace: string, task: string, reload: (workspace: string) => unknown, setError: (message: string) => void) {
  workspaceApi(workspace)
    .tasks.reopen(task)
    .then(() => reload(workspace), (e) => setError(failed("open the task again", e)));
}
