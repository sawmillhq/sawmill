import { expect, test } from "vitest";
import { hrefTo, linkTarget, pathBeside } from "./links.ts";

const pages = [
  { id: "p1a2b3", title: "Plans", parent: null, kind: "page" as const, database: null, position: null, icon: null },
  { id: "q9z8y7", title: "Launch", parent: null, kind: "page" as const, database: null, position: null, icon: null },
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

const agents = [{ id: "mail", name: "Mail", description: "", icon: null, skills: [{ id: "triage", title: "Triage", pages: [] }] }];
const page = { page: "q9z8y7" };
const notes = { agent: "mail" };
const skill = { agent: "mail", skill: "triage" };
const beside = { agent: "mail", skill: "triage", file: "reference/tone.md" };

test.each([
  [page, { page: "p1a2b3" }, "../q9z8y7/page.md"],
  [page, notes, "../../pages/q9z8y7/page.md"],
  [page, skill, "../../../../pages/q9z8y7/page.md"],
  [notes, { page: "p1a2b3" }, "../../agents/mail/notes.md"],
  [skill, { page: "p1a2b3" }, "../../agents/mail/skills/triage/SKILL.md"],
  [notes, skill, "../../../../agents/mail/notes.md"],
  [page, beside, "../../../../../pages/q9z8y7/page.md"],
  [skill, beside, "../../../../../agents/mail/skills/triage/SKILL.md"],
])("%j is linked to from %j by its way there, which opens it", (to, from, href) => {
  expect(hrefTo(to, from)).toBe(href);
  const target = "page" in to ? { kind: "page", id: to.page } : { kind: "agent", ...to };
  expect(linkTarget(href, pages, agents)).toEqual(target);
});

test("a link to an agent the space doesn't have does nothing; to a skill it doesn't have, opens the agent", () => {
  expect(linkTarget("../../agents/gone/notes.md", pages, agents)).toEqual({ kind: "none" });
  expect(linkTarget("../../agents/mail/skills/gone/SKILL.md", pages, agents)).toEqual({ kind: "agent", agent: "mail" });
});

test("a link in a skill to a page beside it is a path from where the link is", () => {
  const pages = ["pricing.md", "reference/tone.md"];
  expect(pathBeside("reference/tone.md", null, pages)).toBe("reference/tone.md");
  expect(pathBeside("./pricing.md#rules", null, pages)).toBe("pricing.md");
  expect(pathBeside("../pricing.md", "reference/tone.md", pages)).toBe("pricing.md");
  expect(pathBeside("tone.md", "reference/tone.md", pages)).toBe("reference/tone.md");
  for (const other of ["tone.md", "../notes.md", "/pricing.md", "https://example.com/pricing.md", "../../pages/p1a2b3/page.md", "%E0"]) {
    expect(pathBeside(other, null, pages), other).toBeNull();
  }
});
