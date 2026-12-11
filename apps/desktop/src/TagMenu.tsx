// A multi-select cell and its menu, as in Notion: find, tick or create a
// tag; drag one by its handle to change the order; and "…" opens a menu
// beside it to rename the tag, give it a colour or delete it. Renaming and
// deleting change every row that has the tag (deleting asks first).
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Ellipsis, GripVertical, Trash2 } from "lucide-react";
import type { CellValue, Column } from "./api.ts";
import { OPTION_COLORS, listOf, movedOption, pillClass, toggled } from "./databases.ts";
import { ask } from "./Dialogs.tsx";
import { Popover } from "./Popover.tsx";

/** What can be done to a column's choices, for every row. */
export interface ChoiceActions {
  rename: (option: string, to: string) => void;
  remove: (option: string) => void;
  /** null gives it back the colour its place gives it. */
  color: (option: string, color: string | null) => void;
  reorder: (options: string[]) => void;
}

export function TagCell({
  column,
  value,
  onChange,
  choices,
}: {
  column: Column;
  value: unknown;
  onChange: (value: CellValue | null) => void;
  choices?: ChoiceActions;
}) {
  const [open, setOpen] = useState(false);
  const selected = listOf(value);
  const remove = async (tag: string) => {
    // The question goes over the page, so the menu closes first.
    setOpen(false);
    const sure = await ask(`Delete “${tag}” from “${column.name}”? Every row that has it loses it.`, {
      title: "Delete option",
      okLabel: "Delete",
      danger: true,
    });
    if (sure) choices?.remove(tag);
  };
  return (
    <Popover
      label={column.name}
      open={open}
      onOpenChange={setOpen}
      trigger={(toggle, expanded) => (
        <button
          className="db-cell-input db-list-cell"
          aria-label={column.name}
          aria-haspopup="menu"
          aria-expanded={expanded}
          onClick={toggle}
        >
          {selected.map((tag) => (
            <span key={tag} className={`db-pill ${pillClass(tag, column)}`}>
              {tag}
            </span>
          ))}
        </button>
      )}
    >
      {() => (
        <TagMenu
          column={column}
          selected={selected}
          onToggle={(tag) => onChange(toggled(selected, tag))}
          choices={choices && { ...choices, remove: (tag) => void remove(tag) }}
        />
      )}
    </Popover>
  );
}

