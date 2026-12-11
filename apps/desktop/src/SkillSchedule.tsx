// A skill's schedule, at the top of its page (docs/agents-design.md,
// "Schedules"): when it starts by itself and on which device, set in a
// menu under it, where another device can take it over. A change is saved
// once it has a day and a time; the window on that device starts it
// (schedules.ts).
import { useEffect, useState } from "react";
import { Clock, Laptop, Trash2 } from "lucide-react";
import { type AgentSummary, failed, spaceApi } from "./api.ts";
import { Popover } from "./Popover.tsx";
import { ScheduleFields } from "./ScheduleFields.tsx";
import { scheduleLabel } from "./schedules.ts";

export function SkillSchedule({
  space,
  here,
  agent,
  skill,
  onChanged,
  onError,
}: {
  space: string;
  /** This device's id (`WorkspaceInfo.deviceId`). */
  here: string;
  agent: AgentSummary;
  skill: string;
  /** The agent's schedules changed: read them again. */
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const schedule = agent.schedules.find((s) => s.skill === skill);
  const [days, setDays] = useState<string[]>(schedule?.days ?? []);
  const [times, setTimes] = useState<string[]>(schedule?.times ?? []);
  const saved = JSON.stringify([schedule?.days ?? [], schedule?.times ?? []]);
  // Changed elsewhere, or saved: shown as it is now.
  useEffect(() => {
    const [d, t] = JSON.parse(saved) as [string[], string[]];
    setDays(d);
    setTimes(t);
  }, [saved]);

  const api = spaceApi(space).agents;
  const act = (what: string, call: () => Promise<void>) =>
    call().then(onChanged, (e) => onError(failed(what, e)));
  const save = (d: string[], t: string[]) => {
    setDays(d);
    setTimes(t);
    if (d.length && t.length && JSON.stringify([d, t]) !== saved) {
      void act("save the schedule", () => api.setSchedule(agent.id, skill, d, t));
    }
  };

  return (
    <section className="page-properties skill-schedule" aria-label="Schedule">
      <div className="page-property">
        <span className="page-property-name skill-schedule-name">
          <Clock size={14} /> Schedule
        </span>
        <Popover
          label="Schedule"
          trigger={(toggleMenu, open) => (
            <button
              className={"skill-schedule-value" + (schedule ? "" : " muted")}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={toggleMenu}
            >
              {schedule ? scheduleLabel(schedule, here) : "Not scheduled"}
            </button>
          )}
        >
          {(close) => (
            <>
              <ScheduleFields days={days} times={times} onChange={save} />
              <p className="db-sort-note muted skill-schedule-note">
                It runs while the app is open on that device. A time missed while it's closed runs once when it opens.
              </p>
              {schedule && <div className="menu-separator" role="separator" />}
              {schedule && schedule.device !== here && (
                <button
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    close();
                    void act("move the schedule to this device", () => api.takeSchedule(agent.id, skill));
                  }}
                >
                  <span className="menu-check">
                    <Laptop size={14} />
                  </span>
                  <span className="menu-label">Run on this device instead</span>
                </button>
              )}
              {schedule && (
                <button
                  role="menuitem"
                  className="menu-item danger"
                  onClick={() => {
                    close();
                    void act("remove the schedule", () => api.setSchedule(agent.id, skill, [], []));
                  }}
                >
                  <span className="menu-check">
                    <Trash2 size={14} />
                  </span>
                  <span className="menu-label">Remove the schedule</span>
                </button>
              )}
            </>
          )}
        </Popover>
      </div>
    </section>
  );
}
