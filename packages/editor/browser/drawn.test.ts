// Math and Mermaid diagrams as they're painted: a block shows its drawing or
// its code, and the field for inline math opens under it. What's read and written is tested in jsdom (test/math.test.ts).
import { afterAll, beforeAll, expect, test } from "vitest";
import { box, line, markdown, openPage, start, stop } from "./harness.ts";

beforeAll(start);
afterAll(stop);

const PAGE = "Lens notes.\n\nText with $x^2$ in it.\n\n$$\n\\frac{a}{b}\n$$\n\n```mermaid\nflowchart LR\n  Load --> Drive\n```\n\nLast line.\n";

test("a block shows its drawing or its code, switched by its button or a click on an equation", async () => {
  const page = await openPage(PAGE);
  await page.locator(".page-diagram-svg svg").waitFor();
  await page.locator(".page-math-block .katex-display").waitFor();
  const height = (selector: string) =>
    page.locator(selector).evaluateAll((els) => els.map((el) => (el as HTMLElement).offsetHeight));
  expect(await height(".page-drawn > pre")).toEqual([0, 0]);

  // The switch shows on hover, at the top right.
  const diagram = page.locator(".page-diagram-block");
  await diagram.hover();
  const toggle = diagram.locator(".page-drawn-toggle");
  await expect.poll(() => toggle.evaluate((el) => getComputedStyle(el.parentElement!).opacity)).toBe("1");
  expect((await box(toggle)).right).toBeGreaterThan((await box(diagram)).right - 80);
  await toggle.click();
  expect(await height(".page-diagram-block > pre")).not.toEqual([0]);
  expect(await height(".page-diagram-block > .page-drawing")).toEqual([0]);

  await page.keyboard.type("\nDrive --> Shoot"); // Enter keeps the indentation
  await toggle.click();
  await page.locator(".page-diagram-svg text", { hasText: "Shoot" }).waitFor();
  expect(await height(".page-diagram-block > pre")).toEqual([0]);
  expect(await markdown(page)).toContain("  Load --> Drive\n  Drive --> Shoot\n```");

  // A click on the equation shows its TeX, with the cursor in it.
  await page.locator(".page-math-block .page-drawing").click();
  expect(await height(".page-math-block > pre")).not.toEqual([0]);
  await page.keyboard.type("+c");
  expect(await markdown(page)).toContain("\\frac{a}{b}+c\n$$");
});

test("a click on a diagram shows it across the window, larger", async () => {
  const page = await openPage(PAGE);
  const inPage = page.locator(".page-diagram-block .page-diagram-svg svg");
  await inPage.waitFor();
  await page.locator(".page-diagram-block .page-drawing").click();
  const shown = page.locator(".page-diagram-viewer .page-diagram-viewer-svg svg");
  await shown.waitFor();
  expect((await box(shown)).width).toBeGreaterThan((await box(inPage)).width * 2);
  expect(await page.locator(".page-diagram-viewer text", { hasText: "Drive" }).count()).toBeGreaterThan(0);
  // The page still shows the drawing: nothing opened its code.
  expect(await page.locator(".page-diagram-block.showing-code").count()).toBe(0);
  await page.keyboard.press("Escape");
  await page.locator(".page-diagram-viewer").waitFor({ state: "detached" });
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
