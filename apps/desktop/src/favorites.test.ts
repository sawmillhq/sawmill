import { expect, test } from "vitest";
import type { PageSummary, WorkspaceInfo } from "./api.ts";
import { favoritePages, favoritesOf } from "./favorites.ts";

const page = (id: string, parent: string | null = null, kind: PageSummary["kind"] = "page"): PageSummary => ({
  id,
  title: id,
  parent,
  kind,
  database: null,
  position: null,
  icon: null,
});

const workspace = (path: string, favorites: string[]) => ({ path, name: path, favorites }) as WorkspaceInfo;

test("favorites show in the order they were added", () => {
  const pages = [page("b1"), page("b2")];
  expect(favoritePages(workspace("/b", ["b2", "b1"]), pages).map((f) => f.page.id)).toEqual(["b2", "b1"]);
});

test("a task isn't a favorite, even one made so before: it's Work's, in Activity", () => {
  expect(favoritePages(workspace("/a", ["ep42", "notes"]), [page("ep42", null, "task"), page("notes")]).map((f) => f.page.id)).toEqual(["notes"]);
});

test("a favorite whose page is gone, or whose pages aren't listed yet, doesn't show", () => {
  expect(favoritePages(workspace("/a", ["gone", "here"]), [page("here")]).map((f) => f.page.id)).toEqual(["here"]);
  expect(favoritePages(workspace("/a", ["here"]), [])).toEqual([]);
});

test("a favorite knows whether pages are inside it; a database's rows don't count", () => {
  const pages = [page("parent"), page("kid", "parent"), page("db", null, "database"), page("row", "db", "row")];
  expect(favoritePages(workspace("/a", ["parent", "db", "row"]), pages).map((f) => f.hasPages)).toEqual([true, false, false]);
});

test("an agent's skill, or a page under one, names its agent", () => {
  const pages = [{ ...page("skill", null, "skill"), agent: "ag" }, { ...page("under", "skill"), agent: "ag" }, page("plain")];
  const agents = [{ id: "ag", name: "Mail", description: "", icon: null, schedules: [], keep: "90d" as const }];
  expect(favoritePages(workspace("/a", ["skill", "under", "plain"]), pages, agents).map((f) => f.agent)).toEqual(["Mail", "Mail", undefined]);
});

test("an agent's skills and the pages under them are Work's favorites; the rest are Library's", () => {
  const pages = [{ ...page("skill", null, "skill"), agent: "ag" }, { ...page("under", "skill"), agent: "ag" }, page("plain")];
  const all = favoritePages(workspace("/a", ["skill", "plain", "under"]), pages);
  expect(favoritesOf(all, "work").map((f) => f.page.id)).toEqual(["skill", "under"]);
  expect(favoritesOf(all, "library").map((f) => f.page.id)).toEqual(["plain"]);
});
