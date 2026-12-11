// A database cell, editable in place: in the table view and in a row's
// properties. Each column type gets its own control.
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import {
  ArrowUpRight,
  Calendar,
  CaseSensitive,
  Check,
  CircleChevronDown,
  Clock,
  ExternalLink,
  Hash,
  History,
  Link,
  SquareCheck,
  Tags,
  Type,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { CellValue, Column, ColumnType, Related } from "./api.ts";
import { cellText, fits, listOf, parseCell, pillClass, rowName, timeText, toggled } from "./databases.ts";
import { Popover } from "./Popover.tsx";
import { type ChoiceActions, TagCell } from "./TagMenu.tsx";

export const TYPE_ICONS: Record<ColumnType, (size: number) => ReactNode> = {
  title: (s) => <CaseSensitive size={s} aria-hidden />,
  text: (s) => <Type size={s} aria-hidden />,
  number: (s) => <Hash size={s} aria-hidden />,
  select: (s) => <CircleChevronDown size={s} aria-hidden />,
  multi_select: (s) => <Tags size={s} aria-hidden />,
  checkbox: (s) => <SquareCheck size={s} aria-hidden />,
  date: (s) => <Calendar size={s} aria-hidden />,
  url: (s) => <Link size={s} aria-hidden />,
  relation: (s) => <ArrowUpRight size={s} aria-hidden />,
  created_time: (s) => <Clock size={s} aria-hidden />,
  edited_time: (s) => <History size={s} aria-hidden />,
};

const MISMATCH = "Stored as another type; editing replaces it";

export function Cell({
  column,
  value,
  related,
  onChange,
  choices,
  onError,
  onEnter,
}: {
  column: Column;
  value: unknown;
  /** The databases relation columns link to, by id. */
  related: Record<string, Related>;
  onChange: (value: CellValue | null) => void;
  /** Rename, colour, order or remove a multi-select's choices; without it, they can only be ticked. */
  choices?: ChoiceActions;
  onError: (message: string) => void;
  onEnter: (from: HTMLElement) => void;
}) {
  const empty = value === undefined || value === null;
  const mismatch = !empty && !fits(column.type, value);
  switch (column.type) {
    case "created_time":
    case "edited_time":
      return (
        <span className="db-cell-input db-time" aria-label={column.name}>
          {typeof value === "number" ? timeText(value) : ""}
        </span>
      );
    case "multi_select":
      return <TagCell column={column} value={value} onChange={onChange} choices={choices} />;
    case "relation": {
      const target = column.database ? related[column.database] : undefined;
      if (!target)
        return (
          <span className="db-cell-input db-time muted" aria-label={column.name}>
            {column.database ? "That database is gone" : "Choose a database in the menu"}
          </span>
        );
      return (
        <ListCell
          column={column}
          value={value}
          items={target.rows.map((r) => ({ id: r.id, label: r.name || "Untitled" }))}
          // A link to a row that's gone isn't shown (it stays in the file).
          label={(id) => rowName(target, id)}
          empty={`“${target.name || "Untitled"}” has no rows yet.`}
          onChange={onChange}
        />
      );
    }
    case "checkbox":
      return (
        <input
          type="checkbox"
          className="db-cell-input db-checkbox"
          aria-label={column.name}
          title={mismatch ? `${MISMATCH}: ${cellText(value)}` : undefined}
          checked={value === true}
          // Unticked is an empty cell, so files only hold what was ticked.
          onChange={(e) => onChange(e.target.checked ? true : null)}
        />
      );
    case "select": {
      const current = empty ? "" : cellText(value);
      const choices = current && !column.options.includes(current) ? [...column.options, current] : column.options;
      return (
        <select
          className={"db-cell-input db-select" + (current ? ` db-pill ${pillClass(current, column)}` : "")}
          aria-label={column.name}
          value={current}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="" />
          {choices.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }
    case "date":
      if (!mismatch)
        return (
          <input
            type="date"
            className="db-cell-input db-date"
            aria-label={column.name}
            value={empty ? "" : String(value)}
            onChange={(e) => {
              // Typing a date fires a change per part; store complete dates only.
              const v = e.target.value;
              if (v === "" || fits("date", v)) onChange(v || null);
            }}
          />
        );
      break;
  }
  return (
    <TextCell
      column={column}
      value={value}
      mismatch={mismatch}
      onChange={onChange}
      onError={onError}
      onEnter={onEnter}
    />
  );
}

/**
 * The rows a relation links to, as pills; a click opens a menu to find
 * and tick them.
 */
function ListCell({
  column,
  value,
  items,
  label,
  empty,
  onChange,
}: {
  column: Column;
  value: unknown;
  /** What can be ticked, in order. */
  items: { id: string; label: string }[];
  /** An item's text in the cell; null hides it. */
  label: (id: string) => string | null;
  /** Shown in the menu when there's nothing to tick. */
  empty: string;
  onChange: (value: CellValue | null) => void;
}) {
  const selected = listOf(value);
  const shown = selected.flatMap((id) => {
    const text = label(id);
    return text === null ? [] : [{ id, text }];
  });
  return (
    <Popover
      label={column.name}
      trigger={(toggle, expanded) => (
        <button
          className="db-cell-input db-list-cell"
          aria-label={column.name}
          aria-haspopup="menu"
          aria-expanded={expanded}
          onClick={toggle}
        >
          {shown.map(({ id, text }) => (
            <span key={id} className="db-pill db-link-pill">
              {text}
            </span>
          ))}
        </button>
      )}
    >
      {() => <ListMenu items={items} selected={selected} empty={empty} onToggle={(id) => onChange(toggled(selected, id))} />}
    </Popover>
  );
}

/** A relation cell's menu: a field to find a row, and an item per row. */
function ListMenu({
  items,
  selected,
  empty,
  onToggle,
}: {
  items: { id: string; label: string }[];
  selected: string[];
  empty: string;
  onToggle: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const matching = items.filter((i) => i.label.toLowerCase().includes(wanted));
  return (
    <>
      <input
        className="input db-list-find"
        placeholder="Find a row"
        aria-label="Find a row"
        value={query}
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing || matching.length === 0) return;
          e.preventDefault();
          onToggle(matching[0].id);
          setQuery("");
        }}
      />
      {items.length === 0 && <p className="db-list-empty muted small">{empty}</p>}
      <div className="db-list-items">
        {matching.map((item) => {
          const ticked = selected.includes(item.id);
          return (
            <button
              key={item.id}
              role="menuitemcheckbox"
              aria-checked={ticked}
              className="menu-item"
              onClick={() => onToggle(item.id)}
            >
              <span className="menu-check">{ticked && <Check size={14} />}</span>
              <span className="menu-label">
                <span className="db-pill db-link-pill">{item.label}</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Text, numbers and links, and any value of another type than its column's. */
function TextCell({
  column,
  value,
  mismatch,
  onChange,
  onError,
  onEnter,
}: {
  column: Column;
  value: unknown;
  mismatch: boolean;
  onChange: (value: CellValue | null) => void;
  onError: (message: string) => void;
  onEnter: (from: HTMLElement) => void;
}) {
  // What's typed while the cell has focus; null when it hasn't. A reload
  // meanwhile (a sync, the save of another cell) leaves it alone.
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const stored = cellText(value);

  const commit = () => {
    const text = draft;
    setDraft(null);
    if (cancelled.current || text === null || text === stored) {
      cancelled.current = false;
      return;
    }
    const parsed = parseCell(column.type, text);
    if ("error" in parsed) onError(parsed.error);
    else onChange(parsed.value);
  };

  const link = column.type === "url" && !mismatch && stored;
  return (
    <div className="db-text-cell">
      <input
        className={"db-cell-input" + (mismatch && draft === null ? " db-mismatch" : "")}
        aria-label={column.name}
        title={mismatch ? MISMATCH : undefined}
        inputMode={column.type === "number" ? "decimal" : undefined}
        value={draft ?? stored}
        onFocus={() => setDraft(stored)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            const from = e.currentTarget;
            from.blur();
            onEnter(from);
          } else if (e.key === "Escape") {
            e.stopPropagation();
            cancelled.current = true;
            e.currentTarget.blur();
          }
        }}
        spellCheck={column.type === "text" || column.type === "title"}
      />
      {link && draft === null && (
        <button
          className="icon-button db-open-link"
          title={`Open ${stored}`}
          aria-label="Open link"
          onClick={() => openUrl(stored).catch(() => onError(`Couldn't open ${stored}`))}
        >
          <ExternalLink size={13} />
        </button>
      )}
    </div>
  );
}
