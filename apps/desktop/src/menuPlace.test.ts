import { expect, test } from "vitest";
import { placeMenuIn } from "./menuPlace.ts";

const window = { width: 1000, height: 600 };
const button = (top: number, left = 100) => ({ left, top, bottom: top + 30 });

test("a menu goes under what opened it when it fits there", () => {
  expect(placeMenuIn(button(100), { width: 240, height: 300 }, window)).toEqual({ left: 100, top: 134 });
});

test("near the bottom it goes above, when it fits there", () => {
  expect(placeMenuIn(button(450), { width: 240, height: 300 }, window)).toEqual({ left: 100, top: 146 });
});

test("fitting neither way, it's as low as the window lets it", () => {
  expect(placeMenuIn(button(250), { width: 240, height: 400 }, window)).toEqual({ left: 100, top: 192 });
});

test("taller than the window, it's as tall as the window and scrolls", () => {
  expect(placeMenuIn(button(400), { width: 240, height: 900 }, window)).toEqual({ left: 100, top: 8, maxHeight: 584 });
});

test("it stays inside the window's sides", () => {
  expect(placeMenuIn(button(100, 900), { width: 240, height: 100 }, window).left).toBe(752);
  expect(placeMenuIn(button(100, -20), { width: 240, height: 100 }, window).left).toBe(8);
});
