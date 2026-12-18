// "Activity" in Work's sidebar (product-design.md, "The sidebar"): the
// workspace's tasks and the conversations of none as a list, a task's
// conversations folding out under it, with the whole of it in the main pane
// (ActivityView.tsx) and the tasks that are done in a list of their own
// (DoneTasksView.tsx), and the button that starts a new one with whoever
// was talked to last. The logic is in activity.ts.
import { useContext, useState } from "react";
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
 * A conversation's state at a glance: the spinner while it works, a dot
 * while it waits for the person, a tick once it finished, until it's seen.
 */
export function StateSign({ state }: { state: ActivityRow["state"] }) {
  if (state === "working") return <SawSpinner size={12} />;
  if (state === "waiting") return <span className="activity-waiting" aria-hidden />;
  if (state === "finished") return <CircleCheck className="activity-finished" size={13} aria-hidden />;
  if (state === "stuck") return <CircleAlert className="activity-stuck" size={13} aria-hidden />;
  return null;
}

/**
 * "Activity": the workspace's conversations, those that wait for the person
 * first, then those at work, then the last that finished, and under them a
 * row for all of them (ActivityView.tsx). A new chat starts from the
 * button at the top of Work's sidebar. It folds away as a folder does, and
 * then the header has the sign of one that waits or is at work.
 */
export function ActivityList({
  rows,
  agents,
  showing,
  openTask,
  allOpen,
  onOpen,
  onOpenAll,
  done,
}: {
  rows: ActivityRow[];
  agents: AgentSummary[];
  /** The conversation that fills the main pane. */
  showing: string | null;
  /** The task open in the main pane. */
  openTask?: string | null;
  /** The Activity view, with every conversation, is what's open. */
  allOpen: boolean;
  onOpen: (row: ActivityRow) => void;
  onOpenAll: () => void;
  /** "Done tasks", every task that is done: how many, whether it's open, and opening it. */
  done: { count: number; open: boolean; onOpen: () => void };
}) {
  const expanded = activityListOpen.use() === "on";
  const shown = listed(rows);
  // The tasks the person folded out or in, by their row's key. Otherwise a task's conversations are out while the task
  // or one of them is open, so it's clear which of them shows and the others are a click away.
  const [folding, setFolding] = useState<Map<string, boolean>>(new Map());
  const isOpen = (row: ActivityRow) => openTask === row.of?.task.id || !!row.of?.chats.some((chat) => chat.id === showing);
  // A task's row that opens the task (more than one conversation) is on while the task is open, not while its
  // newest conversation is, whose id it has: that conversation's own row under it is.
  const isOn = (row: ActivityRow) =>
    row.of && row.of.chats.length > 1
      ? openTask === row.of.task.id
      : showing === row.id;
  // A function, not a component: a component made in each render would be a new one, and lose the focus.
  /** `onClick`: also done on a click, before opening it (a task's folding). */
  const rowButton = (row: ActivityRow, className: string, onClick?: () => void) => {
    const on = isOn(row);
    const title = row.title || "Untitled";
    const state = stateLabel(row);
    const about = [whoName(agents, row), state || chatWhen(row.answered ?? row.asked)];
    return (
      <button
        className={className + (on ? " selected" : "")}
        title={`${title}\n${about.filter(Boolean).join(" · ")}`}
        aria-label={[title, state].filter(Boolean).join(", ")}
        aria-current={on ? "page" : undefined}
        onClick={() => {
          onClick?.();
          onOpen(row);
        }}
      >
        <span className="tree-icon" aria-hidden>
          <WhoIcon agents={agents} who={row} size={16} />
        </span>
        <span className={"tree-title" + (row.state === "finished" ? " activity-new-answer" : "")}>{title}</span>
        <StateSign state={row.state} />
      </button>
    );
  };
  return (
    <section className="activity" aria-label="Activity">
      <div className="section-header">
        <button className="section-toggle" aria-expanded={expanded} onClick={() => activityListOpen.set(expanded ? "off" : "on")}>
          {(rows.length > 0 || done.count > 0) && (
            <span className="section-chevron" aria-hidden>
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </span>
          )}
          <ActivityIcon className="section-icon" size={16} aria-hidden />
          <span className="section-name">Activity</span>
        </button>
        {!expanded && (
          <span className="activity-signs">
            {(["working", "finished", "stuck", "waiting"] as const).map(
              (state) => rows.some((r) => r.state === state) && <StateSign key={state} state={state} />,
            )}
          </span>
        )}
      </div>
      {expanded && (rows.length > 0 || done.count > 0) && (
        <ul className="tree-level">
          {shown.rows.map((row) => {
            const key = row.id;
            const under = row.of && row.of.chats.length > 1 ? row.of.chats : null;
            const unfolded = !!under && (folding.get(key) ?? isOpen(row));
            const fold = (to = !unfolded) => setFolding((now) => new Map(now).set(key, to));
            return (
              <li key={key}>
                {under ? (
                  <div className={"tree-row" + (isOn(row) ? " selected" : "")}>
                    <button
                      className="disclosure"
                      aria-label={unfolded ? "Hide its conversations" : "Show its conversations"}
                      aria-expanded={unfolded}
                      onClick={() => fold()}
                    >
                      {unfolded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                    {/* As with a page: a click opens the task and shows its conversations; on the open one it shows or hides them. */}
                    {rowButton(row, "row-button", () => fold(isOn(row) ? !unfolded : true))}
                  </div>
                ) : (
                  rowButton(row, "tree-row row-button")
                )}
                {unfolded && under && (
                  <ul className="tree-level activity-under" aria-label={`Conversations of “${row.title || "Untitled"}”`}>
                    {under.map((chat) => (
                      <li key={chat.id}>
                        {rowButton(chat, "tree-row row-button")}
                      </li>
                    ))}
                  </ul>
                )}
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
          {done.count > 0 && (
            <li>
              <button
                className={"tree-row row-button activity-all" + (done.open ? " selected" : "")}
                title="The tasks that are done, in every workspace"
                aria-current={done.open ? "page" : undefined}
                onClick={done.onOpen}
              >
                <span className="tree-title">Done tasks</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
