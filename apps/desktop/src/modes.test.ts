import { describe, expect, it } from "vitest";
import { NOTHING_LEFT, browsingAfter, chatOnReturn, leave, modeOf, pageGoes } from "./modes.ts";

describe("modeOf", () => {
  it("is Library for a page, and for a pane with nothing in it", () => {
    expect(modeOf({ kind: "page", page: "plans" })).toBe("library");
    expect(modeOf(null)).toBe("library");
  });

  it("is Work for the Inbox, a conversation, Activity, a task, a project and its skills", () => {
    expect(modeOf({ kind: "page", page: "ep42", task: true })).toBe("work");
    expect(modeOf({ kind: "inbox", item: null })).toBe("work");
    expect(modeOf({ kind: "chat" })).toBe("work");
    expect(modeOf({ kind: "done" })).toBe("work");
    expect(modeOf({ kind: "project", project: "mail" })).toBe("work");
    expect(modeOf({ kind: "page", page: "reply", project: "mail" })).toBe("work");
  });
});

describe("pageGoes", () => {
  it("opens a page beside what Work holds, and in Library's main pane", () => {
    expect(pageGoes("work")).toBe("beside");
    expect(pageGoes("library")).toBe("main");
  });
});

describe("what a mode had when it was left", () => {
  const chat = "c1";

  it("remembers where the conversation was, and which it was while it showed", () => {
    expect(leave(NOTHING_LEFT, "side", chat)).toEqual({ chat: "side", showing: chat });
    // Put away, the pane may show another mode's by now: the one seen here last stays.
    expect(leave({ chat: "side", showing: chat }, "off", "c2")).toEqual({ chat: "off", showing: chat });
  });

  it("puts the conversation beside again on return, or leaves it put away", () => {
    const page = { kind: "page", page: "p" } as const;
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

describe("browsingAfter", () => {
  it("follows the main pane to another tab or mode", () => {
    expect(browsingAfter("library", "work", 2)).toBe(null);
    expect(browsingAfter("work", "library", 3)).toBe(null);
  });

  it("stays in Work when its last tab closes, though the empty pane is Library's", () => {
    expect(browsingAfter("work", "library", undefined)).toEqual({ to: "work", from: "library" });
    expect(browsingAfter("library", "library", undefined)).toBe(null);
  });
});
