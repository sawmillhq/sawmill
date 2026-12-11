// The days and times of a schedule, as they're picked: under a skill's
// schedule on its page (SkillSchedule.tsx) and in "New schedule"
// (NewSchedule.tsx). It only says what changed; where it goes is theirs.
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { DAYS, DAY_NAMES, timesLabel } from "./schedules.ts";

export function ScheduleFields({
  days,
  times,
  onChange,
}: {
  days: string[];
  times: string[];
  /** Days in the week's order, times earliest first. */
  onChange: (days: string[], times: string[]) => void;
}) {
  const [time, setTime] = useState("09:00");
  const toggle = (day: string) => onChange(DAYS.filter((d) => (d === day ? !days.includes(d) : days.includes(d))), times);
  const addTime = () => {
    if (time && !times.includes(time)) onChange(days, [...times, time].sort());
  };
  return (
    <>
      <div className="db-menu-title">Days</div>
      <div className="skill-schedule-days">
        {DAYS.map((day, i) => (
          <button
            key={day}
            type="button"
            className="skill-schedule-day"
            aria-pressed={days.includes(day)}
            aria-label={DAY_NAMES[i]}
            title={DAY_NAMES[i]}
            onClick={() => toggle(day)}
          >
            {DAY_NAMES[i][0]}
          </button>
        ))}
      </div>
      <div className="db-menu-title">Times</div>
      {times.length > 0 && (
        <div className="db-choices">
          {times.map((t) => (
            <span key={t} className="db-pill skill-schedule-time">
              {timesLabel([t])}
              <button
                type="button"
                className="db-pill-remove"
                aria-label={`Remove ${timesLabel([t])}`}
                onClick={() => onChange(days, times.filter((one) => one !== t))}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="skill-schedule-add">
        <input
          className="input"
          type="time"
          aria-label="Time to add"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addTime();
            }
          }}
        />
        <button type="button" className="icon-button" aria-label="Add this time" title="Add this time" onClick={addTime}>
          <Plus size={14} />
        </button>
      </div>
      {(!days.length || !times.length) && <p className="db-sort-note muted skill-schedule-note">Pick a day and add a time.</p>}
    </>
  );
}
