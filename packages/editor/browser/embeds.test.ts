// Embeds with a real pointer, which jsdom can't show: in WebKit a clicked
// button doesn't take focus, and a click goes to whatever is on top.
import { afterAll, beforeAll, expect, test } from "vitest";
import { box, line, markdown, openPage, start, stop } from "./harness.ts";

beforeAll(start);
afterAll(stop);

const VIDEO = "https://vimeo.com/76979871";

async function askForVideo(text: string) {
  const page = await openPage(`${text}\n\nAfter.\n`);
  await line(page, text).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/video");
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "Video link" });
  await field.waitFor();
  return { page, field };
}

test("clicking Embed video in the video field embeds it", async () => {
  const { page, field } = await askForVideo("Intro.");
  await field.fill(VIDEO);
  await page.getByRole("button", { name: "Embed video" }).click();
  await page.locator(".page-embed").waitFor();
  expect(await markdown(page)).toContain(`<!-- embed -->\n\n<${VIDEO}>`);
});

test("clicking Embed video with a bad link shows why and keeps the field", async () => {
  const { page, field } = await askForVideo("Intro.");
  await field.fill("https://example.com");
  await page.getByRole("button", { name: "Embed video" }).click();
  await page.locator(".page-embed-problem").waitFor();
  expect(await field.isVisible()).toBe(true);
});

test("clicking Cancel closes the video field", async () => {
  const { page } = await askForVideo("Intro.");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => page.locator(".page-embed-ask").count()).toBe(0);
});

const EMBED = `Intro.\n\n<!-- embed -->\n\n<${VIDEO}>\n\nAfter.\n`;

/** What a click at the middle of `locator` would land on. */
async function hitAt(page: import("playwright-core").Page, at: { x: number; y: number; width: number; height: number }) {
  return page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [at.x + at.width / 2, at.y + at.height / 2]);
}

test("the video doesn't take clicks while the block menu is open over it", async () => {
  const page = await openPage(EMBED);
  const video = await box(page.locator(".page-embed iframe"));
  expect(await hitAt(page, video)).toBe("IFRAME");
  await page.mouse.move(video.x - 10, video.y + 10);
  await page.locator(".page-block-grip").click();
  const remove = page.getByRole("menuitem", { name: /Delete/ });
  await remove.waitFor();
  // Beside the menu, the click reaches the page around the video, not the player.
  expect(await hitAt(page, { ...video, x: video.right - 60, width: 40 })).not.toBe("IFRAME");
  await remove.click();
  await expect.poll(() => page.locator(".page-embed").count()).toBe(0);
  expect(await markdown(page)).toBe("Intro.\n\nAfter.\n");
});

test("the video takes clicks again once the menu is closed", async () => {
  const page = await openPage(EMBED);
  const video = await box(page.locator(".page-embed iframe"));
  await page.mouse.move(video.x - 10, video.y + 10);
  await page.locator(".page-block-grip").click();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.locator(".page-block-menu").count()).toBe(0);
  expect(await hitAt(page, video)).toBe("IFRAME");
});

test("the page is where it was after a video leaves fullscreen", async () => {
  const filler = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} with some text.`).join("\n\n");
  const page = await openPage(`Intro.\n\n${filler}\n\n<!-- embed -->\n\n<${VIDEO}>\n\n${filler}\n`);
  await page.locator(".page-embed").scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 120);
  const scrolled = () => page.evaluate(() => document.scrollingElement!.scrollTop);
  // The wheel scrolls smoothly: wait until the page has stopped moving.
  let before = -1;
  await expect
    .poll(async () => {
      const now = await scrolled();
      const settled = now > 0 && now === before;
      before = now;
      return settled;
    })
    .toBe(true);
  await page.locator(".page-embed iframe").evaluate((frame) => frame.requestFullscreen());
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  // What the window coming back to its size does in the app, once fullscreen has ended.
  await page.evaluate(() =>
    document.addEventListener("fullscreenchange", () => requestAnimationFrame(() => (document.scrollingElement!.scrollTop = 0)), { once: true }),
  );
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(scrolled).toBe(before);
});

/** Opens the block menu of the page's embed. */
async function embedMenu(page: import("playwright-core").Page) {
  const video = await box(page.locator(".page-embed iframe"));
  await page.mouse.move(video.x - 10, video.y + 10);
  await page.locator(".page-block-grip").click();
  await page.getByRole("menu", { name: "Block" }).waitFor();
}

test("Change link in the block menu shows another video, at the same width", async () => {
  const page = await openPage(EMBED.replace("<!-- embed -->", "<!-- embed: 400px -->"));
  await embedMenu(page);
  await page.getByRole("menuitem", { name: "Change link" }).click();
  const field = page.getByRole("textbox", { name: "Embed link" });
  await expect.poll(() => field.inputValue()).toBe(VIDEO);
  await field.fill("https://www.loom.com/share/0281766fa2d04bb788eaf19e65135184");
  await page.getByRole("dialog", { name: "Embed link" }).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => page.locator(".page-embed iframe").getAttribute("src")).toBe("https://www.loom.com/embed/0281766fa2d04bb788eaf19e65135184");
  expect(await markdown(page)).toBe("Intro.\n\n<!-- embed: 400px -->\n\n<https://www.loom.com/share/0281766fa2d04bb788eaf19e65135184>\n\nAfter.\n");
});

test("Turn into link in the block menu leaves the link", async () => {
  const page = await openPage(EMBED);
  await embedMenu(page);
  await page.getByRole("menuitem", { name: "Turn into link" }).click();
  await expect.poll(() => page.locator(".page-embed").count()).toBe(0);
  expect(await markdown(page)).toBe(`Intro.\n\n<${VIDEO}>\n\nAfter.\n`);
});

test("Open in browser in the block menu opens the link outside the page", async () => {
  const page = await openPage(EMBED);
  await embedMenu(page);
  const opened = page.waitForEvent("popup");
  await page.getByRole("menuitem", { name: "Open in browser" }).click();
  expect((await opened).url()).toContain("vimeo.com/76979871");
  expect(await page.locator(".page-embed").count()).toBe(1);
});

test("an embed's tools show on hover and turn it back into its link", async () => {
  const page = await openPage(EMBED);
  await page.locator(".page-embed iframe").hover();
  const tool = page.locator('.page-embed [aria-label="Turn into link"]');
  await expect.poll(() => tool.evaluate((el) => getComputedStyle(el.parentElement!).opacity)).toBe("1");
  await tool.click();
  await expect.poll(() => page.locator(".page-embed").count()).toBe(0);
  expect(await markdown(page)).toBe(`Intro.\n\n<${VIDEO}>\n\nAfter.\n`);
});
