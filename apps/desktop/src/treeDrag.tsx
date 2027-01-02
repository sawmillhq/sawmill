// Dragging a row of a tree in the sidebar to move it: Library's page tree
// and the projects' skills in Work. A press becomes a drag once the pointer
// moves a little; the tree scrolls near its top and bottom, Esc puts the
// row back, and a line or a lit-up row shows where it would land. A folded
// row held over for a moment opens, so the drag can go on inside it. What a
// drop means is the tree's own: `dropAt` finds it, `plan` checks it.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

/** How far the pointer moves before a press on a row becomes a drag. */
const DRAG_DISTANCE = 4;

/** Within this distance of the tree's top or bottom, a drag scrolls it. */
const SCROLL_EDGE = 32;

/** How long a drag stays over a folded row before it opens. */
const OPEN_AFTER = 500;

/** Where the line showing a drop between rows goes, in the scrolling list's coordinates. */
export type DropLine = { top: number; left: number };

export interface TreeDrag<D, M> {
  id: string;
  title: string;
  x: number;
  y: number;
  /** Where it would land, and what that changes; null for nowhere. */
  drop: D | null;
  move: M | null;
  line: DropLine | null;
}

interface Options<D, M> {
  /** The scrolling list the tree is in (`.tree`), which holds the line. */
  scroller: () => HTMLElement | null;
  /** The drop under (x, y) for row `id`, dragged from `startX`, and its line, before it's checked. */
  dropAt: (id: string, x: number, y: number, startX: number) => { drop: D | null; line: DropLine | null };
  /** What the drop changes, or null when nothing or it isn't allowed. */
  plan: (id: string, drop: D) => M | null;
  onDrop: (id: string, drop: D, move: M) => void;
  /** A press that didn't become a drag; rows that are buttons have their own click. */
  onClick?: (id: string) => void;
  /** For a drop onto a folded row with rows under it: that row's key, and what opens it. */
  folded: (drop: D) => { key: string; open: () => void } | null;
}

/** Start a drag with `start` from a row's pointerdown; show `overlay` inside the scrolling list. */
export function useTreeDrag<D, M>(options: Options<D, M>) {
  const [drag, setDrag] = useState<TreeDrag<D, M> | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const press = useRef<{ id: string; title: string; x: number; y: number } | null>(null);
  const dragging = useRef<TreeDrag<D, M> | null>(null);

  const dragTo = (base: { id: string; title: string }, x: number, y: number) => {
    const { dropAt, plan } = latest.current;
    const { drop, line } = dropAt(base.id, x, y, press.current?.x ?? x);
    const move = drop && plan(base.id, drop);
    // A drop that changes nothing, or isn't allowed, shows nothing.
    const next: TreeDrag<D, M> = { id: base.id, title: base.title, x, y, drop: move ? drop : null, move, line: move ? line : null };
    dragging.current = next;
    setDrag(next);
    // Held over a folded row: it opens after a moment, unless the drag moves on.
    const hold = move && drop ? latest.current.folded(drop) : null;
    if (hold?.key === holding.current?.key) return;
    clearTimeout(holding.current?.timer);
    holding.current = hold && { key: hold.key, timer: setTimeout(hold.open, OPEN_AFTER) };
  };
  const holding = useRef<{ key: string; timer: ReturnType<typeof setTimeout> } | null>(null);

  // From a press on, the window follows the pointer, until its release.
  const unlisten = useRef<(() => void) | null>(null);
  const stop = () => {
    clearTimeout(holding.current?.timer);
    holding.current = null;
    unlisten.current?.();
    unlisten.current = null;
    press.current = null;
    dragging.current = null;
    setDrag(null);
  };
  useEffect(
    () => () => {
      unlisten.current?.();
      clearTimeout(holding.current?.timer);
    },
    [],
  );

  const onMove = (e: PointerEvent) => {
    const p = press.current;
    if (!p) return;
    if (!dragging.current && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_DISTANCE) return;
    dragTo(p, e.clientX, e.clientY);
  };

  const onUp = () => {
    const p = press.current;
    const d = dragging.current;
    stop();
    if (!p) return;
    if (!d) return latest.current.onClick?.(p.id);
    // The release would also click what it's over, such as the row's own button.
    const swallow = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
    if (d.drop && d.move) latest.current.onDrop(d.id, d.drop, d.move);
  };

  // While dragging: scroll the tree when the pointer is near its top or
  // bottom, and Esc puts the row back.
  const active = drag !== null;
  useEffect(() => {
    if (!active) return;
    let frame = requestAnimationFrame(function step() {
      const d = dragging.current;
      const list = latest.current.scroller();
      if (d && list) {
        const rect = list.getBoundingClientRect();
        const by = d.y < rect.top + SCROLL_EDGE ? -6 : d.y > rect.bottom - SCROLL_EDGE ? 6 : 0;
        const before = list.scrollTop;
        list.scrollTop += by;
        if (list.scrollTop !== before) dragTo(d, d.x, d.y);
      }
      frame = requestAnimationFrame(step);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      stop();
    };
    window.addEventListener("keydown", onKey, true);
    document.body.classList.add("dragging-page");
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey, true);
      document.body.classList.remove("dragging-page");
    };
  }, [active]);

  const start = (e: ReactPointerEvent<HTMLElement>, id: string, title: string) => {
    // A Control-click is a right-click on macOS: the row's menu, not a drag or opening it.
    if (e.button !== 0 || e.ctrlKey) return;
    // No text selection: it would follow the pointer over the sidebar.
    e.preventDefault();
    stop();
    press.current = { id, title, x: e.clientX, y: e.clientY };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", stop);
    unlisten.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", stop);
    };
  };

  const overlay: ReactNode = (
    <>
      {drag?.line && <div className="tree-drop" style={{ top: Math.max(1, drag.line.top), left: drag.line.left + 6 }} aria-hidden />}
      {drag && (
        <div className="tree-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }} aria-hidden>
          {drag.title}
        </div>
      )}
    </>
  );

  return { drag, start, overlay };
}
