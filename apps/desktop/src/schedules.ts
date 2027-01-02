// Skills that start by themselves (docs/agents-design.md, "Schedules").
// Each schedule names one device; only there, while the app is open, does
// the window start the skill at its times, as a task with a chat with its
// agent, the way "Run" would. A time missed while the app was closed is caught up once,
// however many passed. What this device last did for each schedule is kept
// in the window's local storage: lost, it starts again from now, and only
// skips a catch-up.

import { useEffect, useRef } from "react";
import { type ProjectSummary, type PageSummary, type Schedule, type WorkspaceInfo, failed, workspaceApi } from "./api.ts";
import { answers } from "./ChatPanel.tsx";
import { newChatId } from "./chat.ts";
import { log } from "./devlog.ts";

/** The days of the week, Monday first, as a schedule names them. */
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "Weekdays", "Every day", "Mondays and Thursdays". */
export function daysLabel(days: string[]): string {
  const has = (list: readonly string[]) => list.length === days.length && list.every((d) => days.includes(d));
  if (has(DAYS)) return "Every day";
  if (has(DAYS.slice(0, 5))) return "Weekdays";
  if (has(DAYS.slice(5))) return "Weekends";
  return listed(DAYS.filter((d) => days.includes(d)).map((d) => `${DAY_NAMES[DAYS.indexOf(d)]}s`));
}

/** "8:00", "8:00 and 16:00". */
export function timesLabel(times: string[]): string {
  return listed(times.map((t) => t.replace(/^0(\d)/, "$1")));
}

/** The times to save of those shown: each once, earliest first, without an empty field. */
export function cleanTimes(times: string[]): string[] {
  return [...new Set(times.filter(Boolean))].sort();
}

/** A time to add after `times`: an hour after the latest, or 9:00 for the first. */
export function laterTime(times: string[]): string {
  const last = cleanTimes(times).at(-1);
  if (!last) return "09:00";
  const hour = Math.min(Number(last.slice(0, 2)) + 1, 23);
  return `${String(hour).padStart(2, "0")}${last.slice(2)}`;
}

function listed(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The device a schedule runs on: "this device", or the other one's name. */
const where = (schedule: Schedule, here: string) => (schedule.device === here ? "this device" : schedule.deviceName || "another device");

/** "Weekdays at 8:00 and 16:00, on this device", or "…, on Anna's Mac mini". */
export function scheduleLabel(schedule: Schedule, here: string): string {
  return `${daysLabel(schedule.days)} at ${timesLabel(schedule.times)}, on ${where(schedule, here)}`;
}

/**
 * The latest of the schedule's times after `after` and up to `now`, both in
 * milliseconds, by this device's clock; null when none came in between.
 */
export function lastDue(schedule: Pick<Schedule, "days" | "times">, after: number, now: number): number | null {
  // Every week has each time: a week back (and a day, for the clock change) is far enough.
  for (let back = 0; back <= 8; back++) {
    const day = new Date(now);
    day.setDate(day.getDate() - back);
    const weekday = DAYS[(day.getDay() + 6) % 7];
    if (!schedule.days.includes(weekday)) continue;
    for (const time of [...schedule.times].reverse()) {
      const [hours, minutes] = time.split(":").map(Number);
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes).getTime();
      if (at <= now) return at > after ? at : null;
    }
  }
  return null;
}

/** The first of the schedule's times after `now`, in milliseconds, by this device's clock. */
export function nextDue(schedule: Pick<Schedule, "days" | "times">, now: number): number | null {
  for (let ahead = 0; ahead <= 8; ahead++) {
    const day = new Date(now);
    day.setDate(day.getDate() + ahead);
    if (!schedule.days.includes(DAYS[(day.getDay() + 6) % 7])) continue;
    for (const time of schedule.times) {
      const [hours, minutes] = time.split(":").map(Number);
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes).getTime();
      if (at > now) return at;
    }
  }
  return null;
}

