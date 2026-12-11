import { describe, expect, it } from "vitest";
import type { Place } from "./history.ts";
import { NOTHING_LEFT, chatOnReturn, lastIn, leave, modeOf, pageGoes } from "./modes.ts";

describe("modeOf", () => {
  it("is Library for a page, and for a pane with nothing in it", () => {
    expect(modeOf({ kind: "page", space: "/s", page: "plans" })).toBe("library");
    expect(modeOf(null)).toBe("library");
  });

  it("is Work for the Inbox, a conversation, Activity, an agent and its skills", () => {
    expect(modeOf({ kind: "inbox", item: null })).toBe("work");
    expect(modeOf({ kind: "chat" })).toBe("work");
    expect(modeOf({ kind: "activity" })).toBe("work");
    expect(modeOf({ kind: "agent", space: "/s", agent: "mail" })).toBe("work");
    expect(modeOf({ kind: "page", space: "/s", page: "reply", agent: "mail" })).toBe("work");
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

describe("pageGoes", () => {
  it("opens a page beside what Work holds, and in Library's main pane", () => {
    expect(pageGoes("work", "/s", "/s")).toBe("beside");
    expect(pageGoes("library", "/s", "/s")).toBe("main");
  });

  it("opens a page of another space in Library: the side pane shows the space at hand", () => {
    expect(pageGoes("work", "/other", "/s")).toBe("main");
  });
});

describe("what a mode had when it was left", () => {
  const chat = { space: "/s", chat: "c1" };

  it("remembers where the conversation was, and which it was while it showed", () => {
    expect(leave(NOTHING_LEFT, "side", chat)).toEqual({ chat: "side", showing: chat });
    // Put away, the pane may show another mode's by now: the one seen here last stays.
    expect(leave({ chat: "side", showing: chat }, "off", { space: "/s", chat: "c2" })).toEqual({ chat: "off", showing: chat });
  });

  it("puts the conversation beside again on return, or leaves it put away", () => {
    const page = { kind: "page", space: "/s", page: "p" } as const;
    expect(chatOnReturn(page, { chat: "side", showing: chat })).toBe("side");
    expect(chatOnReturn(page, NOTHING_LEFT)).toBe("off");
    expect(chatOnReturn({ kind: "inbox", item: null }, { chat: "side", showing: null })).toBe("side");
    // It filled the window: back in Library it isn't the main thing.
    expect(chatOnReturn(page, { chat: "main", showing: chat })).toBe("off");
  });

  it("fills the window when Work's place is the conversation", () => {
    expect(chatOnReturn({ kind: "chat" }, NOTHING_LEFT)).toBe("main");
    expect(chatOnReturn({ kind: "chat" }, { chat: "side", showing: null })).toBe("main");
  });
});
