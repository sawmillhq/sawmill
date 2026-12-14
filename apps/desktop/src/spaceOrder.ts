// Dragging a space's row in the sidebar to put the spaces in another order,
// or a folder's to put a space's folders in another. The spaces' order is
// this device's own (`reorder_workspaces`), like the list itself; the
// folders' syncs (`reorder_folders`).
import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";

/** How far the pointer moves before a press on a section's row becomes a drag. */
const DRAG_DISTANCE = 4;

/** `order` with `moved` put before `before` (null: at the end). */
export function reordered(order: string[], moved: string, before: string | null): string[] {
  const rest = order.filter((p) => p !== moved);
  const at = before === null ? rest.length : rest.indexOf(before);
  if (at < 0) return order;
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

interface Drag {
  /** The section dragged: a space's folder, or a folder's id. */
  key: string;
  /** The section it would go before; null for the end. */
  before: string | null;
  /** Where the line showing that goes, in the list's coordinates. */
  line: number;
  /** The pointer, for the ghost that follows it. */
  x: number;
  y: number;
}

/**
 * Pointer handlers for a list of sections: the spaces' (`.tree`, with a
 * `.space` per space, `data-space` its folder and its row in
 * `.space-header`), or a space's folders (`kind` "folder": `.folder`,
 * `data-folder`, `.folder-header`). Also the drag in progress, and whether
 * the last press was a drag (so it doesn't also open or close the section).
 */
export function useSpaceDrag(order: string[], onReorder: (order: string[]) => void, kind: "space" | "folder" = "space") {
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<{ key: string; y: number } | null>(null);
  const dragged = useRef(false);
  const current = useRef<Drag | null>(null);

  const target = (list: HTMLElement, key: string, x: number, y: number): Drag => {
    const box = list.getBoundingClientRect();
    const origin = box.top - list.scrollTop;
    const sections = [...list.querySelectorAll<HTMLElement>(`:scope > .${kind}`)];
    for (const section of sections) {
      const rect = section.getBoundingClientRect();
      if (y < rect.top + rect.height / 2) return { key, before: section.dataset[kind]!, line: rect.top - origin, x, y };
    }
    const last = sections[sections.length - 1]?.getBoundingClientRect();
    return { key, before: null, line: (last?.bottom ?? box.top) - origin, x, y };
  };

  const stop = () => {
    press.current = null;
    current.current = null;
    setDrag(null);
  };

  const handlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      const row = el.closest<HTMLElement>(`.${kind}-header`);
      // The row's buttons (other than the name) and the rename field do their own thing.
      if (e.button !== 0 || !row || el.closest(".icon-button, input")) return;
      const section = row.closest<HTMLElement>(`.${kind}`);
      const key = section?.dataset[kind];
      // Only this list's own sections, not those of a list inside one.
      if (!key || section.parentElement !== e.currentTarget) return;
      // No text selection: it would follow the pointer over the sidebar.
      e.preventDefault();
      dragged.current = false;
      press.current = { key, y: e.clientY };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const p = press.current;
      if (!p) return;
      // Let go outside the list before the drag began: there's no drag.
      if (e.buttons === 0) return stop();
      if (!current.current) {
        if (Math.abs(e.clientY - p.y) < DRAG_DISTANCE) return;
        // Only now, not on press: with the pointer captured, a click would
        // go to the list instead of the space's name.
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      dragged.current = true;
      const next = target(e.currentTarget, p.key, e.clientX, e.clientY);
      current.current = next;
      setDrag(next);
    },
    onPointerUp: () => {
      const d = current.current;
      stop();
      if (!d) return;
      const next = reordered(order, d.key, d.before);
      if (next.some((p, i) => p !== order[i])) onReorder(next);
    },
    onLostPointerCapture: () => {
      if (press.current) stop();
    },
  };

  return {
    drag,
    handlers,
    /** True once after a press that was a drag: the click that follows isn't one. */
    wasDrag: () => {
      const was = dragged.current;
      dragged.current = false;
      return was;
    },
  };
}
