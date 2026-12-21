// Math and Mermaid diagrams as they're painted: the drawing shows, the source
// is hidden until the cursor is in the block, and the field for inline math
// opens under it. What's read and written is tested in jsdom (test/math.test.ts).
import { afterAll, beforeAll, expect, test } from "vitest";
import { box, line, markdown, openPage, start, stop } from "./harness.ts";

beforeAll(start);
afterAll(stop);

const PAGE = "Lens notes.\n\nText with $x^2$ in it.\n\n$$\n\\frac{a}{b}\n$$\n\n```mermaid\nflowchart LR\n  Load --> Drive\n```\n\nLast line.\n";

test("blocks show their drawing, and their source only while the cursor is in them", async () => {
  const page = await openPage(PAGE);
  await page.locator(".page-diagram-svg svg").waitFor();
  await page.locator(".page-math-block .katex-display").waitFor();
  const sources = page.locator(".page-drawn > pre");
  expect(await sources.evaluateAll((pres) => pres.map((pre) => (pre as HTMLElement).offsetHeight))).toEqual([0, 0]);

  await page.locator(".page-diagram").click();
  expect(await sources.nth(1).evaluate((pre) => (pre as HTMLElement).offsetHeight)).toBeGreaterThan(0);
  await page.keyboard.type("\nDrive --> Shoot"); // Enter keeps the indentation
  await page.locator(".page-diagram-svg text", { hasText: "Shoot" }).waitFor();

  // ↑ past the diagram's first line goes into the equation's source.
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
  expect(await sources.nth(0).evaluate((pre) => (pre as HTMLElement).offsetHeight)).toBeGreaterThan(0);
  expect(await sources.nth(1).evaluate((pre) => (pre as HTMLElement).offsetHeight)).toBe(0);
  expect(await markdown(page)).toContain("  Load --> Drive\n  Drive --> Shoot\n```");
});

test("a click on inline math opens its field under it", async () => {
  const page = await openPage(PAGE);
  const math = page.locator(".page-math-inline");
  await math.locator(".katex").waitFor();
  await math.click();
  const input = page.locator(".page-math-input");
  await expect.poll(() => input.evaluate((el) => el === document.activeElement)).toBe(true);
  expect((await box(page.locator(".page-math-field"))).y).toBeGreaterThan((await box(math)).bottom);
  await page.keyboard.type("y^3");
  await page.keyboard.press("Enter");
  expect(await markdown(page)).toContain("Text with $y^3$ in it.");
  expect(await line(page, "Text with").count()).toBe(1);
});
