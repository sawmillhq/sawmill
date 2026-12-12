import { describe, expect, it } from "vitest";
import type { AgentSummary, PageSummary, Schedule } from "./api.ts";
import {
  type Scheduled,
  allSchedules,
  cleanTimes,
  daysLabel,
  due,
  laterTime,
  lastDue,
  nextDue,
  nextLabel,
  scheduleLabel,
  scheduledQuestion,
  timesLabel,
} from "./schedules.ts";

// Wednesday 10 December 2025, by this device's clock.
const at = (day: number, hours: number, minutes = 0) => new Date(2025, 11, day, hours, minutes).getTime();
const weekdays = ["mon", "tue", "wed", "thu", "fri"];
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  skill: "triage",
  days: weekdays,
  times: ["08:00", "16:00"],
  device: "mac",
  deviceName: "Anna's Mac mini",
  prompt: "",
  ...over,
});

describe("what a schedule says", () => {
  it("names the days the way people do", () => {
    expect(daysLabel(weekdays)).toBe("Weekdays");
    expect(daysLabel(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])).toBe("Every day");
    expect(daysLabel(["sun", "sat"])).toBe("Weekends");
    expect(daysLabel(["thu", "mon"])).toBe("Mondays and Thursdays");
    expect(daysLabel(["mon", "wed", "fri"])).toBe("Mondays, Wednesdays and Fridays");
  });

  it("gives times without a leading zero", () => {
    expect(timesLabel(["08:00"])).toBe("8:00");
    expect(timesLabel(["08:00", "12:30", "16:00"])).toBe("8:00, 12:30 and 16:00");
  });

  it("says which device runs it", () => {
    expect(scheduleLabel(schedule(), "mac")).toBe("Weekdays at 8:00 and 16:00, on this device");
    expect(scheduleLabel(schedule(), "laptop")).toBe("Weekdays at 8:00 and 16:00, on Anna's Mac mini");
    expect(scheduleLabel(schedule({ deviceName: "" }), "laptop")).toBe("Weekdays at 8:00 and 16:00, on another device");
  });
});

describe("the times as they're picked", () => {
  it("saves each once, earliest first, without an empty field", () => {
    expect(cleanTimes(["16:00", "", "08:00", "16:00"])).toEqual(["08:00", "16:00"]);
  });

  it("offers an hour after the latest for the next", () => {
    expect(laterTime([])).toBe("09:00");
    expect(laterTime(["16:30", "08:00"])).toBe("17:30");
    expect(laterTime(["23:15"])).toBe("23:15");
  });
});

describe("what a scheduled start asks", () => {
  it("sends the schedule's prompt after the skill", () => {
    expect(scheduledQuestion("Triage")).toBe("Do your skill “Triage” now, on its schedule.");
    expect(scheduledQuestion("Triage", "  ")).toBe("Do your skill “Triage” now, on its schedule.");
    expect(scheduledQuestion("Triage", " Only the mail from customers.\n")).toBe(
      "Do your skill “Triage” now, on its schedule.\n\nOnly the mail from customers.",
    );
  });
});

describe("when a schedule is due", () => {
  it("finds the latest time that passed since it was last seen", () => {
    expect(lastDue(schedule(), at(10, 7, 59), at(10, 8, 0))).toBe(at(10, 8));
    expect(lastDue(schedule(), at(10, 8, 0), at(10, 15, 59))).toBeNull();
    expect(lastDue(schedule(), at(10, 9), at(10, 17))).toBe(at(10, 16));
  });

  it("skips the days it doesn't run on", () => {
    // Saturday and Sunday pass; Friday's 16:00 is the last.
    expect(lastDue(schedule(), at(12, 15), at(14, 23))).toBe(at(12, 16));
    expect(lastDue(schedule(), at(12, 17), at(14, 23))).toBeNull();
  });

  it("looks back past a long time away", () => {
    expect(lastDue(schedule({ days: ["mon"] }), at(1, 0), at(10, 12))).toBe(at(8, 16));
  });
});

describe("which schedules start", () => {
  const mine = (over: Partial<Schedule> = {}): Scheduled => ({ space: "/a", agent: "mail", schedule: schedule(over) });

  it("starts nothing for a schedule it sees for the first time", () => {
    const first = due([mine()], {}, at(10, 9));
    expect(first.start).toEqual([]);
    expect(Object.values(first.seen)).toEqual([{ at: at(10, 9), when: expect.any(String) }]);
  });

  it("starts a skill once when one or more of its times passed", () => {
    const { seen } = due([mine()], {}, at(8, 7));
    // Closed all of Monday and Tuesday: four times, one run.
    const back = due([mine()], seen, at(10, 7));
    expect(back.start).toEqual([mine()]);
    expect(due([mine()], back.seen, at(10, 7, 30)).start).toEqual([]);
  });

  it("starts again from now after a change", () => {
    const { seen } = due([mine()], {}, at(10, 7));
    expect(due([mine({ times: ["08:00"] })], seen, at(10, 9)).start).toEqual([]);
    expect(due([mine({ device: "mini" })], seen, at(10, 9)).start).toEqual([]);
  });

  it("forgets schedules that aren't this device's any more", () => {
    const { seen } = due([mine()], {}, at(10, 7));
    expect(due([], seen, at(10, 9)).seen).toEqual({});
  });
});

describe("when a schedule runs next", () => {
  it("finds its next time, past the days it doesn't run on", () => {
    expect(nextDue(schedule(), at(10, 7))).toBe(at(10, 8));
    expect(nextDue(schedule(), at(10, 8))).toBe(at(10, 16));
    // Friday evening: Monday morning.
    expect(nextDue(schedule(), at(12, 17))).toBe(at(15, 8));
  });

  it("says it as a day and a time", () => {
    expect(nextLabel(at(10, 16), at(10, 9))).toBe("Today at 16:00");
    expect(nextLabel(at(11, 8, 5), at(10, 9))).toBe("Tomorrow at 8:05");
    expect(nextLabel(at(15, 8), at(12, 17))).toBe("Monday at 8:00");
  });
});

describe("every schedule", () => {
  const skill = (id: string, title: string, agent: string): PageSummary => ({
    id,
    title,
    parent: null,
    kind: "skill",
    agent,
    database: null,
    position: null,
    icon: null,
  });
  const agent = (id: string, schedules: Schedule[]): AgentSummary => ({ id, name: id, description: "", icon: null, schedules });

  it("lists the next to run first, leaving out skills that aren't their agent's any more", () => {
    const agents = {
      "/a": [agent("mail", [schedule({ skill: "triage" }), schedule({ skill: "moved" })])],
      "/b": [agent("video", [schedule({ skill: "render", times: ["09:00"] })])],
    };
    const pages = {
      "/a": [skill("triage", "Triage", "mail"), skill("moved", "Moved", "video")],
      "/b": [skill("render", "Render", "video")],
    };
    const rows = allSchedules(["/a", "/b"], agents, pages, at(10, 8, 30));
    expect(rows.map((r) => [r.space, r.skill.title, r.next])).toEqual([
      ["/b", "Render", at(10, 9)],
      ["/a", "Triage", at(10, 16)],
    ]);
  });
});
