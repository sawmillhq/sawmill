// A column's menu: rename it, change its type, edit a select's choices (and,
// in a project's own table, which of them finish a row) or say which database
// a relation links to, and delete it, with room for more
// items (sorting and moving, in the table). The table's column headers and a
// row's properties use it; on a row's page a column is called a property. A
// database's title column ("Name") can only be renamed and moved, as in
// Notion. A column that shows another database's relation is changed there.
import { type ReactNode, useEffect, useState } from "react";
import { Check, Trash2, X } from "lucide-react";
import type { Column, ColumnChange, DatabaseSummary } from "./api.ts";
import { TYPE_ICONS } from "./DatabaseCell.tsx";
import { COLUMN_TYPES, pillClass } from "./databases.ts";
import { useWorkspace } from "./workspace.ts";

export function ColumnMenu({
  column,
  what,
  finishing = false,
  onChange,
  onClose,
  onDelete,
  children,
}: {
  column: Column;
  /** "column" or "property", for the labels. */
  what: string;
  /** Whether a select column's choices can finish a row: the table is a project's own. */
  finishing?: boolean;
  onChange: (change: ColumnChange) => void;
  onClose: () => void;
  onDelete: () => void;
  /** Items between the types and "Delete". */
  children?: ReactNode;
}) {
  const title = column.type === "title";
  if (column.backlink)
    return (
      <>
        <div className="db-menu-note">
          {TYPE_ICONS.relation(14)}
          <span>The rows that link here from another {what}. Rename or delete it in the database it comes from.</span>
        </div>
        {children && <div className="menu-separator" role="separator" />}
        {children}
      </>
    );
  return (
    <>
      <ColumnName column={column} label={`${what[0].toUpperCase()}${what.slice(1)} name`} onRename={(name) => onChange({ name })} onDone={onClose} />
      {!title && <div className="db-menu-title">Type</div>}
      {!title && COLUMN_TYPES.map(({ type, label }) => (
        <button
          key={type}
          role="menuitemradio"
          aria-checked={column.type === type}
          className={"menu-item" + (column.type === type ? " selected" : "")}
          onClick={() => column.type !== type && onChange({ type })}
        >
          <span className="menu-check">{TYPE_ICONS[type](14)}</span>
          <span className="menu-label">{label}</span>
        </button>
      ))}
      {(column.type === "select" || column.type === "multi_select") && (
        <Choices column={column} finishing={finishing} onChange={onChange} />
      )}
      {column.type === "select" && finishing && column.options.length > 0 && (
        <FinishedChoices column={column} onChange={(finished) => onChange({ finished })} />
      )}
      {column.type === "relation" && (
        <LinkedDatabase database={column.database} onChange={(database) => onChange({ database })} />
      )}
      <div className="menu-separator" role="separator" />
      {children}
      {children && !title && <div className="menu-separator" role="separator" />}
      {!title && (
        <MenuItem
          icon={<Trash2 size={14} />}
          label={`Delete ${what}`}
          danger
          onClick={() => {
            onClose();
            onDelete();
          }}
        />
      )}
    </>
  );
}

export function MenuItem({
  icon,
  label,
  onClick,
  disabled,
  danger,
  title,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
}) {
  return (
    <button role="menuitem" className={"menu-item" + (danger ? " danger" : "")} disabled={disabled} title={title} onClick={onClick}>
      <span className="menu-check">{icon}</span>
      <span className="menu-label">{label}</span>
    </button>
  );
}

/** The column's name, renamed on Enter or when focus leaves it. */
function ColumnName({
  column,
  label,
  onRename,
  onDone,
}: {
  column: Column;
  label: string;
  onRename: (name: string) => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(column.name);
  const commit = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== column.name) onRename(trimmed);
    else setName(column.name);
  };
  return (
    <input
      className="input db-column-name"
      aria-label={label}
      value={name}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commit();
          onDone();
        }
      }}
      spellCheck={false}
    />
  );
}

/** Which database a relation column links to. */
function LinkedDatabase({ database, onChange }: { database: string | null; onChange: (database: string) => void }) {
  const workspace = useWorkspace();
  const [databases, setDatabases] = useState<DatabaseSummary[] | null>(null);
  useEffect(() => {
    let current = true;
    workspace.db
      .list()
      .then((list) => current && setDatabases(list))
      .catch(() => current && setDatabases([]));
    return () => {
      current = false;
    };
  }, [workspace]);
  return (
    <>
      <div className="db-menu-title">Links to</div>
      <select
        className="input db-linked-database"
        aria-label="Links to"
        value={database ?? ""}
        disabled={!databases}
        onChange={(e) => e.target.value && onChange(e.target.value)}
      >
        <option value="" disabled>
          {databases ? "Choose a database" : "Reading the databases…"}
        </option>
        {databases?.map((db) => (
          <option key={db.id} value={db.id}>
            {db.name || "Untitled"}
          </option>
        ))}
      </select>
    </>
  );
}

/** A select column's choices: remove one, or type a new one. A removed choice no longer finishes a row. */
function Choices({
  column,
  finishing,
  onChange,
}: {
  column: Column;
  finishing: boolean;
  onChange: (change: ColumnChange) => void;
}) {
  const options = column.options;
  const [draft, setDraft] = useState("");
  const add = () => {
    const choice = draft.trim();
    if (choice && !options.includes(choice)) onChange({ options: [...options, choice] });
    setDraft("");
  };
  const remove = (option: string) => {
    const change: ColumnChange = { options: options.filter((o) => o !== option) };
    if (finishing && column.finished.includes(option)) change.finished = column.finished.filter((f) => f !== option);
    onChange(change);
  };
  return (
    <>
      <div className="db-menu-title">Choices</div>
      <div className="db-choices">
        {options.map((option) => (
          <span key={option} className={`db-pill ${pillClass(option, column)}`}>
            {option}
            <button
              className="db-pill-remove"
              aria-label={`Remove ${option}`}
              title="Remove this choice (cells keep their value)"
              onClick={() => remove(option)}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          className="input db-choice-input"
          placeholder="Add a choice"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          onBlur={add}
          spellCheck={false}
        />
      </div>
    </>
  );
}

/**
 * Which of a select column's choices finish a row, in a project's own table:
 * rows with one are cleared after the workspace's Keep time (docsync's keep.rs).
 */
function FinishedChoices({ column, onChange }: { column: Column; onChange: (finished: string[]) => void }) {
  const finished = column.finished;
  return (
    <>
      <div className="db-menu-title">Finished when</div>
      {column.options.map((option) => {
        const on = finished.includes(option);
        return (
          <button
            key={option}
            role="menuitemcheckbox"
            aria-checked={on}
            className={"menu-item" + (on ? " selected" : "")}
            title={`Rows set to ${option} are cleared after the workspace's “Keep finished work” time`}
            onClick={() =>
              onChange(on ? finished.filter((f) => f !== option) : column.options.filter((o) => o === option || finished.includes(o)))
            }
          >
            <span className="menu-check">{on && <Check size={14} />}</span>
            <span className="menu-label">{option}</span>
          </button>
        );
      })}
    </>
  );
}
