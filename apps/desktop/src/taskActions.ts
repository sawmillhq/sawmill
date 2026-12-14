// What the window does with tasks (tasks-design.md): a skill started
// as one, and a step the person says is done.
import { type OnTask, type PageSummary, failed, spaceApi } from "./api.ts";
import { log } from "./devlog.ts";
import { taskTitle } from "./schedules.ts";

/** Start `skill` of `agent` as a task of its own, by the person: `then` gets the step its conversation works on. */
export function startSkill(space: string, agent: string, skill: PageSummary, then: (task: OnTask) => void, setError: (message: string) => void) {
  log("info", "agents", `Running skill ${skill.id} of agent ${agent}`);
  spaceApi(space)
    .tasks.start(agent, skill.id, taskTitle(skill.title), false)
    .then(then, (e) => setError(failed("start the skill", e)));
}

/** The person says the step `on` of a task in `space` is done; the space is read again after. */
export function markDone(space: string, on: OnTask, reload: (space: string) => unknown, setError: (message: string) => void) {
  spaceApi(space)
    .tasks.done(on)
    .then(() => reload(space), (e) => setError(failed("mark it done", e)));
}
