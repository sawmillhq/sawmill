// The commands for a workspace's databases (src-tauri/src/databases.rs), and what they read and write.
import type { Call } from "./api.ts";

/**
 * What a database column holds; see docsync::database. "title" is a
 * database's title column: one per database, whose cell is the row page's
 * title. The times are the row's own and can't be set.
 */
export type ColumnType =
  | "title"
  | "text"
  | "number"
  | "checkbox"
  | "select"
  | "multi_select"
  | "date"
  | "url"
  | "relation"
  | "created_time"
  | "edited_time";

/**
 * A cell's stored value: a string (text, url, select, "YYYY-MM-DD" date),
 * number (also a time, in milliseconds), boolean, or a list of strings
 * (a multi-select's choices, a relation's row ids).
 */
export type CellValue = string | number | boolean | string[];

export interface DatabaseSummary {
  id: string;
  name: string;
  columns: number;
  rows: number;
}

export interface Column {
  id: string;
  name: string;
  type: ColumnType;
  /** Sort key for the column order; null sorts last. */
  position: number | null;
  /** The choices of a select or multi-select column. */
  options: string[];
  /** The colours given to choices, by choice; see OPTION_COLORS in databases.ts. */
  colors: Record<string, string>;
  /** The database whose rows a relation column's cells are. */
  database: string | null;
  /** A select column's choices that finish a row, in a project's own table: such rows are cleared after its Keep time. */
  finished: string[];
  /**
   * A relation column of another database (or this one) that links here,
   * shown with the rows that link to each row. Its cells can be set; its
   * name and type are changed over there.
   */
  backlink: boolean;
}

/** A database that relation columns link to, with its rows' titles. */
export interface Related {
  name: string;
  rows: { id: string; name: string }[];
}

export interface Row {
  id: string;
  /** Sort key for the row order (the order a database's `rows` are in); null sorts last. */
  position: number | null;
  /** Sort keys in views ordered by hand (a board's cards), by view id; see boards.ts. */
  positions: Record<string, number>;
  /**
   * Keyed by column id; an empty cell has no key. May hold cells of removed
   * columns, or a value of another type than its column's after a type change.
   */
  cells: Record<string, unknown>;
}

export interface Database {
  id: string;
  name: string;
  /** In display order. */
  columns: Column[];
  /** In display order. */
  rows: Row[];
  /** The databases its relation columns link to, by id. */
  related: Record<string, Related>;
  /** The project whose own table this is: only then do its select columns have finished choices. */
  project: string | null;
  /** The database's folder on disk. */
  path: string;
}

export interface ColumnChange {
  name?: string;
  type?: ColumnType;
  position?: number;
  options?: string[];
  /** The database a relation column links to. */
  database?: string;
  /** A select column's finished choices; [] for none. Only in a project's own table. */
  finished?: string[];
}

/** The workspace's databases: their columns and rows. */
export function databaseApi(call: Call) {
  return {
    list: () => call<DatabaseSummary[]>("list_databases"),
    read: (id: string) => call<Database>("read_database", { id }),
    /** A new database with one text column, "Name". */
    create: (name: string) => call<string>("create_database", { name }),
    rename: (id: string, name: string) => call<void>("rename_database", { id, name }),
    remove: (id: string) => call<void>("delete_database", { id }),
    addColumn: (db: string, name: string, type: ColumnType) => call<string>("add_column", { db, name, kind: type }),
    updateColumn: (db: string, column: string, change: ColumnChange) =>
      call<void>("update_column", {
        db,
        column,
        name: change.name ?? null,
        kind: change.type ?? null,
        position: change.position ?? null,
        options: change.options ?? null,
        database: change.database ?? null,
        finished: change.finished ?? null,
      }),
    deleteColumn: (db: string, column: string) => call<void>("delete_column", { db, column }),
    addRow: (db: string) => call<string>("add_row", { db }),
    /** null empties the cell. A select value that isn't a choice yet becomes one. */
    setCell: (db: string, row: string, column: string, value: CellValue | null) =>
      call<void>("set_cell", { db, row, column, value }),
    /** Rename a select or multi-select choice in the column and every row; null removes it from both. */
    changeOption: (db: string, column: string, option: string, to: string | null) =>
      call<void>("change_option", { db, column, option, to }),
    /** Give a choice a colour; null gives it back the one its place gives it. */
    setOptionColor: (db: string, column: string, option: string, color: string | null) =>
      call<void>("set_option_color", { db, column, option, color }),
    /** Put rows at positions in a view ordered by hand, by row id. */
    setRowPositions: (db: string, view: string, positions: Record<string, number>) =>
      call<void>("set_row_positions", { db, view, positions }),
    deleteRow: (db: string, row: string) => call<void>("delete_row", { db, row }),
  };
}
