// A trigger with a menu under it: view tabs, a row's properties. The
// menu is fixed to the window, so a scrolling table or page can't clip it,
// and it's kept inside the window. Opened by a right-click it starts where
// the pointer is (`at`).
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { onMenuKeyDown, useDismiss } from "./menu.ts";

/** A place in the window, from its top left corner. */
export interface Point {
  left: number;
  top: number;
}

/** How close to the window's edges a menu may come. */
const MARGIN = 8;

export /** A trigger and a menu under it, fixed to the window; closes on Escape or a click outside. */
function Popover({
  label,
  trigger,
  children,
  open: controlled,
  onOpenChange,
  at,
  className,
}: {
  label: string;
  trigger: (toggle: () => void, open: boolean) => ReactNode;
  children: (close: () => void) => ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where the menu starts, in place of under the trigger: the pointer, for a right-click. */
  at?: Point | null;
  /** Another look for the menu, beside the usual one. */
  className?: string;
}) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = onOpenChange ?? setOwn;
  const root = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Point | null>(null);
  const close = useCallback(() => setOpen(false), [setOpen]);
  useDismiss(root, open, close);

  useLayoutEffect(() => {
    const anchor = root.current?.firstElementChild;
    if (!open || !anchor) return setPlace(null);
    const r = anchor.getBoundingClientRect();
    setPlace(at ?? { left: r.left, top: r.bottom + 4 });
  }, [open, at]);

  // Inside the window, also when what it shows grows (a step with a list).
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    if (!place || !box) return;
    const left = Math.max(MARGIN, Math.min(place.left, window.innerWidth - box.width - MARGIN));
    const top = Math.max(MARGIN, Math.min(place.top, window.innerHeight - box.height - MARGIN));
    if (left !== place.left || top !== place.top) setPlace({ left, top });
  });

  return (
    <span ref={root} className="popover-root">
      {trigger(() => setOpen(!open), open)}
      {open && place && (
        <div
          ref={menu}
          className={"menu db-column-menu" + (className ? ` ${className}` : "")}
          role="menu"
          aria-label={label}
          style={place}
          onKeyDown={(e) => {
            if (!(e.target instanceof HTMLInputElement)) onMenuKeyDown(e);
          }}
        >
          {children(close)}
        </div>
      )}
    </span>
  );
}
