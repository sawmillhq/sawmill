import { describe, expect, it } from "vitest";
import { WORK_HOST, MAIN_ROOM, chatKey, chatPlaceOf, pageHost, sideLiesOver, sidePageShown } from "./panes.ts";

describe("chatPlaceOf", () => {
  it("reads where the conversation was left", () => {
    expect(chatPlaceOf("main")).toBe("main");
    expect(chatPlaceOf("side")).toBe("side");
    expect(chatPlaceOf("off")).toBe("off");
    expect(chatPlaceOf(null)).toBe("off");
  });

  it("shows a chat that an earlier version left open beside the main pane", () => {
    expect(chatPlaceOf("on")).toBe("side");
  });
});

describe("sidePageShown", () => {
  const row = { space: "/s", host: pageHost("videos"), page: "ep42" };

  it("shows a row while its database is in the main pane", () => {
    expect(sidePageShown(row, "/s", pageHost("videos"))).toBe("ep42");
  });

  it("puts it away when something else takes the main pane", () => {
    expect(sidePageShown(row, "/s", pageHost("scripts"))).toBeNull();
    expect(sidePageShown(row, "/s", WORK_HOST)).toBeNull();
    expect(sidePageShown(row, "/s", null)).toBeNull();
    expect(sidePageShown(row, "/other", pageHost("videos"))).toBeNull();
    expect(sidePageShown(null, "/s", pageHost("videos"))).toBeNull();
  });

  it("shows a page beside the conversation that changed it", () => {
    const changed = { space: "/s", host: WORK_HOST, page: "ep42" };
    expect(sidePageShown(changed, "/s", WORK_HOST)).toBe("ep42");
    expect(sidePageShown(changed, "/s", pageHost("ep42"))).toBeNull();
  });

  it("never shows the main pane's own page beside it", () => {
    const itself = { space: "/s", host: pageHost("videos"), page: "videos" };
    expect(sidePageShown(itself, "/s", pageHost("videos"))).toBeNull();
  });
});

describe("sideLiesOver", () => {
  it("keeps the panes side by side while the main one has its room", () => {
    expect(sideLiesOver(260 + MAIN_ROOM + 300, 260, 300)).toBe(false);
    expect(sideLiesOver(1400, 260, 380)).toBe(false);
  });

  it("lays the side pane over the main one in a narrow window", () => {
    expect(sideLiesOver(260 + MAIN_ROOM + 299, 260, 300)).toBe(true);
    // Hiding the sidebar makes room again.
    expect(sideLiesOver(MAIN_ROOM + 300, 0, 300)).toBe(false);
  });
});

describe("chatKey", () => {
  it("shows the conversation beside what's open, and puts it away again", () => {
    expect(chatKey("off", false)).toBe("show");
    expect(chatKey("side", false)).toBe("close");
  });

  it("brings it in front of a page that lies over it", () => {
    expect(chatKey("side", true)).toBe("show");
  });

  it("leaves a conversation that fills the window where it is", () => {
    expect(chatKey("main", false)).toBe("show");
    expect(chatKey("main", true)).toBe("show");
  });
});
