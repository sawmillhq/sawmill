import { expect, test } from "vitest";
import { hrefTo, linkTarget } from "./links.ts";

const pages = [
  { id: "p1a2b3", title: "Plans", parent: null, kind: "page" as const, database: null, position: null, icon: null },
  { id: "q9z8y7", title: "Launch", parent: null, kind: "page" as const, database: null, position: null, icon: null },
  // An agent's skill and a page under it: pages too.
  { id: "triage", title: "Triage", parent: null, kind: "skill" as const, agent: "mail", database: null, position: null, icon: null },
  { id: "tone", title: "Tone", parent: "triage", kind: "page" as const, agent: "mail", database: null, position: null, icon: null },
];

test("web and mail addresses open outside the app", () => {
  expect(linkTarget("https://example.com/a?b#c", pages)).toEqual({ kind: "external", url: "https://example.com/a?b#c" });
  expect(linkTarget("HTTP://example.com", pages)).toEqual({ kind: "external", url: "HTTP://example.com" });
  expect(linkTarget("mailto:someone@example.com", pages)).toEqual({ kind: "external", url: "mailto:someone@example.com" });
});

test("an address without a scheme gets https", () => {
  expect(linkTarget("example.com", pages)).toEqual({ kind: "external", url: "https://example.com" });
  expect(linkTarget("docs.example.com/guide", pages)).toEqual({ kind: "external", url: "https://docs.example.com/guide" });
});

test("links to other pages open them here", () => {
  expect(linkTarget("../q9z8y7/page.md", pages)).toEqual({ kind: "page", id: "q9z8y7" });
  expect(linkTarget("pages/p1a2b3/page.md#intro", pages)).toEqual({ kind: "page", id: "p1a2b3" });
  expect(linkTarget("/pages/p1a2b3", pages)).toEqual({ kind: "page", id: "p1a2b3" });
});

test("anything else does nothing", () => {
  expect(linkTarget("#section", pages)).toEqual({ kind: "none" });
  expect(linkTarget("javascript:alert(1)", pages)).toEqual({ kind: "none" });
  expect(linkTarget("file:///etc/passwd", pages)).toEqual({ kind: "none" });
  expect(linkTarget("../missing/page.md", pages)).toEqual({ kind: "none" });
  expect(linkTarget("notes.md", pages)).toEqual({ kind: "none" });
  expect(linkTarget("", pages)).toEqual({ kind: "none" });
});

const projects = [
  { id: "mail", name: "Mail", description: "", icon: null, schedules: [] },
];
const page = { page: "q9z8y7" };
const notes = { agent: "mail" };
const skill = { page: "triage" };
const under = { page: "tone" };

test.each([
  [page, { page: "p1a2b3" }, "../q9z8y7/page.md"],
  [page, notes, "../../pages/q9z8y7/page.md"],
  [page, skill, "../q9z8y7/page.md"],
  [notes, { page: "p1a2b3" }, "../../projects/mail/notes.md"],
  [skill, { page: "p1a2b3" }, "../triage/page.md"],
  [skill, notes, "../../pages/triage/page.md"],
  [notes, skill, "../../projects/mail/notes.md"],
  [page, under, "../q9z8y7/page.md"],
  [skill, under, "../triage/page.md"],
  [under, skill, "../tone/page.md"],
])("%j is linked to from %j by its way there, which opens it", (to, from, href) => {
  expect(hrefTo(to, from)).toBe(href);
  const target = "page" in to ? { kind: "page", id: to.page } : { kind: "project", project: to.agent };
  expect(linkTarget(href, pages, projects)).toEqual(target);
});

test("a link to a project the workspace doesn't have does nothing", () => {
  expect(linkTarget("../../projects/gone/notes.md", pages, projects)).toEqual({ kind: "none" });
  expect(linkTarget("../../projects/mail/assets/gone.png", pages, projects)).toEqual({ kind: "project", project: "mail" });
  // As a chat wrote it before they were projects.
  expect(linkTarget("../../agents/mail/notes.md", pages, projects)).toEqual({ kind: "project", project: "mail" });
});
