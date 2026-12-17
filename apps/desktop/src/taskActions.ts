// What the window does with tasks (tasks-design.md): a skill started
// as one, a step the person says is done, and the whole task marked done
// or opened again.
import type { ActivityRow } from "./activity.ts";
import { type OnTask, type PageSummary, type StepEdit, type TaskSummary, failed, workspaceApi } from "./api.ts";
import { log } from "./devlog.ts";
import { ask } from "./Dialogs.tsx";
import { taskTitle } from "./schedules.ts";

/** Start `skill` of `agent` as a task of its own, by the person: `then` gets the step its conversation works on. */
export function startSkill(workspace: string, agent: string, skill: PageSummary, then: (task: OnTask) => void, setError: (message: string) => void) {
  log("info", "agents", `Running skill ${skill.id} of agent ${agent}`);
  workspaceApi(workspace)
    .tasks.start(agent, skill.id, taskTitle(skill.title), false)
    .then(then, (e) => setError(failed("start the skill", e)));
}

/** The person says the step `on` of a task in `workspace` is done; the workspace is read again after. */
export function markDone(workspace: string, on: OnTask, reload: (workspace: string) => unknown, setError: (message: string) => void) {
  workspaceApi(workspace)
    .tasks.done(on)
    .then(() => reload(workspace), (e) => setError(failed("mark it done", e)));
}

/** What couldn't be done, when a change to a task's steps fails. */
const EDITS: Record<StepEdit["kind"], string> = {
  add: "add the step",
  rename: "rename the step",
  assign: "change who does the step",
  move: "move the step",
  skip: "skip the step",
  reopen: "open the step again",
  remove: "remove the step",
};

/** The person changes the steps of `task` in `workspace`; the workspace is read again after. */
export function editSteps(workspace: string, task: string, change: StepEdit, reload: (workspace: string) => unknown, setError: (message: string) => void) {
  workspaceApi(workspace)
    .tasks.edit(task, change)
    .then(() => reload(workspace), (e) => setError(failed(EDITS[change.kind], e)));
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
 * The person marks `task` of `workspace` done, whatever its steps say: asked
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
  if (ends && !(await ask(`${ends} The steps not done yet are skipped.`, { title: `Mark “${title}” as done?`, okLabel: "Mark as done" }))) return;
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
