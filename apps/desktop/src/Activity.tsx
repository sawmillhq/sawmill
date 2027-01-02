// The pictures and signs that say who a task or a conversation is with and
// where it stands: in Work's sidebar (ProjectWork.tsx), under "Done"
// (DoneView.tsx) and on a task. The logic is in activity.ts.
import { useContext } from "react";
import { CircleAlert, CircleCheck, Sparkles } from "lucide-react";
import { type ActivityRow, type Who, agentOf } from "./activity.ts";
import type { ProjectSummary } from "./api.ts";
import { SawSpinner } from "./Graphics.tsx";
import { ProjectIcon } from "./IconPicker.tsx";
import { WorkspaceContext } from "./workspace.ts";

/** Sawyer's picture, or an agent's of the workspace below `WorkspaceContext`. */
export function WhoIcon({ projects, who, size }: { projects: ProjectSummary[]; who: Who; size: number }) {
  const workspace = useContext(WorkspaceContext);
  const agent = agentOf(projects, who);
  return agent && workspace ? (
    <ProjectIcon icon={agent.icon} project={agent.id} workspace={workspace} size={size} />
  ) : (
    <Sparkles className="who-sawyer" size={size} />
  );
}

/** What a row says of its state, for whoever can't see its sign. */
const STATE = { waiting: "waits for you", working: "at work", stuck: "stuck", finished: "finished", idle: "" } as const;

/** What a state is called, for a line that says it; nothing for one where nothing moves. */
export const stateWord = (state: ActivityRow["state"]): string => STATE[state];

/** What a row says of where it stands, in a word or a few. */
export function stateLabel(row: ActivityRow): string {
  if (row.of && row.of.items > 0) return row.of.items === 1 ? "1 in the Inbox" : `${row.of.items} in the Inbox`;
  return STATE[row.state];
}

/**
 * The state of a task or a conversation at a glance: the spinner while it works, a dot
 * while it waits for the person, a tick once it finished, until it's seen.
 */
export function StateSign({ state }: { state: ActivityRow["state"] }) {
  if (state === "working") return <SawSpinner size={12} />;
  if (state === "waiting") return <span className="activity-waiting" aria-hidden />;
  if (state === "finished") return <CircleCheck className="activity-finished" size={13} aria-hidden />;
  if (state === "stuck") return <CircleAlert className="activity-stuck" size={13} aria-hidden />;
  return null;
}

/** The signs of `states` together, on what stands for all of them: a project whose work is folded away, "Show more". */
export function StateSigns({ states }: { states: ActivityRow["state"][] }) {
  return (
    <span className="activity-signs">
      {(["working", "finished", "stuck", "waiting"] as const).map((state) => states.includes(state) && <StateSign key={state} state={state} />)}
    </span>
  );
}
