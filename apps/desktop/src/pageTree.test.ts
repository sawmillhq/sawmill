import { expect, test } from "vitest";
import { ancestry, displayOrder, pageBeside, pagesInside, search, trail, treePages } from "./pageTree.ts";

const pages = [
  { id: "a", title: "Alpha", parent: null, kind: "page" as const, database: null, position: null, icon: null },
  { id: "b", title: "Beta plan", parent: null, kind: "page" as const, database: null, position: null, icon: null },
  { id: "a1", title: "Plans", parent: "a", kind: "page" as const, database: null, position: null, icon: null },
  { id: "a1x", title: "Launch", parent: "a1", kind: "page" as const, database: null, position: null, icon: null },
];

const row = { id: "r", title: "Row", parent: "a", kind: "row" as const, database: "d", position: null, icon: null };
const underRow = { ...pages[0], id: "r1", title: "Notes", parent: "r" };

test("pages inside a page are counted at any depth, its rows and the pages under them too", () => {
  expect(pagesInside([...pages, row, underRow], "a")).toEqual(["a1", "a1x", "r", "r1"]);
  expect(pagesInside([...pages, row], "a1x")).toEqual([]);
});

test("a tree shows a row only when it holds pages", () => {
  expect(treePages([...pages, row]).map((p) => p.id)).toEqual(["a", "b", "a1", "a1x"]);
  expect(treePages([...pages, row, underRow]).map((p) => p.id)).toEqual(["a", "b", "a1", "a1x", "r", "r1"]);
});

test("display order is depth first, like the sidebar", () => {
  expect(displayOrder(pages).map((p) => p.id)).toEqual(["a", "a1", "a1x", "b"]);
});

test("the page before or after goes through that order, leaving out rows and an agent's pages", () => {
  const more = [...pages, { id: "r", title: "Row", parent: "a", kind: "row" as const, database: "d", position: null, icon: null }, { ...pages[1], id: "s", agent: "coach" }];
  expect(pageBeside(more, "a1", 1)).toBe("a1x");
  expect(pageBeside(more, "a", -1)).toBe("a");
  expect(pageBeside(more, "b", 1)).toBe("b");
  expect(pageBeside(more, null, 1)).toBe("a");
  expect(pageBeside(more, null, -1)).toBe("b");
  expect(pageBeside([], null, 1)).toBeNull();
  // A row that holds pages is in the tree, with them.
  expect(pageBeside([...more, underRow], "a1x", 1)).toBe("r");
  expect(pageBeside([...more, underRow], "r", 1)).toBe("r1");
});

test("ancestry lists parents outermost first", () => {
  expect(ancestry(pages, "a1x")).toEqual(["Alpha", "Plans"]);
  expect(ancestry(pages, "a")).toEqual([]);
});

test("search ranks title starts, then word starts, then anywhere", () => {
  expect(search(pages, "pla").map((p) => p.id)).toEqual(["a1", "b"]);
  expect(search(pages, "unc").map((p) => p.id)).toEqual(["a1x"]);
  expect(search(pages, "").length).toBe(4);
});

test("the trail is the page with its ancestors, outermost first", () => {
  expect(trail(pages, "a1x").map((p) => p.id)).toEqual(["a", "a1", "a1x"]);
  expect(trail(pages, "b").map((p) => p.id)).toEqual(["b"]);
  expect(trail(pages, "missing")).toEqual([]);
});
