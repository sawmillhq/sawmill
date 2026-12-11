// What the table view does with cell values and column order, kept apart
// from React so it can be tested. The stored format is in docsync::database.
import type { CellValue, Column, ColumnType, Related, Row } from "./api.ts";

/** The types a column can be given; the title column's is its own. */
export const COLUMN_TYPES: { type: ColumnType; label: string }[] = [
  { type: "text", label: "Text" },
  { type: "number", label: "Number" },
  { type: "select", label: "Select" },
  { type: "multi_select", label: "Multi-select" },
  { type: "checkbox", label: "Checkbox" },
  { type: "date", label: "Date" },
  { type: "url", label: "URL" },
  { type: "relation", label: "Relation" },
  { type: "created_time", label: "Created time" },
  { type: "edited_time", label: "Edited time" },
];

/** Whether a column's cells are the row's own (its times), shown but never set. */
export const isComputed = (type: ColumnType) => type === "created_time" || type === "edited_time";

/** Whether a column's cells are lists: tags, or linked rows. */
export const isList = (type: ColumnType) => type === "multi_select" || type === "relation";

export const typeLabel = (type: ColumnType) =>
  type === "title" ? "Name" : (COLUMN_TYPES.find((t) => t.type === type)?.label ?? type);

/** Whether `value` is stored the way a column of `type` stores it. */
export function fits(type: ColumnType, value: unknown): value is CellValue {
  switch (type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "checkbox":
      return typeof value === "boolean";
    case "date":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    case "multi_select":
    case "relation":
      return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.every((v, i) => typeof v === "string" && v !== "" && value.indexOf(v) === i)
      );
    case "created_time":
    case "edited_time":
      return typeof value === "number" && Number.isFinite(value);
    default:
      return typeof value === "string" && value !== "";
  }
}

/**
 * A cell as text in an input. A value of another type (after the column's
 * type changed, or a hand edit) shows as it is, so nothing looks lost.
 */
export function cellText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.join(", ");
  return JSON.stringify(value);
}

/**
 * The items of a list cell (tags, linked row ids). A single string (a
 * select retyped as multi-select) is one item, so nothing looks lost.
 */
export function listOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string" && v !== "");
  return typeof value === "string" && value !== "" ? [value] : [];
}

/** A select or multi-select cell with the choice `option` renamed to `to`, or removed with null. */
export function withChoice(value: unknown, option: string, to: string | null): unknown {
  if (value === option) return to ?? undefined;
  if (!Array.isArray(value) || !value.includes(option)) return value;
  const next = [...new Set(value.flatMap((v) => (v === option ? (to === null ? [] : [to]) : [v])))];
  return next.length ? next : undefined;
}

/** A column's choices with `option` renamed (merged into one it has already) or removed. */
export function renamedOptions(options: string[], option: string, to: string | null): string[] {
  return [...new Set(options.flatMap((o) => (o === option ? (to === null ? [] : [to]) : [o])))];
}

/** A column's colours with `option`'s moved to `to`, or dropped with null. */
export function renamedColors(colors: Record<string, string>, option: string, to: string | null) {
  const { [option]: color, ...rest } = colors;
  return color && to !== null && !(to in rest) ? { ...rest, [to]: color } : rest;
}

/** `options` with the one at `from` put at place `to` (0 to their count, counted before the move). */
export function movedOption(options: string[], from: number, to: number): string[] {
  const next = options.filter((_, i) => i !== from);
  next.splice(to > from ? to - 1 : to, 0, options[from]);
  return next;
}

/** A list with `item` added, or taken out when it's there; null when that empties it. */
export function toggled(list: string[], item: string): string[] | null {
  const next = list.includes(item) ? list.filter((i) => i !== item) : [...list, item];
  return next.length ? next : null;
}

/** A linked row's title, or null for a row that's gone. */
export function rowName(related: Related | undefined, id: string): string | null {
  const row = related?.rows.find((r) => r.id === id);
  return row ? row.name || "Untitled" : null;
}

