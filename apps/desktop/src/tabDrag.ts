// Dragging a tab along the tab bar (TabBar.tsx) to change the order. The
// tab follows the pointer, and the tabs it passes slide aside to leave its
// space; let go, it slides into that space and the order changes
// (`moveTab` in tabs.ts). A press that hardly moves is a click.

import { type CSSProperties, type PointerEvent, useRef, useState } from "react";

/** How far the pointer moves before a press is a drag, in pixels. */
const THRESHOLD = 4;
/** How long the dragged tab takes to slide into its space, as the others do (window.css). */
const SETTLE_MS = 150;

/** A tab's place along the bar, as it was when the drag began. */
export interface Span {
  left: number;
  width: number;
}

/**
 * Where the tab at `from`, moved `dx` along the bar, would go: the number
 * of other tabs it stays behind. It passes a tab once its leading edge (its
 * left going left, its right going right) reaches that tab's middle, so
 * dragged as far as it goes it passes them all, whatever their widths.
 */
export function dropIndex(spans: Span[], from: number, dx: number): number {
  const left = spans[from].left + dx;
  const right = left + spans[from].width;
  let to = 0;
  spans.forEach((span, i) => {
    const middle = span.left + span.width / 2;
    if ((i < from && middle < left) || (i > from && middle <= right)) to++;
  });
  return to;
}

/** How far tab `i` slides aside while the tab at `from` would go to `to`. */
export function shiftOf(i: number, from: number, to: number, width: number): number {
  if (from < to && i > from && i <= to) return -width;
  if (to < from && i >= to && i < from) return width;
  return 0;
}

/** How far the dragged tab is from the space it takes at `to`. */
export function offsetTo(spans: Span[], from: number, to: number): number {
  return to > from ? spans[to].left + spans[to].width - (spans[from].left + spans[from].width) : spans[to].left - spans[from].left;
}

interface Drag {
  from: number;
  /** Where the press began, and each tab's place then. */
  x: number;
  spans: Span[];
  dx: number;
  /** Past the threshold: a drag, not a click. */
  moved: boolean;
  /** Let go: sliding into its space, the one at `to`. */
  settling: boolean;
  to: number;
}

/**
 * Dragging the tabs of a strip. `bind(i)` goes on tab `i`'s element, and
 * gives it its style while a drag is on; `onMove(from, to)` changes the
 * order. `wasDrag()` tells a click that ends a drag, which selects nothing.
 */
export function useTabDrag(onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const now = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const set = (next: Drag | null) => {
    now.current = next;
    setDrag(next);
  };

  const onPointerDown = (i: number) => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || now.current) return;
    const strip = event.currentTarget.closest('[role="tablist"]');
    if (!strip) return;
    const spans = [...strip.children].map((el) => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, width: rect.width };
    });
    dragged.current = false;
    now.current = { from: i, x: event.clientX, spans, dx: 0, moved: false, settling: false, to: i };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const d = now.current;
    if (!d || d.settling) return;
    const raw = event.clientX - d.x;
    if (!d.moved && Math.abs(raw) < THRESHOLD) return;
    // From here it's a drag: the pointer stays with the tab wherever it goes.
    if (!d.moved) event.currentTarget.setPointerCapture(event.pointerId);
    // Never past either end of the strip.
    const first = d.spans[0];
    const last = d.spans[d.spans.length - 1];
    const own = d.spans[d.from];
    const dx = Math.max(first.left - own.left, Math.min(last.left + last.width - (own.left + own.width), raw));
    set({ ...d, dx, moved: true });
  };

  const onPointerUp = () => {
    const d = now.current;
    if (!d || d.settling) return;
    if (!d.moved) {
      now.current = null;
      return;
    }
    dragged.current = true;
    const to = dropIndex(d.spans, d.from, d.dx);
    set({ ...d, dx: offsetTo(d.spans, d.from, to), settling: true, to });
    // In one step: the new order shows where the tabs were slid to, without sliding back.
    setTimeout(() => {
      set(null);
      if (to !== d.from) onMove(d.from, to);
    }, SETTLE_MS);
  };

  const to = !drag?.moved ? -1 : drag.settling ? drag.to : dropIndex(drag.spans, drag.from, drag.dx);

  return {
    /** Whether a drag is on: the tabs slide while it is. */
    dragging: !!drag?.moved,
    bind: (i: number) => {
      let style: CSSProperties | undefined;
      if (drag?.moved) {
        const x = i === drag.from ? drag.dx : shiftOf(i, drag.from, to, drag.spans[drag.from].width);
        style = { transform: `translateX(${x}px)` };
      }
      return {
        style,
        className: drag?.moved && i === drag.from ? (drag.settling ? " dragged settling" : " dragged") : "",
        onPointerDown: onPointerDown(i),
        onPointerMove,
        onPointerUp,
        onPointerCancel: onPointerUp,
      };
    },
    /** Whether the click that just came ended a drag, which then selects nothing. */
    wasDrag: () => {
      const was = dragged.current;
      dragged.current = false;
      return was;
    },
  };
}
