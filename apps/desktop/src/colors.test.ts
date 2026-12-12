// The page colours are defined once in the app (styles/base.css). The
// editor package keeps its own copy, for use outside the app, and the brand
// has them in tokens.css and its README: these must all say the same.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { OPTION_COLORS } from "./databases.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const NAMES = OPTION_COLORS.map((c) => c.color).filter((c) => c !== "default");

/** Each colour's values in a stylesheet, in order: light first, then dark (maybe twice). */
function defined(css: string, prefix: string): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  for (const m of css.matchAll(new RegExp(`--${prefix}-([a-z]+(?:-bg)?): (#[0-9a-fA-F]{6})`, "g")))
    (found[m[1]] ??= []).push(m[2].toLowerCase());
  return found;
}

/** Light and dark, with every dark copy the same. */
function themes(values: string[] | undefined): [string, string] {
  const [light, ...dark] = values ?? [];
  expect(dark.length).toBeGreaterThan(0);
  expect(new Set(dark).size).toBe(1);
  return [light, dark[0]];
}

test("the page colours are the same in the app, the editor and the brand", () => {
  const app = defined(read("apps/desktop/src/styles/base.css"), "color");
  const copies = [defined(read("packages/editor/src/styles/theme.css"), "page-color"), defined(read("brand/tokens.css"), "sawmill-page")];
  const readme = read("brand/README.md");
  for (const name of NAMES) {
    const text = themes(app[name]);
    const background = themes(app[`${name}-bg`]);
    for (const copy of copies) {
      expect(themes(copy[name])).toEqual(text);
      expect(themes(copy[`${name}-bg`])).toEqual(background);
    }
    const row = `| ${name[0].toUpperCase()}${name.slice(1)} | \`${text[0]}\` | \`${background[0]}\` | \`${text[1]}\` | \`${background[1]}\` |`;
    expect(readme.toLowerCase()).toContain(row.toLowerCase());
  }
  themes(app["default-bg"]);
});
