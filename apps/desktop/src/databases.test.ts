import { expect, test } from "vitest";
import type { Column, Row } from "./api.ts";
import {
  cellText,
  fits,
  listOf,
  movedOption,
  movedPosition,
  pillClass,
  renamedColors,
  newColumnName,
  parseCell,
  renamedOptions,
  sortRows,
  toggled,
  withChoice,
} from "./databases.ts";

const row = (id: string, cells: Row["cells"] = {}): Row => ({ id, cells, position: null, positions: {} });
const col = (id: string, position: number | null, extra: Partial<Column> = {}): Column => ({
  id,
  name: id,
  type: "text",
  position,
  options: [],
  colors: {},
  database: null,
  finished: [],
  backlink: false,
  ...extra,
});

test("typing into a cell stores a value of the column's type, or says why not", () => {
  expect(parseCell("number", " 1,250.5 ")).toEqual({ value: 1250.5 });
  expect(parseCell("number", "abc")).toEqual({ error: "“abc” isn't a number." });
  expect(parseCell("date", "2026-11-25")).toEqual({ value: "2026-11-25" });
  expect(parseCell("date", "tomorrow")).toHaveProperty("error");
  expect(parseCell("text", "  keeps spaces ")).toEqual({ value: "  keeps spaces " });
  expect(parseCell("url", " https://x.dev ")).toEqual({ value: "https://x.dev" });
  expect(parseCell("text", "   ")).toEqual({ value: null });
  expect(parseCell("checkbox", "Yes")).toEqual({ value: true });
});

test("values of another type show as they are", () => {
  expect(fits("number", "3")).toBe(false);
  expect(fits("checkbox", false)).toBe(true);
  expect(cellText(3)).toBe("3");
  expect(cellText(undefined)).toBe("");
  expect(cellText({ a: 1 })).toBe('{"a":1}');
});

test("sorting puts empty cells last both ways, numbers by value and choices in their order", () => {
  const rows: Row[] = [row("a", { n: 10, s: "Done" }), row("b"), row("c", { n: 9, s: "Todo" })];
  const n = col("n", 0, { type: "number" });
  expect(sortRows(rows, n, "asc").map((r) => r.id)).toEqual(["c", "a", "b"]);
  expect(sortRows(rows, n, "desc").map((r) => r.id)).toEqual(["a", "c", "b"]);
  const s = col("s", 1, { type: "select", options: ["Todo", "Done"] });
  expect(sortRows(rows, s, "asc").map((r) => r.id)).toEqual(["c", "a", "b"]);
  const text: Row[] = [row("x", { t: "item 10" }), row("y", { t: "Item 9" })];
  expect(sortRows(text, col("t", 0), "asc").map((r) => r.id)).toEqual(["y", "x"]);
});

test("moving a column changes only its position, to between its new neighbours", () => {
  const columns = [col("a", 0), col("b", 1), col("c", 2)];
  expect(movedPosition(columns, 2, 0)).toBe(-1); // c to the front
  expect(movedPosition(columns, 0, 1)).toBe(1.5); // a between b and c
  expect(movedPosition(columns, 0, 2)).toBe(3); // a to the end
  expect(movedPosition(columns, 1, 0)).toBe(-1);
  // Columns without a position count as one after the one before.
  expect(movedPosition([col("a", 0), col("b", null), col("c", null)], 0, 2)).toBe(3);
});

test("new columns get a free name, and choices a stable colour", () => {
  expect(newColumnName([col("Name", 0)])).toBe("Column 2");
  expect(newColumnName([{ ...col("x", 0), name: "Column 2" }, col("y", 1)])).toBe("Column 3");
  // A choice's own colour comes from its text, so a new order keeps it.
  const auto = pillClass("Idea", { colors: {} });
  expect(auto).toMatch(/^color-(gray|brown|orange|yellow|green|blue|purple|pink|red)$/);
  expect(auto).not.toBe("color-default");
  expect(pillClass("Idea", { colors: {} })).toBe(auto);
});

test("tags and links are lists of different strings, toggled one at a time", () => {
  expect(fits("multi_select", ["a", "b"])).toBe(true);
  expect(fits("relation", ["a", "a"])).toBe(false);
  expect(fits("multi_select", [])).toBe(false);
  expect(fits("created_time", 1_800_000_000_000)).toBe(true);
  expect(cellText(["a", "b"])).toBe("a, b");
  // A select retyped as multi-select keeps its value as one tag.
  expect(listOf("Todo")).toEqual(["Todo"]);
  expect(listOf(undefined)).toEqual([]);
  expect(toggled(["a"], "b")).toEqual(["a", "b"]);
  expect(toggled(["a", "b"], "a")).toEqual(["b"]);
  expect(toggled(["a"], "a")).toBeNull();
});

test("linked rows sort by their titles", () => {
  const project = col("p", null, { type: "relation", database: "projects" });
  const related = {
    projects: {
      name: "Projects",
      rows: [
        { id: "x", name: "Website" },
        { id: "y", name: "App" },
      ],
    },
  };
  const rows = [row("1", { p: ["x"] }), row("2", {}), row("3", { p: ["y", "gone"] })];
  expect(sortRows(rows, project, "asc", related).map((r) => r.id)).toEqual(["3", "1", "2"]);
});

test("a choice renamed or removed changes the column and the cells that have it", () => {
  expect(renamedOptions(["web", "urgent", "site"], "web", "site")).toEqual(["site", "urgent"]);
  expect(renamedOptions(["web", "urgent"], "web", null)).toEqual(["urgent"]);
  expect(withChoice(["web", "site"], "web", "site")).toEqual(["site"]);
  expect(withChoice(["web"], "web", null)).toBeUndefined();
  expect(withChoice("web", "web", "www")).toBe("www");
  const other = ["urgent"];
  expect(withChoice(other, "web", null)).toBe(other);
});

test("options are moved, coloured, and keep their colour when renamed", () => {
  expect(movedOption(["a", "b", "c"], 0, 3)).toEqual(["b", "c", "a"]);
  expect(movedOption(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  expect(movedOption(["a", "b", "c"], 1, 2)).toEqual(["a", "b", "c"]);
  const column = { options: ["a", "b"], colors: { b: "purple", a: "default" } };
  expect(pillClass("b", column)).toBe("color-purple");
  expect(pillClass("a", column)).toBe("color-default");
  expect(pillClass("x", { colors: { x: "teal" } })).toBe(pillClass("x", { colors: {} }));
  expect(renamedColors({ b: "purple" }, "b", "c")).toEqual({ c: "purple" });
  expect(renamedColors({ b: "purple" }, "b", null)).toEqual({});
});
