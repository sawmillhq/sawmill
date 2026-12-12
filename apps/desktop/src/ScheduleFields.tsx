// The days, times and prompt of a schedule, as they're picked: under a
// skill's schedule on its page (SkillSchedule.tsx) and in "New schedule"
// (NewSchedule.tsx). They only say what changed; where it goes is theirs.
import { Plus, X } from "lucide-react";
import { DAYS, DAY_NAMES, cleanTimes, laterTime, timesLabel } from "./schedules.ts";

export function ScheduleFields({
  days,
  times,
  onChange,
  onTimeEdited,
  onTimeLeft,
}: {
  days: string[];
  /** As they're shown, in the order they were added; `cleanTimes` gives the ones to save. */
  times: string[];
  /** A day picked, or a time added or removed. Days are in the week's order. */
  onChange: (days: string[], times: string[]) => void;
  /** A time being changed in its field. */
  onTimeEdited: (times: string[]) => void;
  /** A time's field was left, after it may have changed. */
  onTimeLeft?: () => void;
}) {
  const toggle = (day: string) => onChange(DAYS.filter((d) => (d === day ? !days.includes(d) : days.includes(d))), times);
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
      {times.map((t, i) => (
        // By place, so a field keeps its focus while its time changes.
        <div key={i} className="skill-schedule-add">
          <input
            className="input"
            type="time"
            aria-label={times.length > 1 ? `Time ${i + 1}` : "Time"}
            value={t}
            onChange={(e) => onTimeEdited(times.map((one, at) => (at === i ? e.target.value : one)))}
            onBlur={onTimeLeft}
          />
          {times.length > 1 && (
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${t ? timesLabel([t]) : "this time"}`}
              title="Remove this time"
              onClick={() => onChange(days, times.filter((_, at) => at !== i))}
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      <button type="button" className="link small skill-schedule-more" onClick={() => onChange(days, [...times, laterTime(times)])}>
        <Plus size={12} /> Add a time
      </button>
      {(!days.length || !cleanTimes(times).length) && (
        <p className="db-sort-note muted skill-schedule-note">{days.length ? "Give it a time." : "Pick at least one day."}</p>
      )}
    </>
  );
}

/** What a scheduled start tells the agent besides doing the skill. */
export function SchedulePrompt({
  prompt,
  onChange,
  onBlur,
}: {
  prompt: string;
  onChange: (prompt: string) => void;
  onBlur?: () => void;
}) {
  return (
    <>
      <div className="db-menu-title">Prompt</div>
      <textarea
        className="input skill-schedule-prompt"
        rows={3}
        aria-label="Prompt sent with each run"
        placeholder="Anything to tell the agent each time, such as what to focus on"
        value={prompt}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
      />
    </>
  );
}
