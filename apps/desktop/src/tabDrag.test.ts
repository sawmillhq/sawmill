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
  it("goes past a tab once the dragged tab's middle passes the other's", () => {
    expect(dropIndex(spans, 0, 0)).toBe(0);
    expect(dropIndex(spans, 0, 99)).toBe(0);
    expect(dropIndex(spans, 0, 101)).toBe(1);
    expect(dropIndex(spans, 0, 250)).toBe(2);
    expect(dropIndex(spans, 0, 280)).toBe(3);
    expect(dropIndex(spans, 2, -101)).toBe(1);
    expect(dropIndex(spans, 3, -300)).toBe(0);
    // As far as it goes: tabs of one width meet middle to middle at the end.
    expect(dropIndex(spans.slice(0, 3), 0, 200)).toBe(2);
    expect(dropIndex(spans.slice(0, 3), 2, -200)).toBe(0);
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
