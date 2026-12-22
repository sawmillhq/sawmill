// Math and Mermaid diagrams as they're painted: a block shows its drawing or
// its code, and the field for inline math opens under it. What's read and written is tested in jsdom (test/math.test.ts).
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { box, line, markdown, openPage, start, stop } from "./harness.ts";

beforeAll(start);
afterAll(stop);

const PAGE = "Lens notes.\n\nText with $x^2$ in it.\n\n$$\n\\frac{a}{b}\n$$\n\n```mermaid\nflowchart LR\n  Load --> Drive\n```\n\nLast line.\n";

test("a block shows its drawing or its code, switched by its button or a click on the drawing", async () => {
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
  expect((await box(diagram.locator(".page-code-header"))).right).toBeGreaterThan((await box(diagram)).right - 40);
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

test("a diagram's Expand button shows it across the window, larger", async () => {
  const page = await openPage(PAGE);
  const inPage = page.locator(".page-diagram-block .page-diagram-svg svg");
  await inPage.waitFor();
  await page.locator(".page-diagram-block").hover();
  await page.locator('.page-diagram-block button[title="Expand"]').click();
  const shown = page.locator(".page-diagram-viewer .page-diagram-viewer-svg svg");
  await shown.waitFor();
  expect((await box(shown)).width).toBeGreaterThan((await box(inPage)).width * 2);
  expect(await page.locator(".page-diagram-viewer text", { hasText: "Drive" }).count()).toBeGreaterThan(0);
  // The page still shows the drawing: nothing opened its code.
  expect(await page.locator(".page-diagram-block.showing-code").count()).toBe(0);
  await page.keyboard.press("Escape");
  await page.locator(".page-diagram-viewer").waitFor({ state: "detached" });
});

test("a diagram downloads as a PNG, twice its size, in the page's colours", async () => {
  const page = await openPage(PAGE);
  const svg = page.locator(".page-diagram-block .page-diagram-svg svg");
  await svg.waitFor();
  // Its colours come from the page, to be written into the file.
  expect(await svg.evaluate((el) => [...getComputedStyle(el)].filter((n) => n.startsWith("--mermaid-")).length)).toBeGreaterThan(5);
  const viewBox = (await svg.getAttribute("viewBox"))!.split(/[\s,]+/).map(Number);
  await page.locator(".page-diagram-block").hover();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('.page-diagram-block button[title="Download"]').click(),
  ]);
  expect(download.suggestedFilename()).toBe("Diagram.png");
  const png = readFileSync((await download.path())!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.readUInt32BE(16)).toBe(Math.ceil(viewBox[2] * 2));
  expect(png.readUInt32BE(20)).toBe(Math.ceil(viewBox[3] * 2));
  // A node is the page's code colour, not black: the colours went with it.
  const node = await page.locator(".page-diagram-block .node rect").first().evaluate((rect) => {
    const svg = (rect as SVGRectElement).ownerSVGElement!;
    const [a, b] = [svg.getBoundingClientRect(), rect.getBoundingClientRect()];
    const scale = Number(svg.getAttribute("viewBox")!.split(/[\s,]+/)[2]) / a.width;
    return { x: (b.left - a.left + 6) * scale, y: (b.top - a.top + 6) * scale };
  });
  const pixel = await page.evaluate(async ({ data, x, y }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(Math.round(x * 2), Math.round(y * 2), 1, 1).data.slice(0, 3)];
  }, { data: png.toString("base64"), ...node });
  expect(pixel).toEqual([0xf7, 0xf7, 0xf2]);
});

test("a click beside the page shows the drawing again", async () => {
  const page = await openPage(PAGE);
  await page.locator(".page-math-block .katex-display").waitFor();
  await page.locator(".page-math-block .page-drawing").click();
  await expect.poll(() => page.locator(".page-math-block.showing-code").count()).toBe(1);
  // Outside the editor, to its right.
  await page.mouse.click(1270, 400);
  await expect.poll(() => page.locator(".page-math-block.showing-code").count()).toBe(0);
  // Back in the page, with the cursor where it was: the code again.
  await page.locator(".ProseMirror").focus();
  await expect.poll(() => page.locator(".page-math-block.showing-code").count()).toBe(1);
});

test("an equation downloads as a PNG named after its caption, in KaTeX's fonts", async () => {
  const page = await openPage("Lens notes.\n\n$$\n% caption: The lens formula\n\\theta = \\frac{w}{2f}\n$$\n\nLast line.\n");
  const block = page.locator(".page-math-block");
  await block.locator(".katex-display").waitFor();
  // The caption is under the drawing, and not in it.
  expect(await block.locator(".page-drawn-caption").inputValue()).toBe("The lens formula");
  expect(await block.locator(".page-drawing").textContent()).not.toContain("caption");
  const fraction = await box(block.locator(".katex-html"));
  await block.hover();
  const [download] = await Promise.all([page.waitForEvent("download"), block.locator('button[title="Download"]').click()]);
  expect(download.suggestedFilename()).toBe("The lens formula.png");
  const png = readFileSync((await download.path())!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  // Twice the equation, with a margin around it; ink in the middle.
  expect(png.readUInt32BE(20)).toBeGreaterThan(fraction.height * 2);
  const dark = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 100) count++;
    return count / (pixels.length / 4);
  }, png.toString("base64"));
  expect(dark).toBeGreaterThan(0.01);
  expect(dark).toBeLessThan(0.5);
});

const STARTS_WITH_DIAGRAM = "```mermaid\nflowchart LR\n  Load --> Drive\n```\n\nAfter it.\n";

test("a page that starts with a diagram shows it, and a click in the page never shows its code", async () => {
  const page = await openPage(STARTS_WITH_DIAGRAM, undefined, "After it.");
  const block = page.locator(".page-diagram-block");
  await block.locator(".page-diagram-svg svg").waitFor();
  // The cursor starts in its code, but the page hasn't been worked in.
  expect(await page.locator(".page-diagram-block.showing-code").count()).toBe(0);
  await page.evaluate(() => {
    const block = document.querySelector(".page-diagram-block")!;
    new MutationObserver(() => {
      if (block.classList.contains("showing-code")) document.body.dataset.flashed = "yes";
    }).observe(block, { attributes: true, attributeFilter: ["class"] });
  });
  await line(page, "After it.").click();
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.body.dataset.flashed ?? "no")).toBe("no");
  expect(await markdown(page)).toBe(STARTS_WITH_DIAGRAM);
});

test("closing a diagram's viewer shows its drawing, with the page's cursor left in its code", async () => {
  const page = await openPage(STARTS_WITH_DIAGRAM, undefined, "After it.");
  const block = page.locator(".page-diagram-block");
  await block.locator(".page-diagram-svg svg").waitFor();
  await block.hover();
  await block.locator('button[title="Expand"]').click();
  await page.locator(".page-diagram-viewer").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".page-diagram-viewer").waitFor({ state: "detached" });
  await page.waitForTimeout(100);
  expect(await page.locator(".page-diagram-block.showing-code").count()).toBe(0);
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
