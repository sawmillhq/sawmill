// Snooze: a task or a chat of no task put away until a time
// (tasks-design.md, "Snoozed"). It leaves its project's list in Work's
// sidebar for "Snoozed" (ProjectWork.tsx) and comes back at its time, or
// sooner: when it waits for the person or is stuck, and when the person
// says something in it. Kept on this device, as what was seen is: putting
// work away is one person's view of it, and a chat is on one device.
import { useEffect, useState } from "react";
import type { WorkEntry } from "./allWork.ts";
import { entryState } from "./projectWork.ts";

/** One piece of work put away: until when, and when that was chosen, in milliseconds. */
export interface Snooze {
  until: number;
  since: number;
}

/** What's put away in every workspace on this device, by `snoozeKey`. */
export type Snoozed = Record<string, Snooze>;

const KEY = "sawmill.snoozed";
const HOUR = 3_600_000;
/** When a day starts for work that was put away until it. */
const MORNING = 9;

/** A piece of work among every workspace's on this device: a task's id, or a chat's. */
export const snoozeKey = (workspace: string, entry: WorkEntry) => `${workspace}\n${entry.task?.id ?? entry.chat!.id}`;

/** The morning `days` after `now`'s day. */
const morning = (now: number, days: number) => {
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, MORNING).getTime();
};

/** The times to choose from at `now`: in a few hours, tomorrow morning, and Monday morning. */
export function snoozeChoices(now: number): { label: string; until: number }[] {
  // The Monday after today, also on a Monday.
  const toMonday = ((8 - new Date(now).getDay()) % 7) || 7;
  return [
    { label: "Snooze for 3 hours", until: now + 3 * HOUR },
    { label: "Snooze until tomorrow", until: morning(now, 1) },
    { label: "Snooze until Monday", until: morning(now, toMonday) },
  ];
}

/** Whether `entry` needs the person now: nothing that does can be put away, or stays away. */
const needsYou = (entry: WorkEntry) => ["waiting", "stuck"].includes(entryState(entry));

/** Whether `entry` can be put away: it isn't done and doesn't need the person. */
export const canSnooze = (entry: WorkEntry) => !entry.done && !needsYou(entry);

/**
 * Whether `entry` is still away at `now`: its time hasn't come, it doesn't
 * need the person, and nothing was asked in it since it was put away.
 */
export function asleep(entry: WorkEntry, snooze: Snooze | undefined, now: number): boolean {
  if (!snooze || snooze.until <= now || !canSnooze(entry)) return false;
  return ((entry.row ?? entry.chat)?.asked ?? 0) <= snooze.since;
}

/**
 * The keys in `snoozed` that are over for `workspace` at `now`: whose time
 * has come, and those of `work` that came back sooner. Once back, it stays:
 * answering what it waited for doesn't put it away again. Work that isn't
 * listed (yet) keeps its snooze until its time.
 */
export function over(snoozed: Snoozed, work: WorkEntry[], workspace: string, now: number): string[] {
  const awake = new Set(work.filter((entry) => !asleep(entry, snoozed[snoozeKey(workspace, entry)], now)).map((entry) => snoozeKey(workspace, entry)));
  return Object.keys(snoozed).filter((key) => snoozed[key].until <= now || awake.has(key));
}

/** When it's back, in a few words: "15:30", "tomorrow, 9:00", "Mon 12 Jan, 9:00". */
export function snoozedUntil(until: number, now = Date.now(), locale?: string): string {
  const then = new Date(until);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(then) - midnight(new Date(now))) / (24 * HOUR));
  const time = then.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  if (days <= 0) return time;
  if (days === 1) return `tomorrow, ${time}`;
  return `${then.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

function read(): Snoozed {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    const valid = ([, s]: [string, unknown]) => !!s && typeof (s as Snooze).until === "number" && typeof (s as Snooze).since === "number";
    return Object.fromEntries(Object.entries(saved).filter(valid)) as Snoozed;
  } catch {
    return {};
  }
}

function keep(snoozed: Snoozed) {
  try {
    localStorage.setItem(KEY, JSON.stringify(snoozed));
  } catch {
    // Not kept: it's back when the window opens again.
  }
}

/**
 * What's put away of `workspace`'s `work`, and putting one away or bringing
 * it back. Draws again when the next one's time comes, and forgets those
 * that are over (`over`).
 */
export function useSnoozed(workspace: string, work: WorkEntry[]) {
  const [snoozed, setSnoozed] = useState(read);
  const [now, setNow] = useState(Date.now);
  const change = (next: Snoozed) => {
    keep(next);
    setSnoozed(next);
    setNow(Date.now());
  };
  const done = over(snoozed, work, workspace, now);
  useEffect(() => {
    if (done.length) change(Object.fromEntries(Object.entries(snoozed).filter(([key]) => !done.includes(key))));
  });
  const next = Math.min(...Object.values(snoozed).map((s) => s.until));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    // A long wait is cut short: a timer can't be set further ahead than some 24 days.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(next - Date.now(), 0) + 50, 24 * HOUR));
    return () => clearTimeout(timer);
  }, [next, now]);
  return {
    /** Those of `work` that are away now, the first back first, each with when that is. */
    away: work
      .map((entry) => ({ entry, until: snoozed[snoozeKey(workspace, entry)]?.until ?? 0 }))
      .filter(({ entry }) => asleep(entry, snoozed[snoozeKey(workspace, entry)], now))
      .sort((a, b) => a.until - b.until),
    now,
    snooze: (entry: WorkEntry, until: number) => change({ ...snoozed, [snoozeKey(workspace, entry)]: { until, since: Date.now() } }),
    wake: (entry: WorkEntry) => change(Object.fromEntries(Object.entries(snoozed).filter(([key]) => key !== snoozeKey(workspace, entry)))),
  };
}
