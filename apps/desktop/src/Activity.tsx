// "Activity" in Work's sidebar (product-design.md, "The sidebar"): every
// space's tasks and the conversations of none as a list, a task's
// conversations folding out under it, with the whole of it in the main pane
// (ActivityView.tsx) and the tasks that are done in a list of their own
// (DoneTasksView.tsx), and the button that starts a new one with whoever
// was talked to last. The logic is in activity.ts.
import { useState } from "react";
import { Activity as ActivityIcon, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Sparkles } from "lucide-react";
import { type ActivityRow, type Who, agentOf, chatKey, listed, whoName } from "./activity.ts";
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
const STATE = { waiting: "waits for you", working: "at work", stuck: "stuck", finished: "finished", done: "" } as const;

/** What a row says of where it stands, in a word or a few. */
export function stateLabel(row: ActivityRow): string {
  if (row.of?.needs === "check") return "needs you: is this done?";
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
  openTask,
  allOpen,
  onOpen,
  onOpenAll,
  done,
}: {
  rows: ActivityRow[];
  agents: Agents;
  /** A space's name, to say where a conversation is; undefined with one space. */
  spaceName: (space: string) => string | undefined;
  /** The conversation that fills the main pane. */
  showing: { space: string; chat: string } | null;
  /** The task open in the main pane. */
  openTask?: { space: string; task: string } | null;
  /** The Activity view, with every conversation, is what's open. */
  allOpen: boolean;
  onOpen: (row: ActivityRow) => void;
  onOpenAll: () => void;
  /** "Done tasks", the tasks that are done, which leave this list: how many, whether it's open, and opening it. */
  done: { count: number; open: boolean; onOpen: () => void };
}) {
  const expanded = activityListOpen.use() === "on";
  const shown = listed(rows);
  // The tasks whose conversations are folded out, by their row's key.
  const [unfoldedTasks, setUnfoldedTasks] = useState<Set<string>>(new Set());
  // A task's row that opens the task (more than one conversation) is on while the task is open, not while its
  // newest conversation is, whose id it has: that conversation's own row under it is.
  const isOn = (row: ActivityRow) =>
    row.of && row.of.chats.length > 1
      ? openTask?.space === row.space && openTask.task === row.of.task.id
      : showing?.space === row.space && showing.chat === row.id;
  // A function, not a component: a component made in each render would be a new one, and lose the focus.
  /** `onClick`: also done on a click, before opening it (a task's folding). */
  const rowButton = (row: ActivityRow, className: string, onClick?: () => void) => {
    const on = isOn(row);
    const title = row.title || "Untitled";
    const state = stateLabel(row);
    const about = [whoName(agents, row), spaceName(row.space), state || chatWhen(row.answered ?? row.asked)];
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
      <div className="space-header">
        <button className="space-toggle" aria-expanded={expanded} onClick={() => activityListOpen.set(expanded ? "off" : "on")}>
          {(rows.length > 0 || done.count > 0) && (
            <span className="space-chevron" aria-hidden>
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </span>
          )}
          <ActivityIcon className="section-icon" size={16} aria-hidden />
          <span className="space-name">Activity</span>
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
            const key = chatKey(row);
            const under = row.of && row.of.chats.length > 1 ? row.of.chats : null;
            const unfolded = !!under && unfoldedTasks.has(key);
            const fold = (to = !unfolded) =>
              setUnfoldedTasks((now) => {
                const next = new Set(now);
                if (to) next.add(key);
                else next.delete(key);
                return next;
              });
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
                      <li key={chatKey(chat)}>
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
