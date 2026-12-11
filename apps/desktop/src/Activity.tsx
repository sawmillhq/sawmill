// "Activity" in Work's sidebar (product-design.md, "The sidebar"): every
// space's conversations as a list, with the whole of it in the main pane
// (ActivityView.tsx), and the button that starts a new one with whoever
// was talked to last. The logic is in activity.ts.
import { Activity as ActivityIcon, ChevronDown, ChevronRight, CircleCheck, Sparkles } from "lucide-react";
import { type ActivityRow, type Who, agentOf, listed, whoName } from "./activity.ts";
import type { AgentSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { SawSpinner } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import { activityListOpen } from "./preferences.ts";

type Agents = Record<string, AgentSummary[]>;

/** Sawyer's picture, or an agent's. */
export function WhoIcon({ agents, who, size }: { agents: Agents; who: Who; size: number }) {
  const agent = agentOf(agents, who);
  return agent ? (
    <AgentIcon icon={agent.icon} agent={agent.id} workspace={who.space} size={size} />
  ) : (
    <Sparkles className="who-sawyer" size={size} />
  );
}

/** What a row says of its state, for whoever can't see its sign. */
const STATE = { waiting: "waits for you", working: "at work", finished: "finished", done: "" } as const;

/**
 * A conversation's state at a glance: the spinner while it works, a dot
 * while it waits for the person, a tick once it finished, until it's seen.
 */
export function StateSign({ state }: { state: ActivityRow["state"] }) {
  if (state === "working") return <SawSpinner size={12} />;
  if (state === "waiting") return <span className="activity-waiting" aria-hidden />;
  if (state === "finished") return <CircleCheck className="activity-finished" size={13} aria-hidden />;
  return null;
}

/**
 * "Activity": every space's conversations, those that wait for the person
 * first, then those at work, then the last that finished, and under them a
 * row for all of them (ActivityView.tsx). A new chat starts from the
 * button at the top of Work's sidebar. It folds away as a space does, and
 * then the header has the sign of one that waits or is at work.
 */
export function ActivityList({
  rows,
  agents,
  spaceName,
  showing,
  allOpen,
  onOpen,
  onOpenAll,
}: {
  rows: ActivityRow[];
  agents: Agents;
  /** A space's name, to say where a conversation is; undefined with one space. */
  spaceName: (space: string) => string | undefined;
  /** The conversation that fills the main pane. */
  showing: { space: string; chat: string } | null;
  /** The Activity view, with every conversation, is what's open. */
  allOpen: boolean;
  onOpen: (row: ActivityRow) => void;
  onOpenAll: () => void;
}) {
  const expanded = activityListOpen.use() === "on";
  const shown = listed(rows);
  return (
    <section className="activity" aria-label="Activity">
      <div className="space-header">
        <button className="space-toggle" aria-expanded={expanded} onClick={() => activityListOpen.set(expanded ? "off" : "on")}>
          {rows.length > 0 && (
            <span className="space-chevron" aria-hidden>
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </span>
          )}
          <ActivityIcon className="section-icon" size={16} aria-hidden />
          <span className="space-name">Activity</span>
        </button>
        {!expanded && (
          <span className="activity-signs">
            {(["working", "finished", "waiting"] as const).map(
              (state) => rows.some((r) => r.state === state) && <StateSign key={state} state={state} />,
            )}
          </span>
        )}
      </div>
      {expanded && rows.length > 0 && (
        <ul className="tree-level">
          {shown.rows.map((row) => {
            const on = showing?.space === row.space && showing.chat === row.id;
            const title = row.title || "Untitled";
            const about = [whoName(agents, row), spaceName(row.space), STATE[row.state] || chatWhen(row.answered ?? row.asked)];
            return (
              <li key={`${row.space}\n${row.id}`}>
                <button
                  className={"tree-row row-button" + (on ? " selected" : "")}
                  title={`${title}\n${about.filter(Boolean).join(" · ")}`}
                  aria-label={[title, STATE[row.state]].filter(Boolean).join(", ")}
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
              className={"tree-row row-button activity-all" + (allOpen ? " selected" : "")}
              title="Every conversation, in every workspace"
              aria-current={allOpen ? "page" : undefined}
              onClick={onOpenAll}
            >
              <span className="tree-title">{shown.more ? `All activity, ${shown.more} more` : "All activity"}</span>
            </button>
          </li>
        </ul>
      )}
    </section>
  );
}