function TagMenu({
  column,
  selected,
  onToggle,
  choices,
}: {
  column: Column;
  selected: string[];
  onToggle: (tag: string) => void;
  choices?: ChoiceActions;
}) {
  const [query, setQuery] = useState("");
  // The tag whose own menu is open, and where that menu goes.
  const [editing, setEditing] = useState<{ tag: string; left: number; top: number } | null>(null);
  // A tag being dragged by its handle: where it was, where it would go, and
  // where its ghost is (the pointer, less where on the row it was taken).
  // The others move aside to make room, so the rows' middles and the step
  // from one row to the next are kept from where they were at the start.
  const [drag, setDrag] = useState<{
    from: number;
    to: number;
    middles: number[];
    step: number;
    x: number;
    y: number;
    dx: number;
    dy: number;
    width: number;
  } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const wanted = query.trim().toLowerCase();
  const matching = column.options.filter((o) => o.toLowerCase().includes(wanted));
  const canCreate = wanted !== "" && !column.options.some((o) => o.toLowerCase() === wanted);
  // Only the whole list can be put in order.
  const sortable = !!choices && wanted === "";

  const openEdit = (tag: string, button: HTMLElement) => {
    if (editing?.tag === tag) return setEditing(null);
    const row = button.closest(".tag-row")!.getBoundingClientRect();
    const menu = button.closest(".menu")!.getBoundingClientRect();
    const width = 240;
    const left = menu.right + 4 + width <= window.innerWidth ? menu.right + 4 : Math.max(4, menu.left - 4 - width);
    setEditing({ tag, left, top: Math.max(4, Math.min(row.top - 8, window.innerHeight - 480)) });
  };

  /** The place among the tags that the pointer at `y` points to: 0 to their count. */
  const placeAt = (y: number, middles: number[]) => {
    const after = middles.findIndex((middle) => y < middle);
    return after < 0 ? middles.length : after;
  };

  const startDrag = (e: ReactPointerEvent<HTMLElement>, from: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setEditing(null);
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(".tag-row") ?? [])].map((r) =>
      r.getBoundingClientRect(),
    );
    const row = rows[from];
    setDrag({
      from,
      to: from,
      middles: rows.map((r) => r.top + r.height / 2),
      step: rows.length > 1 ? rows[1].top - rows[0].top : row.height,
      x: e.clientX,
      y: e.clientY,
      dx: e.clientX - row.left,
      dy: e.clientY - row.top,
      width: row.width,
    });
  };

  const endDrag = () => {
    if (drag && choices) {
      const options = movedOption(column.options, drag.from, drag.to);
      if (options.join("\n") !== column.options.join("\n")) choices.reorder(options);
    }
    setDrag(null);
  };

  return (
    <>
      <input
        className="input db-list-find"
        placeholder="Search for an option…"
        aria-label="Search for an option"
        value={query}
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (canCreate) onToggle(query.trim());
          else if (matching.length > 0) onToggle(matching[0]);
          else return;
          setQuery("");
        }}
      />
      <div className="db-menu-title">Select an option or create one</div>
      <div className="db-list-items" ref={list}>
        {matching.map((tag, index) => {
          const ticked = selected.includes(tag);
          // Where the dragged tag would end up; the tags between move a row to make room.
          const shift = drag ? shiftOf(index, drag.from, drag.to > drag.from ? drag.to - 1 : drag.to) : 0;
          return (
            <div
              key={tag}
              className={
                "tag-row" +
                (drag ? " moving" : "") +
                (drag?.from === index ? " dragging" : "") +
                (editing?.tag === tag ? " editing" : "")
              }
              style={shift && drag ? { transform: `translateY(${shift * drag.step}px)` } : undefined}
            >
              {sortable && (
                <span
                  className="tag-handle"
                  title="Drag to change the order"
                  aria-hidden
                  onPointerDown={(e) => startDrag(e, index)}
                  onPointerMove={(e) =>
                    drag && setDrag({ ...drag, to: placeAt(e.clientY, drag.middles), x: e.clientX, y: e.clientY })
                  }
                  onPointerUp={endDrag}
                  onPointerCancel={() => setDrag(null)}
                >
                  <GripVertical size={14} />
                </span>
              )}
              <button
                role="menuitemcheckbox"
                aria-checked={ticked}
                className="menu-item tag-choice"
                onClick={() => onToggle(tag)}
              >
                <span className="menu-label">
                  <span className={`db-pill ${pillClass(tag, column)}`}>{tag}</span>
                </span>
                {ticked && <Check size={14} className="tag-ticked" aria-hidden />}
              </button>
              {choices && (
                <button
                  className="icon-button tag-more"
                  title={`Rename, colour or delete “${tag}”`}
                  aria-label={`Edit ${tag}`}
                  aria-expanded={editing?.tag === tag}
                  onClick={(e) => openEdit(tag, e.currentTarget)}
                >
                  <Ellipsis size={14} />
                </button>
              )}
            </div>
          );
        })}
        {canCreate && (
          <button
            role="menuitem"
            className="menu-item"
            onClick={() => {
              onToggle(query.trim());
              setQuery("");
            }}
          >
            <span className="menu-label">
              Create <span className="db-pill color-default">{query.trim()}</span>
            </span>
          </button>
        )}
        {column.options.length === 0 && !canCreate && (
          <p className="db-list-empty muted small">No options yet: type one.</p>
        )}
      </div>
      {drag && (
        <div
          className="tag-row tag-ghost"
          style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.width }}
          aria-hidden
        >
          <span className="tag-handle">
            <GripVertical size={14} />
          </span>
          <span className="menu-item tag-choice">
            <span className={`db-pill ${pillClass(matching[drag.from], column)}`}>{matching[drag.from]}</span>
          </span>
        </div>
      )}
      {editing && choices && (
        <TagEditMenu
          key={editing.tag}
          tag={editing.tag}
          column={column}
          place={editing}
          choices={choices}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** A tag's own menu, beside the list: its name, "Delete" and its colour. */
function TagEditMenu({
  tag,
  column,
  place,
  choices,
  onClose,
}: {
  tag: string;
  column: Column;
  place: { left: number; top: number };
  choices: ChoiceActions;
  onClose: () => void;
}) {
  const [name, setName] = useState(tag);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => input.current?.select(), []);
  const current = column.colors[tag] ?? null;

  // The name is saved once, however the menu closes: Enter, a click away,
  // or the menu around it closing. "Delete" saves nothing.
  const done = useRef(false);
  const save = useRef(() => {});
  save.current = () => {
    const to = name.trim();
    // As in Notion, two options can't have one name: the old name stays.
    if (done.current || !to || to === tag || column.options.includes(to)) return;
    done.current = true;
    choices.rename(tag, to);
  };
  useEffect(() => () => save.current(), []);

  // A click anywhere else closes this menu, but not the list beside it; its
  // own "…" button toggles it shut by itself.
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Element;
      if (root.current?.contains(target) || target.closest?.('.tag-more[aria-expanded="true"]')) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointer, true);
    return () => document.removeEventListener("pointerdown", onPointer, true);
  }, [onClose]);

  return (
    <div
      ref={root}
      className="menu db-column-menu tag-edit-menu"
      role="menu"
      aria-label={`Option ${tag}`}
      style={{ left: place.left, top: place.top }}
    >
      <input
        ref={input}
        className="input db-column-name"
        aria-label="Option name"
        value={name}
        spellCheck={false}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) onClose();
        }}
      />
      <button
        role="menuitem"
        className="menu-item danger"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          done.current = true;
          onClose();
          choices.remove(tag);
        }}
      >
        <span className="menu-check">
          <Trash2 size={14} />
        </span>
        <span className="menu-label">Delete</span>
      </button>
      <div className="menu-separator" role="separator" />
      <div className="db-menu-title">Colors</div>
      {OPTION_COLORS.map(({ color, label }) => (
        <button
          key={color}
          role="menuitemradio"
          aria-checked={current === color}
          className="menu-item"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => choices.color(tag, color)}
        >
          <span className="menu-check">
            <span className={`tag-swatch db-pill color-${color}`} />
          </span>
          <span className="menu-label">{label}</span>
          {current === color && <Check size={14} className="tag-ticked" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

/** How many rows the tag at `index` moves while the one at `from` is dragged to `to`. */
function shiftOf(index: number, from: number, to: number): number {
  if (from < index && index <= to) return -1;
  if (to <= index && index < from) return 1;
  return 0;
}
