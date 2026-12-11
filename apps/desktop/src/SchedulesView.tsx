// "Scheduled" in the main pane, from Work's sidebar: every skill that
// starts by itself, in every open space, the next to run first (schedules.ts).
// One opens its skill's page, where its days and times are changed; from
// here it can also move to this device or be removed, and "New schedule"
// gives any agent's skill one (NewSchedule.tsx).
import { CalendarClock, Laptop, Plus, Trash2 } from "lucide-react";
import { type AgentSummary, type PageSummary, type WorkspaceInfo, failed, spaceApi } from "./api.ts";
import { AgentIcon } from "./IconPicker.tsx";
import { useKeptPlace } from "./pageScroll.ts";
import { type ScheduleRow, allSchedules, nextLabel, scheduleLabel } from "./schedules.ts";

export function SchedulesView({
  spaces,
  agents,
  pages,
  onOpen,
  onNew,
  onChanged,
  onError,
}: {
  /** The open spaces: each row says which it's in when there are several. */
  spaces: WorkspaceInfo[];
  agents: Record<string, AgentSummary[]>;
  pages: Record<string, PageSummary[]>;
  /** Open a skill's page. */
  onOpen: (space: string, skill: string) => void;
  onNew: () => void;
  /** A schedule in `space` changed: its agents are to be read again. */
  onChanged: (space: string) => void;
  onError: (message: string) => void;
}) {
  const now = Date.now();
  const rows = allSchedules(spaces.map((s) => s.path), agents, pages, now);
  const act = (row: ScheduleRow, what: string, call: () => Promise<void>) =>
    call().then(() => onChanged(row.space), (e) => onError(failed(what, e)));
  const onTake = (row: ScheduleRow) =>
    void act(row, "move the schedule to this device", () => spaceApi(row.space).agents.takeSchedule(row.agent.id, row.skill.id));
  const onRemove = (row: ScheduleRow) =>
    void act(row, "remove the schedule", () => spaceApi(row.space).agents.setSchedule(row.agent.id, row.skill.id, [], []));
  useKeptPlace("schedules");
  const newButton = (primary: boolean) => (
    <button className={primary ? "button primary" : "button"} onClick={onNew}>
      <Plus size={14} aria-hidden /> New schedule
    </button>
  );
  if (!rows.length) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <CalendarClock size={20} />
        </span>
        <h2>Nothing is scheduled</h2>
        <p>Give an agent's skill days and times, and it starts by itself on this device while the app is open.</p>
        {newButton(true)}
      </div>
    );
  }
  const space = (path: string) => spaces.find((s) => s.path === path);
  return (
    <article className="page activity-page">
      <header className="page-header schedules-header">
        <h1 className="page-title">Scheduled</h1>
        {newButton(false)}
      </header>
      <ul className="chat-list">
        {rows.map((row) => {
          const here = space(row.space)?.deviceId ?? "";
          const title = row.skill.title || "Untitled";
          const where = spaces.length > 1 ? space(row.space)?.name : undefined;
          return (
            <li key={`${row.space}\n${row.agent.id}\n${row.skill.id}`} className="chat-list-item">
              <button className="chat-list-open" onClick={() => onOpen(row.space, row.skill.id)}>
                <span className="chat-list-icon" aria-hidden>
                  <AgentIcon icon={row.agent.icon} workspace={row.space} agent={row.agent.id} size={16} />
                </span>
                <span className="chat-list-text">
                  <span className="chat-list-title">{title}</span>
                  <span className="chat-list-line muted small">
                    {[row.agent.name, where, scheduleLabel(row.schedule, here)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {row.next !== null && <span className="schedules-next muted small">{nextLabel(row.next, now)}</span>}
              </button>
              {row.schedule.device !== here && (
                <button
                  className="icon-button"
                  title="Run on this device instead"
                  aria-label={`Run “${title}” on this device instead`}
                  onClick={() => onTake(row)}
                >
                  <Laptop size={14} />
                </button>
              )}
              <button
                className="icon-button danger"
                title="Remove the schedule"
                aria-label={`Remove the schedule of “${title}”`}
                onClick={() => onRemove(row)}
              >
                <Trash2 size={14} />
              </button>
            </li>
          );
        })}
      </ul>
    </article>
  );
}
