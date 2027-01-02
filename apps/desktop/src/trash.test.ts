import { expect, test } from "vitest";
import type { TrashItem } from "./api.ts";
import { matches, trashLine, whereItWas } from "./trash.ts";

const item = (over: Partial<TrashItem>): TrashItem => ({
  key: "c:pages/a",
  kind: "page",
  id: "a",
  title: "Plans",
  icon: null,
  parent: null,
  parentTitle: null,
  time: 1_700_000_000,
  by: "Ada",
  ...over,
});

test("the filter looks in the title and where it was, ignoring case", () => {
  const trip = item({ title: "Trip", parentTitle: "Plans" });
  expect(matches(trip, "")).toBe(true);
  expect(matches(trip, " trip ")).toBe(true);
  expect(matches(trip, "PLANS")).toBe(true);
  expect(matches(trip, "notes")).toBe(false);
  expect(matches(item({ title: "" }), "untitled")).toBe(true);
});

test("an item says where it was, when it went and who deleted it", () => {
  expect(whereItWas(item({}))).toBe(null);
  expect(whereItWas(item({ parent: "p", parentTitle: "Plans" }))).toBe("In Plans");
  expect(whereItWas(item({ kind: "row", parent: "db", parentTitle: "Contacts" }))).toBe("In Contacts");
  expect(whereItWas(item({ kind: "skill", parent: "x", parentTitle: "Helper" }))).toBe("Skill of Helper");
  expect(whereItWas(item({ kind: "table" }))).toBe("Database");
  expect(whereItWas(item({ kind: "project" }))).toBe("Project");
  expect(whereItWas(item({ parent: "p", parentTitle: "" }))).toBe("In Untitled");

  const now = new Date(2026, 11, 3, 12).getTime();
  const yesterday = new Date(2026, 11, 2, 9).getTime() / 1000;
  expect(trashLine(item({ time: yesterday, parentTitle: "Plans" }), now, "en-GB")).toBe("In Plans · Yesterday by Ada");
  expect(trashLine(item({ time: yesterday, by: "" }), now, "en-GB")).toBe("Yesterday by someone");

  // A chat: who it was with, and no one to name, as only this device's person deletes it.
  const chat = item({ kind: "chat", time: yesterday, by: "", parentTitle: "Sawyer" });
  expect(trashLine(chat, now, "en-GB")).toBe("Chat with Sawyer · Yesterday");
  expect(whereItWas(item({ kind: "chat", parentTitle: null }))).toBe("Chat");
});
