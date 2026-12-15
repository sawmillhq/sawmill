import { expect, test } from "vitest";
import { highlight, searchSections } from "./search.ts";

const page = (id: string, title: string, parent: string | null = null) => ({
  id,
  title,
  parent,
  kind: "page" as const,
  database: null,
  position: null,
  icon: null as string | null,
});
const work = { path: "/work", pages: [page("a", "Alpha"), page("b", "Beta plan"), page("a1", "Plans", "a")] };
const match = (page: string) => ({ page, before: "the ", matched: "plan", after: " is", count: 2 });

const summary = (sections: ReturnType<typeof searchSections>) =>
  sections.map((s) => [s.label, s.results.map((r) => r.key)]);

test("an empty query lists every page", () => {
  expect(summary(searchSections(work, ""))).toEqual([["All pages", ["page:a", "page:a1", "page:b"]]]);
});

test("titles first, then text matches, then creating a page", () => {
  const sections = searchSections(work, "plan", [match("a"), match("gone")]);
  expect(summary(sections)).toEqual([
    ["Pages", ["page:a1", "page:b"]],
    ["In pages", ["text:a"]],
    ["Create", ["create"]],
  ]);
  const text = sections[1].results[0];
  expect(text.action).toEqual({ kind: "openPage", space: "/work", id: "a", reveal: "plan" });
  expect(text.detail).toBe("2 matches");
  expect(sections[0].results[0].detail).toBe("Alpha");
  expect(sections[0].results[1].detail).toBeUndefined();
  expect(sections[2].results[0].detail).toBeUndefined();
});

test("no create option when a page has exactly that title", () => {
  expect(summary(searchSections(work, "plans")).map(([label]) => label)).toEqual(["Pages"]);
  expect(summary(searchSections(work, "garden")).map(([label]) => label)).toEqual(["Create"]);
});

test("highlight splits around the match", () => {
  expect(highlight("Beta plan", "PLAN")).toEqual(["Beta ", "plan", ""]);
  expect(highlight("Beta", "x")).toBeNull();
});

test("a page with an icon shows it", () => {
  const space = { path: "/work", pages: [{ ...page("r", "Roadmap"), icon: "🚀" }, page("n", "Notes on the roadmap")] };
  const [titles, text] = searchSections(space, "roadmap", [match("r")]);
  expect(titles.results.map((r) => r.pageIcon)).toEqual([{ page: "r", icon: "🚀" }, undefined]);
  expect(text.results[0].pageIcon).toEqual({ page: "r", icon: "🚀" });
});

test("a database page found by its title shows as a database", () => {
  const space = { path: "/work", pages: [page("a", "Alpha"), { ...page("d", "Deals"), kind: "database" as const }] };
  const icons = searchSections(space, "")[0].results.map((r) => [r.title, r.icon]);
  expect(icons).toEqual([["Alpha", "page"], ["Deals", "database"]]);
});

test("in a new tab, a new page and a new chat come first, and a query can start a chat", () => {
  expect(summary(searchSections(work, "", [], true))[0]).toEqual(["New", ["new-page", "new-database", "new-chat"]]);
  const create = searchSections(work, "plan", [], true).at(-1)!;
  expect(create.results.map((r) => r.action)).toEqual([
    { kind: "createPage", title: "plan" },
    { kind: "newChat", draft: "plan" },
  ]);
});
