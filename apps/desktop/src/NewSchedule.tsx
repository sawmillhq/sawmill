// "New schedule", from "Scheduled" in Work's sidebar and its view: any
// agent's skill, in any open space, with the days and times it starts on.
// A new schedule runs on this device; a skill that has one already gets
// its days and times changed, and stays on the device it was on.
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { type AgentSummary, type PageSummary, type WorkspaceInfo, errorText, spaceApi } from "./api.ts";
import { ScheduleFields } from "./ScheduleFields.tsx";
import { scheduleLabel } from "./schedules.ts";

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"];

/** A skill to pick, with its agent and space. */
interface Choice {
  key: string;
  space: string;
  agent: AgentSummary;
  skill: PageSummary;
}

export function NewSchedule({
  spaces,
  agents,
  pages,
  onSaved,
  onClose,
}: {
  /** The open spaces. */
  spaces: WorkspaceInfo[];
  agents: Record<string, AgentSummary[]>;
  pages: Record<string, PageSummary[]>;
  /** A schedule was saved in `space`: its agents are to be read again. */
  onSaved: (space: string) => void;
  onClose: () => void;
}) {
  // Every agent's skills, by agent, in the order the sidebar has them.
  const groups = useMemo(
    () =>
      spaces.flatMap((space) =>
        (agents[space.path] ?? []).map((agent) => ({
          label: spaces.length > 1 ? `${agent.name} · ${space.name}` : agent.name,
          choices: (pages[space.path] ?? [])
            .filter((p) => p.kind === "skill" && p.agent === agent.id)
            .sort((a, b) => (a.title || "Untitled").localeCompare(b.title || "Untitled"))
            .map((skill): Choice => ({ key: `${space.path}\n${agent.id}\n${skill.id}`, space: space.path, agent, skill })),
        })),
      ),
    [spaces, agents, pages],
  );
  const all = groups.flatMap((g) => g.choices);
  const scheduleOf = (c: Choice | undefined) => c?.agent.schedules.find((s) => s.skill === c.skill.id);
  const first = all.find((c) => !scheduleOf(c)) ?? all[0];
  const [key, setKey] = useState(first?.key ?? "");
  const chosen = all.find((c) => c.key === key);
  const had = scheduleOf(chosen);
  const [days, setDays] = useState<string[]>(had?.days ?? WEEKDAYS);
  const [times, setTimes] = useState<string[]>(had?.times ?? ["09:00"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const here = spaces.find((s) => s.path === chosen?.space)?.deviceId ?? "";

  const choose = (next: string) => {
    setKey(next);
    // A skill that has a schedule starts from what it has; after one, another starts afresh.
    const has = scheduleOf(all.find((c) => c.key === next));
    if (has || had) {
      setDays(has?.days ?? WEEKDAYS);
      setTimes(has?.times ?? ["09:00"]);
    }
  };

  const save = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await spaceApi(chosen.space).agents.setSchedule(chosen.agent.id, chosen.skill.id, days, times);
      onSaved(chosen.space);
      onClose();
    } catch (e) {
      setError(`Couldn't save the schedule. ${errorText(e)}`);
      setBusy(false);
    }
  };
  const close = () => !busy && onClose();

  return createPortal(
    <div className="overlay" onMouseDown={close}>
      <div
        className="dialog confirm new-schedule"
        role="dialog"
        aria-label="New schedule"
        tabIndex={-1}
        ref={(el) => el?.focus()}
        onKeyDown={(e) => e.key === "Escape" && close()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2>New schedule</h2>
        {all.length ? (
          <>
            <label className="new-schedule-skill">
              <span className="db-menu-title">Skill</span>
              <span className="new-schedule-picker">
                <select className="input" value={key} disabled={busy} onChange={(e) => choose(e.target.value)}>
                  {groups.map(
                    (g) =>
                      g.choices.length > 0 && (
                        <optgroup key={g.choices[0].key} label={g.label}>
                          {g.choices.map((c) => (
                            <option key={c.key} value={c.key}>
                              {(c.skill.title || "Untitled") + (scheduleOf(c) ? " (scheduled)" : "")}
                            </option>
                          ))}
                        </optgroup>
                      ),
                  )}
                </select>
                <ChevronDown size={14} aria-hidden />
              </span>
            </label>
            <div className="new-schedule-fields">
              <ScheduleFields
                days={days}
                times={times}
                onChange={(d, t) => {
                  setDays(d);
                  setTimes(t);
                }}
              />
            </div>
            <p className="muted small">
              {had
                ? `Already scheduled: ${scheduleLabel(had, here)}. Saving changes its days and times.`
                : "It runs on this device, while the app is open. A time missed while it's closed runs once when it opens."}
            </p>
          </>
        ) : (
          <p className="muted">No agent has a skill yet. Make one with “+” beside an agent in the sidebar.</p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          <button className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {all.length > 0 && (
            <button className="button primary" disabled={busy || !chosen || !days.length || !times.length} onClick={() => void save()}>
              Save
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
