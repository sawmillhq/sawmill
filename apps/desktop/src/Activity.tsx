// "Ongoing" in Work's sidebar (product-design.md, "The sidebar"): the
// workspace's work, a row for each task and each chat of none, what's going
// on and what was done last, with everything a click further
// (AllWorkView.tsx). And the pictures and
// signs that say who a task or a conversation is with and where it stands.
// The logic is in activity.ts.
import { useContext } from "react";
import { Activity as ActivityIcon, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Sparkles } from "lucide-react";
import { type ActivityRow, type Who, agentOf, listed, whoName } from "./activity.ts";
import type { AgentSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { SawSpinner } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import { activityListOpen } from "./preferences.ts";
import { WorkspaceContext } from "./workspace.ts";

/** Sawyer's picture, or an agent's of the workspace below `WorkspaceContext`. */
export function WhoIcon({ agents, who, size }: { agents: AgentSummary[]; who: Who; size: number }) {
  const workspace = useContext(WorkspaceContext);
  const agent = agentOf(agents, who);
  return agent && workspace ? (
    <AgentIcon icon={agent.icon} agent={agent.id} workspace={workspace} size={size} />
  ) : (
    <Sparkles className="who-sawyer" size={size} />
  );
}

/** What a row says of its state, for whoever can't see its sign. */
const STATE = { waiting: "waits for you", working: "at work", stuck: "stuck", finished: "finished", done: "" } as const;

/** What a row says of where it stands, in a word or a few. */
export function stateLabel(row: ActivityRow): string {
  if (row.of?.needs === "check") return "needs you: is this done?";
  if (row.of?.needs === "turn") return `your turn: ${row.of.next?.title || "Untitled"}`;
  if (row.of?.needs === "start") return `next: ${row.of.next?.title || "Untitled"}`;
  if (row.of?.needs === "items" && row.of.items > 0) return row.of.items === 1 ? "1 in the Inbox" : `${row.of.items} in the Inbox`;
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

/** The signs of `rows` together, on what stands for all of them. */
export function StateSigns({ rows }: { rows: ActivityRow[] }) {
  return (
    <span className="activity-signs">
      {(["working", "finished", "stuck", "waiting"] as const).map((state) => rows.some((r) => r.state === state) && <StateSign key={state} state={state} />)}
    </span>
  );
}

/**
 * "Ongoing": the workspace's tasks and its chats of none, one row each:
 * those that wait for the person first, then those at work, then the last
 * that were done, and under them "Show all". A click opens the task on its
 * current step, or the chat, both in the main pane. It folds away as a
 * folder does, and then the header has the signs of its rows.
 */
export function OngoingList({
  rows,
  agents,
  open,
  onOpen,
  all,
}: {
  /** The rows of the work, in their order (activity.ts). */
  rows: ActivityRow[];
  agents: AgentSummary[];
  /** The task in the main pane, whichever of its steps shows, or the chat of none. */
  open: string | null;
  onOpen: (row: ActivityRow) => void;
  /** "Show all": whether there's anything, whether it's open, and opening it. */
  all: { any: boolean; open: boolean; onOpen: () => void };
}) {
  const expanded = activityListOpen.use() === "on";
  return (
    <section className="activity" aria-label="Ongoing">
      <div className="section-header">
        <button className="section-toggle" aria-expanded={expanded} onClick={() => activityListOpen.set(expanded ? "off" : "on")}>
          {all.any && (
            <span className="section-chevron" aria-hidden>
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </span>
          )}
          <ActivityIcon className="section-icon" size={16} aria-hidden />
          <span className="section-name">Ongoing</span>
        </button>
        {!expanded && <StateSigns rows={rows} />}
      </div>
      {expanded && all.any && (
        <ul className="tree-level">
          {listed(rows).map((row) => {
            const id = row.of?.task.id ?? row.id;
            const on = open === id;
            const title = row.title || "Untitled";
            const state = stateLabel(row);
            return (
              <li key={id}>
                <button
                  className={"tree-row row-button" + (on ? " selected" : "")}
                  title={`${title}\n${[whoName(agents, row), state || chatWhen(row.answered ?? row.asked)].filter(Boolean).join(" · ")}`}
                  aria-label={[title, state].filter(Boolean).join(", ")}
                  aria-current={on ? "page" : undefined}
                  onClick={() => onOpen(row)}
                >
                  <span className="tree-icon" aria-hidden>
                    <WhoIcon agents={agents} who={row} size={16} />
                  </span>
                  <span className={"tree-title" + (row.state === "finished" ? " activity-new-answer" : "")}>{title}</span>
                  <StateSign state={row.state} />
                </button>
              </li>
            );
          })}
          <li>
            <button
              className={"tree-row row-button activity-all" + (all.open ? " selected" : "")}
              title="Every task and chat, to look through or search"
              aria-current={all.open ? "page" : undefined}
              onClick={all.onOpen}
            >
              <span className="tree-title">Show all</span>
            </button>
          </li>
        </ul>
      )}
    </section>
  );
}
