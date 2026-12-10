import { expect, test } from "vitest";
import { CHAT_WIDTH, SIDEBAR_WIDTH, SIDE_PAGE_WIDTH, clampWidth } from "./sidebarLayout.ts";

test("a panel's width stays within its limits", () => {
  expect(clampWidth(10, SIDEBAR_WIDTH)).toBe(SIDEBAR_WIDTH.min);
  expect(clampWidth(5000, SIDEBAR_WIDTH)).toBe(SIDEBAR_WIDTH.max);
  expect(clampWidth(300.4, SIDEBAR_WIDTH)).toBe(300);
  expect(clampWidth(Number.NaN, SIDEBAR_WIDTH)).toBe(SIDEBAR_WIDTH.default);
  expect(clampWidth(10, CHAT_WIDTH)).toBe(CHAT_WIDTH.min);
  expect(clampWidth(5000, CHAT_WIDTH)).toBe(CHAT_WIDTH.max);
});

test("a page in the side pane has more room than a conversation there", () => {
  expect(clampWidth(10, SIDE_PAGE_WIDTH)).toBe(SIDE_PAGE_WIDTH.min);
  expect(SIDE_PAGE_WIDTH.min).toBeGreaterThan(CHAT_WIDTH.min);
  expect(SIDE_PAGE_WIDTH.default).toBeGreaterThan(CHAT_WIDTH.default);
});
