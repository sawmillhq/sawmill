// The pages in the sidebar, as a tree. Clicking a page opens it and shows
// the pages inside it; clicking the open page again shows or hides them.
// Drag a page to move it: onto another page to put it inside, or between
// two to put it there: at the end of a list, out of it; far to the right,
// into the list above (treeGaps.ts). A folded page held over opens. Esc
// puts it back. "…" or a right-click opens the page's menu (pageRows.tsx).
import { useContext, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronRight, FileText, Files, Plus, Sheet, Zap } from "lucide-react";
import type { PageSummary } from "./api.ts";
import { planMove, type PageDrop, type PageMove } from "./pageMoves.ts";
import { childrenOf } from "./pageTree.ts";
import { PageIcon } from "./IconPicker.tsx";
import { inRowControl, type RowMenus, RowPageMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { SpaceContext } from "./space.ts";
import { useTreeDrag, type DropLine, type TreeDrag } from "./treeDrag.tsx";
import { gapLevel, indexAfter, sideways } from "./treeGaps.ts";

/** The indent of each level, and of the first. */
const INDENT = 14;
const PAD = 22;

type Drag = TreeDrag<PageDrop, PageMove>;

export function PageTree({
  pages,
  selected,
  onSelect,
  onCreate,
  onMove,
}: {
  pages: PageSummary[];
  selected: string | null;
  onSelect: (id: string) => void;
  onCreate: (parent: string | null) => void;
  onMove: (id: string, move: PageMove) => void;
}) {
  // Rows are pages too, but they're shown in their database, not here.
  const shown = useMemo(() => pages.filter((p) => p.kind !== "row"), [pages]);
  const children = useMemo(() => childrenOf(shown), [shown]);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const tree = useRef<HTMLUListElement>(null);
  const rows = useRowMenus();

  const toggle = (id: string) =>
    setClosed((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const expand = (id: string) => setClosed((now) => (now.has(id) ? new Set([...now].filter((c) => c !== id)) : now));

  /** The drop at (x, y) for page `id`, dragged from `startX`, and where its line goes. */
  const dropAt = (id: string, x: number, y: number, startX: number): { drop: PageDrop | null; line: DropLine | null } => {
    const list = tree.current;
    const nav = list?.closest<HTMLElement>(".tree");
    const box = nav?.getBoundingClientRect();
    // Only within this tree's space: the others' trees are below and above it.
    const space = list?.closest(".space")?.getBoundingClientRect() ?? box;
    if (!list || !nav || !box || !space || x < box.left || x > box.right || y > Math.min(box.bottom, space.bottom))
      return { drop: null, line: null };
    const origin = box.top - nav.scrollTop;
    const rows = [...list.querySelectorAll<HTMLElement>("[data-page]")].map((el) => ({
      id: el.dataset.page!,
      parent: el.dataset.parent || null,
      depth: Number(el.dataset.depth),
      rect: el.getBoundingClientRect(),
    }));
    const side = sideways(x, startX);
    const dragged = rows.find((r) => r.id === id) ?? null;
    // The gap above row `at` (rows.length: below the last); `lower`: the pointer is in its lower part.
    const gap = (at: number, lower: boolean) => {
      const level = gapLevel(rows.slice(0, at), rows[at] ?? null, dragged, lower, side);
      const index = indexAfter(children.get(level.parent) ?? [], level.after, id);
      const edge = at > 0 ? rows[at - 1].rect.bottom : rows[0].rect.top;
      const line = { top: edge - origin, left: PAD + level.depth * INDENT };
      return { drop: level.inside ? { inside: level.inside } : { parent: level.parent, index }, line };
    };
    if (!rows.length) return { drop: null, line: null };
    const at = rows.findIndex((r) => y < r.rect.bottom);
    if (at < 0) return gap(rows.length, true);
    const { rect } = rows[at];
    const part = (y - rect.top) / rect.height;
    if (part < 0.25) return gap(at, true);
    // Its own row's middle: where it is.
    if (rows[at].id === id && part <= 0.75) return { drop: null, line: null };
    if (part <= 0.75) return { drop: { inside: rows[at].id }, line: null };
    return gap(at + 1, false);
  };

  const { drag, start, overlay } = useTreeDrag<PageDrop, PageMove>({
    scroller: () => tree.current?.closest<HTMLElement>(".tree") ?? null,
    dropAt,
    plan: (id, drop) => planMove(pages, id, drop),
    folded: (drop) =>
      "inside" in drop && closed.has(drop.inside) && children.get(drop.inside)?.length
        ? { key: drop.inside, open: () => expand(drop.inside) }
        : null,
    onDrop: (id, drop, move) => {
      // Open the page it went into, so it can be seen there.
      const into = "inside" in drop ? drop.inside : drop.parent;
      if (into) expand(into);
      onMove(id, move);
    },
    onClick: (id) => {
      // A click opens the page and shows the pages inside it; clicking
      // the open page again shows or hides them.
      if (children.get(id)?.length) {
        if (id === selected) toggle(id);
        else expand(id);
      }
      onSelect(id);
    },
  });

  const pointer = (e: ReactPointerEvent<HTMLElement>, page: PageSummary) => {
    // The buttons on a row do their own thing, and so do its menu and its title being edited.
    if ((e.target as HTMLElement).closest("button") || inRowControl(e.target)) return;
    start(e, page.id, page.title || "Untitled");
  };

  // Its space, for "Open in new tab" (NewTabMenu.tsx).
  const space = useContext(SpaceContext) ?? undefined;
  return (
    <>
      <ul className="tree-level" role="tree" ref={tree} data-space={space}>
        {(children.get(null) ?? []).map((page) => (
          <TreeItem
            key={page.id}
            page={page}
            children={children}
            depth={0}
            selected={selected}
            closed={closed}
            drag={drag}
            pointer={pointer}
            rows={rows}
            onToggle={toggle}
            onCreate={onCreate}
          />
        ))}
      </ul>
      {overlay}
    </>
  );
}

/** A page's icon in the sidebar: its own, or one for the kind of page it is. */
export function TreeIcon({ page, hasPages }: { page: PageSummary; hasPages: boolean }) {
  return (
    <span className="tree-icon" aria-hidden>
      <PageSummaryIcon page={page} size={16} hasPages={hasPages} />
    </span>
  );
}

/**
 * A page's icon wherever pages are listed: its own (`size`), or a slightly
 * smaller one for its kind: a database, an agent's skill, a page with pages
 * under it (`hasPages`), or a page.
 */
export function PageSummaryIcon({ page, size, hasPages = false }: { page: PageSummary; size: number; hasPages?: boolean }) {
  if (page.icon) return <PageIcon icon={page.icon} page={page.id} size={size} />;
  const Kind = page.kind === "database" ? Sheet : page.kind === "skill" ? Zap : hasPages ? Files : FileText;
  return <Kind size={size - 1} aria-hidden />;
}

type Pointer = (e: ReactPointerEvent<HTMLElement>, page: PageSummary) => void;

function TreeItem({
  page,
  children,
  depth,
  selected,
  closed,
  drag,
  pointer,
  rows,
  onToggle,
  onCreate,
}: {
  page: PageSummary;
  children: Map<string | null, PageSummary[]>;
  depth: number;
  selected: string | null;
  closed: Set<string>;
  drag: Drag | null;
  pointer: Pointer;
  rows: RowMenus;
  onToggle: (id: string) => void;
  onCreate: (parent: string | null) => void;
}) {
  const open = !closed.has(page.id);
  const kids = children.get(page.id) ?? [];
  const target = drag?.drop && "inside" in drag.drop && drag.drop.inside === page.id;
  const space = useContext(SpaceContext) ?? "";
  return (
    <li role="treeitem" aria-expanded={kids.length ? open : undefined} aria-selected={page.id === selected}>
      <div
        className={
          "tree-row" +
          (page.id === selected ? " selected" : "") +
          (drag?.id === page.id ? " dragging" : "") +
          (target ? " drop-target" : "")
        }
        style={{ paddingLeft: PAD + depth * INDENT }}
        data-page={page.id}
        data-parent={page.parent ?? ""}
        data-depth={depth}
        onPointerDown={(e) => pointer(e, page)}
        onContextMenu={rows.onContextMenu(page.id)}
      >
        {kids.length > 0 && (
          <button
            className="disclosure"
            aria-label={open ? "Collapse" : "Expand"}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(page.id);
            }}
          >
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        )}
        <TreeIcon page={page} hasPages={kids.length > 0} />
        {rows.renaming === page.id ? (
          <RowTitleInput rows={rows} space={space} page={page} />
        ) : (
          <span className={"tree-title" + (page.title ? "" : " untitled")}>{page.title || "Untitled"}</span>
        )}
        <RowPageMenu rows={rows} rowKey={page.id} space={space} page={page} />
        <button
          className="icon-button row-action"
          title="Add a page or database inside"
          aria-label="Add a page or database inside"
          onClick={(e) => {
            e.stopPropagation();
            onCreate(page.id);
          }}
        >
          <Plus size={14} />
        </button>
      </div>
      {open && kids.length > 0 && (
        <ul className="tree-level" role="group">
          {kids.map((kid) => (
            <TreeItem
              key={kid.id}
              page={kid}
              children={children}
              depth={depth + 1}
              selected={selected}
              closed={closed}
              drag={drag}
              pointer={pointer}
              rows={rows}
              onToggle={onToggle}
              onCreate={onCreate}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
