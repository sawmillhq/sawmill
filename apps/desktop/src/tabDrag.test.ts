import { describe, expect, it } from "vitest";
import { dropIndex, offsetTo, shiftOf } from "./tabDrag.ts";

// Three tabs of 100 pixels from 0, and a narrow one.
const spans = [
  { left: 0, width: 100 },
  { left: 100, width: 100 },
  { left: 200, width: 100 },
  { left: 300, width: 50 },
];

describe("dropIndex", () => {
  it("goes past a tab once the dragged tab's leading edge reaches the other's middle", () => {
    expect(dropIndex(spans, 0, 0)).toBe(0);
    expect(dropIndex(spans, 0, 49)).toBe(0);
    expect(dropIndex(spans, 0, 50)).toBe(1);
    expect(dropIndex(spans, 0, 150)).toBe(2);
    expect(dropIndex(spans, 0, 225)).toBe(3);
    expect(dropIndex(spans, 2, -49)).toBe(2);
    expect(dropIndex(spans, 2, -50)).toBe(1);
    expect(dropIndex(spans, 3, -300)).toBe(0);
  });

  it("passes every tab when dragged as far as it goes, whatever their widths", () => {
    // A wide tab second, a narrow one first: as far left as it goes, it's first.
    const views = [
      { left: 0, width: 60 },
      { left: 60, width: 90 },
      { left: 150, width: 70 },
    ];
    expect(dropIndex(views, 1, -60)).toBe(0);
    expect(dropIndex(views, 1, 70)).toBe(2);
    expect(dropIndex(views, 0, 160)).toBe(2);
    expect(dropIndex(views, 2, -150)).toBe(0);
  });
});

describe("shiftOf", () => {
  it("slides the tabs passed aside by the dragged tab's width, the others not", () => {
    // Tab 0 dragged to 2: tabs 1 and 2 slide left.
    expect([0, 1, 2, 3].map((i) => shiftOf(i, 0, 2, 100))).toEqual([0, -100, -100, 0]);
    // Tab 3 dragged to 1: tabs 1 and 2 slide right.
    expect([0, 1, 2, 3].map((i) => shiftOf(i, 3, 1, 50))).toEqual([0, 50, 50, 0]);
    expect([0, 1, 2, 3].map((i) => shiftOf(i, 1, 1, 100))).toEqual([0, 0, 0, 0]);
  });
});

describe("offsetTo", () => {
  it("is how far the dragged tab goes to take the space it was dropped in", () => {
    expect(offsetTo(spans, 0, 2)).toBe(200);
    expect(offsetTo(spans, 0, 3)).toBe(250);
    expect(offsetTo(spans, 3, 1)).toBe(-200);
    expect(offsetTo(spans, 1, 1)).toBe(0);
  });
});
