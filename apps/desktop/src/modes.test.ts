import { describe, expect, it } from "vitest";
import type { Place } from "./history.ts";
import { lastIn, modeOf } from "./modes.ts";

describe("modeOf", () => {
  it("is Library for a page, and for a pane with nothing in it", () => {
    expect(modeOf("page")).toBe("library");
    expect(modeOf(null)).toBe("library");
  });

  it("is Work for the Inbox, a conversation, Activity and an agent", () => {
    expect(modeOf("inbox")).toBe("work");
    expect(modeOf("chat")).toBe("work");
    expect(modeOf("activity")).toBe("work");
    expect(modeOf("agent")).toBe("work");
  });
});

describe("lastIn", () => {
  const journal: Place = { kind: "page", space: "/s", page: "journal" };
  const script: Place = { kind: "page", space: "/s", page: "script" };
  const inbox: Place = { kind: "inbox", item: null };
  const coach: Place = { kind: "agent", space: "/s", agent: "coach" };
  const all = () => true;

  it("leads to the place of the mode's kind that was visited last", () => {
    const places = [journal, inbox, script, coach, { kind: "chat" } as Place];
    expect(lastIn("library", places, all)).toEqual(script);
    expect(lastIn("work", places, all)).toEqual({ kind: "chat" });
  });

  it("skips a place that is gone", () => {
    const places = [journal, inbox, script, coach];
    expect(lastIn("library", places, (place) => place !== script)).toEqual(journal);
    expect(lastIn("work", places, (place) => place !== coach)).toEqual(inbox);
  });

  it("leads nowhere while the mode wasn't visited", () => {
    expect(lastIn("work", [journal, script], all)).toBeNull();
    expect(lastIn("library", [], all)).toBeNull();
  });
});