/** "Today at 16:00", "Tomorrow at 8:00", "Monday at 8:00". */
export function nextLabel(at: number, now: number): string {
  const then = new Date(at);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(then) - midnight(new Date(now))) / 86_400_000);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : DAY_NAMES[(then.getDay() + 6) % 7];
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day} at ${timesLabel([`${pad(then.getHours())}:${pad(then.getMinutes())}`])}`;
}

/** A schedule among every one: its skill and project, and when it runs next. */
export interface ScheduleRow {
  project: ProjectSummary;
  skill: PageSummary;
  schedule: Schedule;
  next: number | null;
}

/** Every schedule of a workspace's `projects` whose skill is still its project's, the next to run first. */
export function allSchedules(projects: ProjectSummary[], pages: PageSummary[], now: number): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  for (const project of projects) {
    for (const schedule of project.schedules) {
      const skill = pages.find((p) => p.id === schedule.skill && p.kind === "skill" && p.project === project.id);
      if (skill) rows.push({ project, skill, schedule, next: nextDue(schedule, now) });
    }
  }
  return rows.sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.skill.title.localeCompare(b.skill.title));
}

/** As many skills as the empty Inbox says start next. */
const UPCOMING = 5;

/** Of `rows` (the next to run first), the first few that start again: what the empty Inbox lists (InboxOverview.tsx). */
export function upcoming(rows: ScheduleRow[], listed = UPCOMING): ScheduleRow[] {
  return rows.filter((row) => row.next !== null).slice(0, listed);
}

/** When and where `row`'s skill starts next: "Today at 16:00, on this device". Null for one that never does. */
export function startsNext(row: ScheduleRow, here: string, now: number): string | null {
  return row.next === null ? null : `${nextLabel(row.next, now)}, on ${where(row.schedule, here)}`;
}

/** What this device last did for a schedule: when it last looked, for which days, times and device. */
export interface Seen {
  at: number;
  when: string;
}

/** A skill whose schedule this device runs, where it is. */
export interface Scheduled {
  workspace: string;
  project: string;
  schedule: Schedule;
}

const key = (s: Scheduled) => `${s.workspace}\n${s.project}\n${s.schedule.skill}`;
const when = (s: Schedule) => JSON.stringify([s.days, s.times, s.device]);

/**
 * Which of `scheduled` (this device's) to start now, and what's seen after.
 * A schedule seen for the first time, or changed since, starts from now: a
 * new one doesn't run at once for a time earlier today. Others start once
 * when one or more of their times passed since they were last seen. Those
 * that aren't this device's any more are forgotten, so taking one back
 * starts from then too.
 */
export function due(scheduled: Scheduled[], seen: Record<string, Seen>, now: number): { start: Scheduled[]; seen: Record<string, Seen> } {
  const next: Record<string, Seen> = {};
  const start: Scheduled[] = [];
  for (const s of scheduled) {
    const before = seen[key(s)];
    next[key(s)] = { at: now, when: when(s.schedule) };
    if (before?.when === when(s.schedule) && lastDue(s.schedule, before.at, now) !== null) start.push(s);
  }
  return { start, seen: next };
}

/** Where `seen` is kept on this device. */
const SEEN = "sawmill.schedules";

function readSeen(): Record<string, Seen> {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "{}") as Record<string, Seen>;
  } catch {
    return {};
  }
}

function writeSeen(seen: Record<string, Seen>) {
  try {
    localStorage.setItem(SEEN, JSON.stringify(seen));
  } catch {
    // Not kept: the next start begins from then, and skips a catch-up.
  }
}

/** The task a skill started at `at` is: "Triage the inbox, Mon 8:00". */
export function taskTitle(skill: string, at = Date.now(), locale?: string): string {
  const then = new Date(at);
  const day = then.toLocaleDateString(locale, { weekday: "short" });
  const time = then.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  return `${skill || "Untitled"}, ${day} ${time}`;
}

/** What "Run" asks the agent, as the chat shows it. */
export function runQuestion(title: string): string {
  return `Do your skill “${title || "Untitled"}” now.`;
}

/** What a scheduled start asks the agent, as the chat shows it: the skill, then the schedule's prompt. */
export function scheduledQuestion(title: string, prompt = ""): string {
  const ask = `Do your skill “${title || "Untitled"}” now, on its schedule.`;
  return prompt.trim() ? `${ask}\n\n${prompt.trim()}` : ask;
}

/** How often the window looks for a time that came. */
const EVERY = 20_000;

/**
 * Start this device's scheduled skills at their times, in every open workspace,
 * while the window is open. A skill whose last scheduled chat is still
 * answering isn't started again. A device that was renamed writes its new
 * name into its schedules, for the others to show.
 */
export function useSchedules(
  workspaces: WorkspaceInfo[],
  projects: Record<string, ProjectSummary[]>,
  pages: Record<string, PageSummary[]>,
  setError: (message: string | null) => void,
) {
  const now = useRef({ workspaces, projects, pages, setError });
  now.current = { workspaces, projects, pages, setError };
  useEffect(() => {
    // The chat each schedule started last, by its key.
    const chats = new Map<string, string>();
    const renamed = new Set<string>();
    const look = () => {
      const { workspaces, projects, pages } = now.current;
      const mine: (Scheduled & { title: string })[] = [];
      for (const workspace of workspaces) {
        for (const project of projects[workspace.path] ?? []) {
          for (const schedule of project.schedules) {
            const skill = pages[workspace.path]?.find((p) => p.id === schedule.skill && p.kind === "skill" && p.project === project.id);
            if (!skill || schedule.device !== workspace.deviceId) continue;
            const found = { workspace: workspace.path, project: project.id, schedule, title: skill.title };
            mine.push(found);
            if (schedule.deviceName !== workspace.device && !renamed.has(key(found))) {
              renamed.add(key(found));
              void workspaceApi(workspace.path).projects.takeSchedule(project.id, schedule.skill).catch(() => {});
            }
          }
        }
      }
      // What's seen of a workspace that's closed, or whose projects and pages aren't read yet, stays.
      const read = new Set(workspaces.filter((s) => projects[s.path] && pages[s.path]).map((s) => s.path));
      const before = readSeen();
      const { start, seen } = due(mine, before, Date.now());
      for (const [k, v] of Object.entries(before)) if (!read.has(k.split("\n")[0])) seen[k] = v;
      writeSeen(seen);
      for (const s of mine.filter((m) => start.includes(m))) {
        const last = chats.get(key(s));
        if (last && answers.in(s.workspace, last)) continue;
        const chat = newChatId();
        chats.set(key(s), chat);
        const api = workspaceApi(s.workspace);
        const question = scheduledQuestion(s.title, s.schedule.prompt);
        log("info", "agents", `Starting skill ${s.schedule.skill} of project ${s.project} on its schedule`);
        // As a task of its own, which its conversation works on.
        void api.tasks.start(s.project, s.schedule.skill, taskTitle(s.title), true).then(
          (task) => {
            const where = { workspace: s.workspace, chat, agent: s.project, task };
            void answers.ask(
              (chat, agent, question, page, onProgress) => api.chat.ask(chat, agent, question, page, onProgress, null, null, null, task),
              where,
              question,
              null,
            );
            answers.name(where, question, api.chat.name);
          },
          (e) => now.current.setError(failed("start a skill on its schedule", e)),
        );
      }
    };
    const stop = answers.onEnded((answered) => {
      if (![...chats.values()].includes(answered.chat)) return;
      const problem = "turn" in answered ? answered.turn.problem : answered.problem;
      if (problem) {
        log("warn", "agents", `A scheduled skill failed: ${problem}`);
        now.current.setError(`A skill didn't run on its schedule. ${problem}`);
      }
    });
    look();
    const timer = window.setInterval(look, EVERY);
    return () => {
      window.clearInterval(timer);
      stop();
    };
  }, []);
}