/** A row's created or edited time, the way this device writes it. */
export function timeText(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** A cell as words, for sorting: linked rows by their titles, times by number. */
export function sortKey(column: Column, value: unknown, related: Record<string, Related>): unknown {
  if (column.type === "relation") {
    const names = listOf(value).map((id) => rowName(related[column.database ?? ""], id));
    return names.filter((n) => n !== null).join(", ") || undefined;
  }
  if (column.type === "multi_select") return listOf(value).join(", ") || undefined;
  return value;
}

/**
 * What typing `text` into a cell of `type` stores: null empties the cell,
 * and text that isn't a valid value gives an error to show.
 */
export function parseCell(type: ColumnType, text: string): { value: CellValue | null } | { error: string } {
  const trimmed = text.trim();
  if (trimmed === "") return { value: null };
  switch (type) {
    case "number": {
      const n = Number(trimmed.replace(/,/g, ""));
      return Number.isFinite(n) ? { value: n } : { error: `“${trimmed}” isn't a number.` };
    }
    case "checkbox":
      return { value: ["true", "yes", "1", "x"].includes(trimmed.toLowerCase()) };
    case "date":
      return fits("date", trimmed) ? { value: trimmed } : { error: `“${trimmed}” isn't a date (YYYY-MM-DD).` };
    case "text":
    case "title":
      // Text keeps its spaces; only an all-blank cell is empty.
      return { value: text };
    default:
      return { value: trimmed };
  }
}

type SortDirection = "asc" | "desc";
export interface Sort {
  column: string;
  direction: SortDirection;
}

/** Empty cells last in either direction; numbers by value, text naturally. */
export function sortRows(
  rows: Row[],
  column: Column,
  direction: SortDirection,
  related: Record<string, Related> = {},
): Row[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const sign = direction === "asc" ? 1 : -1;
  const empty = (v: unknown) => v === undefined || v === null || v === "";
  return [...rows].sort((a, b) => {
    const x = sortKey(column, a.cells[column.id], related);
    const y = sortKey(column, b.cells[column.id], related);
    if (empty(x) || empty(y)) return empty(x) === empty(y) ? 0 : empty(x) ? 1 : -1;
    if (typeof x === "number" && typeof y === "number") return sign * (x - y);
    if (typeof x === "boolean" && typeof y === "boolean") return sign * (Number(x) - Number(y));
    if (column.type === "select") {
      // In the order of the choices, like Notion.
      const i = column.options.indexOf(String(x));
      const j = column.options.indexOf(String(y));
      if (i !== j) return sign * ((i < 0 ? Infinity : i) - (j < 0 ? Infinity : j) || 0);
    }
    return sign * collator.compare(cellText(x), cellText(y));
  });
}

/**
 * The position that puts the column at `from` at index `to` instead, between
 * its new neighbours, so only that column's position changes. Columns
 * without a position count as one after the one before them.
 */
export function movedPosition(columns: Column[], from: number, to: number): number {
  const positions: number[] = [];
  for (const c of columns) positions.push(c.position ?? (positions.length ? positions[positions.length - 1] + 1 : 0));
  const others = positions.filter((_, i) => i !== from);
  const before = others[to - 1];
  const after = others[to];
  if (before === undefined && after === undefined) return 0;
  if (before === undefined) return after - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

/** A name for a new column that no other column has: "Column 2", "Column 3", ... */
export function newColumnName(columns: Column[]): string {
  const taken = new Set(columns.map((c) => c.name));
  for (let n = columns.length + 1; ; n++) if (!taken.has(`Column ${n}`)) return `Column ${n}`;
}

/** The colours a choice can be given, as in Notion: the brand's page colours. */
export const OPTION_COLORS = [
  { color: "default", label: "Default" },
  { color: "gray", label: "Gray" },
  { color: "brown", label: "Brown" },
  { color: "orange", label: "Orange" },
  { color: "yellow", label: "Yellow" },
  { color: "green", label: "Green" },
  { color: "blue", label: "Blue" },
  { color: "purple", label: "Purple" },
  { color: "pink", label: "Pink" },
  { color: "red", label: "Red" },
] as const;

/**
 * The colour of a choice's pill, as a class: the one it was given, else
 * one of the eight bright ones from its text, so a choice keeps its colour
 * when the choices are put in another order.
 */
export function pillClass(option: string, column: Pick<Column, "colors">): string {
  const given = column.colors[option];
  if (OPTION_COLORS.some((c) => c.color === given)) return `color-${given}`;
  const bright = OPTION_COLORS.slice(2);
  let hash = 0;
  for (const ch of option) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `color-${bright[hash % bright.length].color}`;
}

/** How a row opens: beside the database, in the side pane ("peek"), or as the page in place of it. */
export type OpenMode = "peek" | "page";
