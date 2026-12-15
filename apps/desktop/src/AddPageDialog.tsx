// What "+" in the sidebar adds, as Notion asks: an empty page, an empty
// database, or a page showing a database that's already in the workspace.
// ⌘N skips it and makes a page.
import { FileText, Search as SearchIcon, Sheet, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { type DatabaseSummary, type FolderInfo, type PageSummary, failed, spaceApi } from "./api.ts";

export type AddChoice = { kind: "page" } | { kind: "database"; existing: DatabaseSummary | null };

/** The databases whose name has `query` in it, in the order listed. */
export function matchingDatabases(list: DatabaseSummary[], query: string): DatabaseSummary[] {
  const q = query.trim().toLowerCase();
  return q ? list.filter((d) => (d.name || "Untitled").toLowerCase().includes(q)) : list;
}

/** The dialog for "+" in the sidebar: `ask` opens it for a place, `dialog` shows it. */
export function useAddPage({
  spaces,
  pages,
  folders,
  create,
  onError,
}: {
  spaces: { path: string; name: string }[];
  pages: Record<string, PageSummary[]>;
  folders: Record<string, FolderInfo[]>;
  create: (
    space: string,
    parent: string | null,
    title?: string,
    kind?: "page" | "database",
    database?: string | null,
    folder?: string | null,
  ) => Promise<void>;
  onError: (message: string) => void;
}): { ask: (space: string, parent: string | null, folder?: string) => void; dialog: ReactNode } {
  const [at, setAt] = useState<{ space: string; parent: string | null; folder: string | null } | null>(null);
  const where = at
    ? at.parent
      ? (pages[at.space]?.find((p) => p.id === at.parent)?.title ?? "")
      : at.folder
        ? (folders[at.space]?.find((f) => f.id === at.folder)?.name ?? "")
        : (spaces.find((w) => w.path === at.space)?.name ?? "")
    : "";
  const dialog = at && (
    <AddPageDialog
      space={at.space}
      where={where}
      onChoose={(choice) =>
        void (choice.kind === "page"
          ? create(at.space, at.parent, "", "page", null, at.folder)
          : create(at.space, at.parent, choice.existing?.name ?? "", "database", choice.existing?.id ?? null, at.folder))
      }
      onClose={() => setAt(null)}
      onError={onError}
    />
  );
  return { ask: (space, parent, folder) => setAt({ space, parent, folder: folder ?? null }), dialog };
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function AddPageDialog({
  space,
  where,
  onChoose,
  onClose,
  onError,
}: {
  /** The workspace's folder: its databases are offered. */
  space: string;
  /** What the new page goes in: the workspace's name, the folder's, or the parent page's title. */
  where: string;
  onChoose: (choice: AddChoice) => void;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [list, setList] = useState<DatabaseSummary[] | null>(null);
  useEffect(() => {
    spaceApi(space)
      .db.list()
      .then(setList)
      .catch((e) => onError(failed("list the databases", e)));
  }, [space, onError]);

  const shown = matchingDatabases(list ?? [], query);
  const choose = (choice: AddChoice) => {
    onClose();
    onChoose(choice);
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="dialog add-page"
        role="dialog"
        aria-label={`Add to ${where}`}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="add-page-head">
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
          <span className="add-page-where">
            Add to <strong>{where || "Untitled"}</strong>
          </span>
        </div>
        <div className="add-page-body">
          <div className="add-page-new">
            <button className="add-page-card" autoFocus onClick={() => choose({ kind: "page" })}>
              <FileText size={18} aria-hidden />
              <span className="add-page-card-title">Empty page</span>
              <span className="muted small">Notes, plans, anything</span>
            </button>
            <button className="add-page-card" onClick={() => choose({ kind: "database", existing: null })}>
              <Sheet size={18} aria-hidden />
              <span className="add-page-card-title">Empty database</span>
              <span className="muted small">A table, and boards to add</span>
            </button>
          </div>
          {list && list.length > 0 && (
            <>
              <div className="add-page-section">
                <h3>Databases in this workspace</h3>
                <label className="add-page-search">
                  <SearchIcon size={14} aria-hidden />
                  <input
                    className="add-page-search-input"
                    placeholder="Search"
                    aria-label="Search the databases"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && shown[0]) choose({ kind: "database", existing: shown[0] });
                    }}
                  />
                </label>
              </div>
              <p className="muted small add-page-note">A new page that shows it: its rows stay the same everywhere.</p>
              <div className="add-page-list">
                {shown.map((d) => (
                  <button key={d.id} className="add-page-card" onClick={() => choose({ kind: "database", existing: d })}>
                    <Sheet size={16} aria-hidden />
                    <span className="add-page-card-title">{d.name || "Untitled"}</span>
                    <span className="muted small">
                      {count(d.rows, "row")} · {count(d.columns, "column")}
                    </span>
                  </button>
                ))}
                {shown.length === 0 && <p className="muted small">No database matches.</p>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
