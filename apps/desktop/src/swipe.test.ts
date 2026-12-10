import { expect, test } from "vitest";
import { SWIPE_DISTANCE, SWIPE_GAP, SwipeTracker } from "./swipe.ts";

test("a swipe to the right goes back once, as it goes far enough", () => {
  const swipe = new SwipeTracker();
  expect(swipe.add(-40, 0, 0, false)).toEqual({ kind: "moving", by: -1, progress: 40 / SWIPE_DISTANCE });
  expect(swipe.add(-80, 2, 10, false)).toEqual({ kind: "moving", by: -1, progress: 120 / SWIPE_DISTANCE });
  expect(swipe.add(-60, 0, 20, false)).toEqual({ kind: "step", by: -1 });
  // Its momentum does nothing more.
  expect(swipe.add(-60, 0, 30, false)).toEqual({ kind: "none" });
  // The next swipe, to the left, goes forward.
  expect(swipe.add(200, 0, 30 + SWIPE_GAP + 1, false)).toEqual({ kind: "step", by: 1 });
});

test("a swipe again while the last one slows down is a new swipe", () => {
  const swipe = new SwipeTracker();
  let t = 0;
  const add = (dx: number) => swipe.add(dx, 0, (t += 16), false);
  expect([add(-60), add(-60), add(-60)].map((s) => s.kind)).toEqual(["moving", "moving", "step"]);
  // Still moving: nothing more.
  expect(add(-50).kind).toBe("none");
  // It slows down…
  expect([add(-20), add(-8), add(-4)].map((s) => s.kind)).toEqual(["none", "none", "none"]);
  // …and speeds up again: the next swipe.
  expect(add(-40)).toEqual({ kind: "moving", by: -1, progress: 40 / SWIPE_DISTANCE });
  expect([add(-60), add(-60)].map((s) => s.kind)).toEqual(["moving", "step"]);
});

test("scrolling up and down, or what scrolls sideways itself, is no swipe", () => {
  const swipe = new SwipeTracker();
  expect(swipe.add(-5, 30, 0, false)).toEqual({ kind: "none" });
  // Still the same scroll, though it turns sideways.
  expect(swipe.add(-300, 0, 10, false)).toEqual({ kind: "none" });
  expect(swipe.add(-300, 0, 10 + SWIPE_GAP + 1, true)).toEqual({ kind: "none" });
});
