// Something shown across the window, to look at closely: an image (an
// image's Expand button, ImageViewer.tsx) or a diagram (a click on it,
// DiagramViewer.tsx). It fits the window, zooms, pans when zoomed past it,
// and has a toolbar under it; a click around it or Escape closes it.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { CollapseIcon, MinusIcon, PlusIcon } from "./icons.tsx";
import { useDialogFocus } from "./ImageDialogs.tsx";

/** Zoom steps, as a part of the size that fits the window. */
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

export type Size = { width: number; height: number };

/** The size of `image` scaled to fit inside `space`, whether that makes it larger or smaller. */
export function fitSize(image: Size, space: Size): Size {
  const scale = Math.min(space.width / image.width, space.height / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

export function ZoomViewer({ label, className, size, caption, frameStyle, keys, tools, closeTools, onClose, children }: {
  /** What's shown, for screen readers: "Image", "Diagram". */
  label: string;
  className: string;
  /** Its own size; null while that isn't known yet. */
  size: Size | null;
  caption?: string;
  frameStyle?: React.CSSProperties;
  /** More keys, besides zoom and Escape. */
  keys?: Record<string, () => void>;
  /** Groups of buttons before the zoom. */
  tools?: ReactNode;
  /** Buttons before Close, in its group. */
  closeTools?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const [space, setSpace] = useState<Size | null>(null);
  const [zoom, setZoomNow] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  // The point in the middle of the view, as a part of what's shown, kept there when zooming.
  const middle = useRef({ x: 0.5, y: 0.5 });
  const setZoom = (next: number) => {
    const el = stage.current!;
    if (el.scrollWidth && el.scrollHeight) {
      middle.current = {
        x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
        y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
      };
    }
    setZoomNow(next);
  };
  useLayoutEffect(() => {
    const el = stage.current!;
    el.scrollLeft = middle.current.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = middle.current.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);

  // Dragging it when zoomed moves it.
  const pan = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const el = stage.current!;
    const [x, y, left, top] = [event.clientX, event.clientY, el.scrollLeft, el.scrollTop];
    const move = (e: PointerEvent) => {
      el.scrollLeft = left - (e.clientX - x);
      el.scrollTop = top - (e.clientY - y);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // The room it has, kept up to date as the window changes size.
  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => setSpace({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  const zoomBy = (step: number) => {
    const at = ZOOMS.findIndex((z) => z >= zoom - 0.001);
    setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + step))]);
  };

  const focus = useDialogFocus(onClose);
  const onKeyDown = (event: React.KeyboardEvent) => {
    const all: Record<string, () => void> = {
      ...keys,
      "+": () => zoomBy(1),
      "=": () => zoomBy(1),
      "-": () => zoomBy(-1),
      "0": () => setZoom(1),
    };
    const act = all[event.key];
    if (act && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      act();
    } else focus.onKeyDown(event);
  };

  // At the size that fits, times the zoom.
  const fit = size && space && size.width > 0 && size.height > 0 && space.width > 0 && space.height > 0 ? fitSize(size, space) : null;
  const pannable = !!fit && !!space && (fit.width * zoom > space.width + 1 || fit.height * zoom > space.height + 1);

  return (
    <div className={`page-image-dialog page-image-viewer ${className}`} role="dialog" aria-label={label} {...focus} onKeyDown={onKeyDown}>
      {/* Clicking around it closes it. */}
      <div ref={stage} className="page-image-viewer-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {fit && (
          <div
            className={`page-image-viewer-frame${pannable ? " page-image-viewer-pan" : ""}`}
            style={{ ...frameStyle, width: fit.width * zoom, height: fit.height * zoom }}
            onPointerDown={pannable ? pan : undefined}
          >
            {children}
          </div>
        )}
      </div>
      {caption && <p className="page-image-viewer-caption">{caption}</p>}
      <div className="page-image-viewer-tools">
        {tools}
        <div className="page-image-viewer-group">
          <button type="button" title="Zoom out (−)" aria-label="Zoom out" disabled={zoom <= ZOOMS[0]} onClick={() => zoomBy(-1)}>
            <MinusIcon size={16} />
          </button>
          <button type="button" className="page-image-viewer-zoom" title="Fit to window (0)" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            title="Zoom in (+)"
            aria-label="Zoom in"
            disabled={zoom >= ZOOMS[ZOOMS.length - 1]}
            onClick={() => zoomBy(1)}
          >
            <PlusIcon size={16} />
          </button>
        </div>
        <div className="page-image-viewer-group">
          {closeTools}
          <button type="button" title="Close (Esc)" aria-label="Close" onClick={onClose}>
            <CollapseIcon size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
