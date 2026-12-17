// A trigger with a menu under it: view tabs, a row's properties. The
// menu is fixed to the window, so a scrolling table or page can't clip it,
// and it's kept inside the window, above the trigger when there's no room
// below. Opened by a right-click it starts where the pointer is (`at`).
import { type ReactNode, useCallback, useRef, useState } from "react";
import { useMenuPlacement } from "@sawmill/editor/react";
import { onMenuKeyDown, useDismiss } from "./menu.ts";

/** A place in the window, from its top left corner. */
export interface Point {
  left: number;
  top: number;
}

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
  const close = useCallback(() => setOpen(false), [setOpen]);
  useDismiss(root, open, close);
  const button = () => root.current!.firstElementChild!.getBoundingClientRect();
  const pointer = at && (() => ({ left: at.left, top: at.top, bottom: at.top }));
  useMenuPlacement(menu, open ? (pointer ?? button) : null);

  return (
    <span ref={root} className="popover-root">
      {trigger(() => setOpen(!open), open)}
      {open && (
        <div
          ref={menu}
          className={"menu db-column-menu" + (className ? ` ${className}` : "")}
          role="menu"
          aria-label={label}
          onKeyDown={(e) => {
            if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) onMenuKeyDown(e);
          }}
        >
          {children(close)}
        </div>
      )}
    </span>
  );
}
