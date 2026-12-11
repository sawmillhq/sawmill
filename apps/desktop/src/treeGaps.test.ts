import { expect, test } from "vitest";
import { gapLevel, indexAfter } from "./treeGaps.ts";

// In display order: a, with a1 inside and a2 inside a1; then b.
const a = { id: "a", depth: 0, parent: null };
const a1 = { id: "a1", depth: 1, parent: "a" };
const a2 = { id: "a2", depth: 2, parent: "a1" };
const b = { id: "b", depth: 0, parent: null };

test("between two pages of a list: that list, or far right, under the one above", () => {
  const b1 = { id: "b1", depth: 1, parent: "b" };
  const b2 = { id: "b2", depth: 1, parent: "b" };
  expect(gapLevel([b, b1], b2, null, false, 0)).toEqual({ parent: "b", after: "b1", depth: 1 });
  expect(gapLevel([b, b1], b2, null, true, 0)).toEqual({ parent: "b", after: "b1", depth: 1 });
  expect(gapLevel([b, b1], b2, null, false, 1)).toEqual({ parent: "b1", after: null, depth: 2, inside: "b1" });
});

test("at the end of a list: one level out just below it, the next row's level lower down", () => {
  const above = [a, a1, a2];
  expect(gapLevel(above, b, null, false, 0)).toEqual({ parent: "a", after: "a1", depth: 1 });
  expect(gapLevel(above, b, null, true, 0)).toEqual({ parent: null, after: "a", depth: 0 });
  // A list one level in: both parts take it out.
  expect(gapLevel([a, a1], b, null, false, 0)).toEqual({ parent: null, after: "a", depth: 0 });
  expect(gapLevel([a, a1], b, null, true, 0)).toEqual({ parent: null, after: "a", depth: 0 });
});

test("far right at the end of a list goes into it", () => {
  expect(gapLevel([a, a1], b, null, true, 1)).toEqual({ parent: "a", after: "a1", depth: 1 });
  expect(gapLevel([a, a1, a2], b, null, false, 1)).toEqual({ parent: "a1", after: "a2", depth: 2 });
});

test("at the end of the tree: out of the last list, or all the way out lower down", () => {
  expect(gapLevel([a, a1, a2], null, null, false, 0)).toEqual({ parent: "a", after: "a1", depth: 1 });
  expect(gapLevel([a, a1, a2], null, null, true, 0)).toEqual({ parent: null, after: "a", depth: 0 });
});

test("a page of the list moved to its end is reordered: it stays, unless moved left", () => {
  // a with a1, a2 and a3 under it; then b. a1 goes to the end of a's list.
  const a3 = { id: "a3", depth: 1, parent: "a" };
  const list = [a, a1, { ...a2, depth: 1, parent: "a" }, a3];
  expect(gapLevel(list, b, a1, false, 0)).toEqual({ parent: "a", after: "a3", depth: 1 });
  expect(gapLevel(list, b, a1, true, 0)).toEqual({ parent: "a", after: "a3", depth: 1 });
  expect(gapLevel(list, b, a1, false, -1)).toEqual({ parent: null, after: "a", depth: 0 });
  // The list's last page itself, just below itself: out.
  expect(gapLevel(list, b, a3, false, 0)).toEqual({ parent: null, after: "a", depth: 0 });
  // A page from another list: out, as Notion does.
  expect(gapLevel(list, b, { id: "c1", depth: 1, parent: "c" }, false, 0)).toEqual({ parent: null, after: "a", depth: 0 });
});

test("above a page's first page, or the first row, there's one place", () => {
  expect(gapLevel([a], a1, null, false, 1)).toEqual({ parent: "a", after: null, depth: 1 });
  expect(gapLevel([], a, null, true, 1)).toEqual({ parent: null, after: null, depth: 0 });
});

test("after a page, as an index among the pages other than the dragged one", () => {
  const level = [{ id: "x" }, { id: "y" }, { id: "z" }];
  expect(indexAfter(level, null, "y")).toBe(0);
  expect(indexAfter(level, "x", "z")).toBe(1);
  expect(indexAfter(level, "y", "x")).toBe(1);
  // After itself: where it is.
  expect(indexAfter(level, "y", "y")).toBe(1);
});
