// Back and forward with two fingers on a trackpad, as in Safari: a swipe to
// the right goes back, to the left forward. The webview passes the swipe on
// as sideways scrolling (wheel events), so it's read from those: a swipe that
// goes far enough sideways steps once, and an arrow at the window's edge
// shows how far it got. Sideways scrolling that something on the page can do
// itself (a wide table, a board) stays that, and so does a swipe that started
// up or down.

/** How far, in pixels of scrolling, a swipe goes before it steps. */
export const SWIPE_DISTANCE = 160;
/** How long without scrolling ends a swipe, in milliseconds. */
export const SWIPE_GAP = 150;

/** What a swipe does after one more piece of scrolling. */
export type SwipeState =
  | { kind: "none" }
  /** On its way: -1 back, 1 forward, and how far (0 to 1). */
  | { kind: "moving"; by: -1 | 1; progress: number }
  /** Far enough: step now, once. */
  | { kind: "step"; by: -1 | 1 };

/**
 * One swipe at a time, from its pieces of scrolling. After a swipe lets go the trackpad keeps scrolling for a
 * while, slower and slower; a swipe that starts again in that time speeds it up, and that's a new swipe.
 */
export class SwipeTracker {
  private last = -Infinity;
  private x = 0;
  /** What this swipe is: undecided, a step back or forward, done stepping, or something else (scrolling). */
  private mode: "open" | "swipe" | "done" | "other" = "open";
  /** Since it stepped: the fastest piece, the last one, and whether it has slowed down since. */
  private peak = 0;
  private previous = 0;
  private slowed = false;

  /**
   * One piece of scrolling at `now`: `dx` and `dy` as the wheel event has them, and whether something under the
   * pointer can scroll that way itself.
   */
  add(dx: number, dy: number, now: number, scrollsItself: boolean): SwipeState {
    const speed = Math.abs(dx);
    const again = this.mode === "done" && this.slowed && speed > Math.max(6, this.previous * 1.6);
    if (now - this.last > SWIPE_GAP || again) {
      this.x = 0;
      this.mode = "open";
    }
    this.last = now;
    if (this.mode === "done") {
      this.peak = Math.max(this.peak, speed);
      if (speed < this.peak * 0.35) this.slowed = true;
      this.previous = speed;
      return { kind: "none" };
    }
    if (this.mode === "open") {
      if (speed < 1 && Math.abs(dy) < 1) return { kind: "none" };
      this.mode = speed > Math.abs(dy) * 1.5 && !scrollsItself ? "swipe" : "other";
    }
    if (this.mode !== "swipe") return { kind: "none" };
    // Fingers to the right scroll left: back.
    this.x -= dx;
    const by = this.x > 0 ? -1 : 1;
    const progress = Math.min(1, Math.abs(this.x) / SWIPE_DISTANCE);
    if (progress < 1) return { kind: "moving", by, progress };
    // The rest of this swipe, as it slows down, does nothing more.
    this.mode = "done";
    this.peak = this.previous = speed;
    this.slowed = false;
    return { kind: "step", by };
  }
}

/** Whether something from `target` up can scroll sideways in the direction `dx` scrolls. */
export function scrollsSideways(target: EventTarget | null, dx: number): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (!/(auto|scroll)/.test(style.overflowX) || el.scrollWidth <= el.clientWidth) continue;
    if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
  }
  return false;
}

/**
 * Listen for swipes in the window: `onStep` steps back (-1) or forward (1), and returns whether there was
 * somewhere to go. Returns what stops listening.
 */
export function listenForSwipes(onStep: (by: -1 | 1) => boolean, canStep: (by: -1 | 1) => boolean): () => void {
  const tracker = new SwipeTracker();
  const arrow = document.createElement("div");
  arrow.className = "swipe-arrow";
  arrow.setAttribute("aria-hidden", "true");
  document.body.append(arrow);
  let hide: ReturnType<typeof setTimeout> | undefined;
  const show = (by: -1 | 1, progress: number) => {
    arrow.dataset.side = by < 0 ? "back" : "forward";
    arrow.dataset.ready = progress >= 1 ? "yes" : "no";
    arrow.style.setProperty("--progress", String(progress));
    clearTimeout(hide);
    hide = setTimeout(() => arrow.style.setProperty("--progress", "0"), SWIPE_GAP);
  };
  const onWheel = (event: WheelEvent) => {
    // A pinch comes as scrolling with Control held.
    if (event.ctrlKey) return;
    const state = tracker.add(event.deltaX, event.deltaY, event.timeStamp, scrollsSideways(event.target, event.deltaX));
    if (state.kind === "none" || !canStep(state.by)) return;
    if (state.kind === "moving") show(state.by, state.progress);
    else if (onStep(state.by)) show(state.by, 1);
  };
  window.addEventListener("wheel", onWheel, { passive: true });
  return () => {
    window.removeEventListener("wheel", onWheel);
    clearTimeout(hide);
    arrow.remove();
  };
}
