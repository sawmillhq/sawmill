// A skill's schedule (docs/agents-design.md, "Schedules"): when it starts
// by itself, on which device and with what prompt, set in a menu under
// what it says, where another device can take it over. It's at the top of
// the skill's page, as a property, and with the skill on its project's page
// (ProjectSkills.tsx). A change is saved once it has a day and a time: a time
// or the prompt when its field or the menu is left; the window on that
// device starts it (schedules.ts).
import { useEffect, useRef, useState } from "react";
import { Clock, Laptop, Trash2 } from "lucide-react";
import { type ProjectSummary, failed, workspaceApi } from "./api.ts";
import { Popover } from "./Popover.tsx";
import { ScheduleFields, SchedulePrompt } from "./ScheduleFields.tsx";
import { cleanTimes, scheduleLabel } from "./schedules.ts";

interface ScheduleProps {
  workspace: string;
  /** This device's id (`WorkspaceInfo.deviceId`). */
  here: string;
  project: ProjectSummary;
  skill: string;
  /** The project's schedules changed: read them again. */
  onChanged: () => void;
  onError: (message: string) => void;
}

/** The schedule as a property at the top of the skill's page. */
export function SkillSchedule(props: ScheduleProps) {
  return (
    <section className="page-properties skill-schedule" aria-label="Schedule">
      <div className="page-property">
        <span className="page-property-name skill-schedule-name">
          <Clock size={14} /> Schedule
        </span>
        <ScheduleMenu {...props} />
      </div>
    </section>
  );
}

/** What the schedule says, or "Not scheduled", as a button that opens the menu to set it. */
export function ScheduleMenu({ workspace, here, project, skill, onChanged, onError }: ScheduleProps) {
  const schedule = project.schedules.find((s) => s.skill === skill);
  const [days, setDays] = useState<string[]>(schedule?.days ?? []);
  // Not scheduled yet, it offers 9:00 for when a day is picked.
  const shown = (t: string[] | undefined) => (t?.length ? t : ["09:00"]);
  const [times, setTimes] = useState<string[]>(shown(schedule?.times));
  const [prompt, setPrompt] = useState(schedule?.prompt ?? "");
  const [open, setOpen] = useState(false);
  const saved = JSON.stringify([schedule?.days ?? [], schedule?.times ?? [], schedule?.prompt ?? ""]);
  // What was sent last, so leaving the prompt and then the menu saves once.
  const sent = useRef(saved);
  // Changed elsewhere, or saved: shown as it is now.
  useEffect(() => {
    const [d, t, p] = JSON.parse(saved) as [string[], string[], string];
    setDays(d);
    // The same times stay in the order they were given.
    setTimes((now) => (JSON.stringify(cleanTimes(now)) === JSON.stringify(t) ? now : shown(t)));
    setPrompt(p);
    sent.current = saved;
  }, [saved]);

  const api = workspaceApi(workspace).projects;
  const act = (what: string, call: () => Promise<void>) =>
    call().then(onChanged, (e) => onError(failed(what, e)));
  const save = (d: string[], t: string[], p = prompt) => {
    setDays(d);
    setTimes(t);
    const clean = cleanTimes(t);
    const now = JSON.stringify([d, clean, p.trim()]);
    if (d.length && clean.length && now !== saved && now !== sent.current) {
      sent.current = now;
      void act("save the schedule", () => api.setSchedule(project.id, skill, d, clean, p));
    }
  };

  return (
    <Popover
      label="Schedule"
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Leaving the menu keeps what was typed in a time or the prompt.
        if (!next) save(days, times);
      }}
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
      {() => (
        <>
          <ScheduleFields
            days={days}
            times={times}
            onChange={save}
            onTimeEdited={setTimes}
            onTimeLeft={() => save(days, times)}
          />
          <SchedulePrompt prompt={prompt} onChange={setPrompt} onBlur={() => save(days, times)} />
          <p className="db-sort-note muted skill-schedule-note">
            It runs while the app is open on that device. A time missed while it's closed runs once when it opens.
          </p>
          {schedule && <div className="menu-separator" role="separator" />}
          {schedule && schedule.device !== here && (
            <button
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                void act("move the schedule to this device", () => api.takeSchedule(project.id, skill));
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
                setOpen(false);
                void act("remove the schedule", () => api.setSchedule(project.id, skill, [], []));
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
  );
}
