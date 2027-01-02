// A page in the side pane, beside what the main pane holds: a database's
// row beside its database page in Library, or a document beside what Work
// holds (panes.ts). Its bar has the side pane's two buttons:
// "Fill the window" (or ⌘⇧↩) opens it in the main pane, and Esc or the
// close button puts it away. A link in it goes there in this pane. Under a
// task's header it is the task's page column (tasks-design.md, "The
// task"): its bar is then "Page", in line with the task's chats.
import type { Reader } from "@sawmill/editor";
import { type Ref, useEffect, useState } from "react";
import type { PageDisplay } from "./api.ts";
import type { Linkable } from "./pageLinks.tsx";
import { PageView, type PageViewHandle } from "./PageView.tsx";
import { Resizer } from "./Resizer.tsx";
import { SIDE_PAGE_WIDTH } from "./sidebarLayout.ts";
import type { Slide } from "./slide.ts";
import { PageSign } from "./TaskTabs.tsx";
import { PaneTitleBar, SidePaneButtons } from "./TitleBar.tsx";

/**
 * Whether the focus is somewhere typing goes: there Esc belongs to the field
 * or the editor. Not the chat's question box, where Esc means nothing (its
 * emoji menu takes it first) and where the chat puts the keyboard as it shows.
 */
export const typing = () => {
  const field = document.activeElement?.closest("input, textarea, select, [contenteditable='true']");
  return !!field && !field.closest(".chat-ask");
};

/**
 * Esc closes what's in the side pane (`close`) while `on`: a page, a
 * project's files, the conversation. Not while typing, nor when a menu or
 * the like took the key first (`defaultPrevented`).
 */
export function useEscCloses(on: boolean, close: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !typing()) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, close]);
}

export function SidePage({
  id,
  reveal,
  pageRef,
  slide,
  width,
  onResize,
  diskVersion,
  reader,
  linkable,
  onOpenLink,
  onRenamed,
  onError,
  onOpenPage,
  onFill,
  onClose,
  inTask,
}: {
  id: string;
  /** Text to select once it loads, when it was opened from a search. */
  reveal?: string | null;
  /** The page's handle, to save it before it's read. */
  pageRef: Ref<PageViewHandle>;
  /** It slides in from the right edge, and back out. */
  slide: Slide<HTMLElement>;
  /** The width asked for; the window can make it narrower. */
  width: number;
  onResize: (width: number) => void;
  diskVersion: number;
  reader: Reader;
  /** What "[[" links to. */
  linkable: Linkable;
  onOpenLink: (href: string) => void;
  onRenamed: () => void;
  onError: (message: string) => void;
  /** Open another page in this pane: a row of a database this page shows. */
  onOpenPage: (id: string) => void;
  /** Open this page in the main pane, in place of what's there. */
  onFill: () => void;
  /** Put it away. The page saves its text as it goes (and as it closes), and its title when that loses focus. */
  onClose: () => void;
  /**
   * Under the header of a task in view: whether the page is the task's own
   * (`own`), and for another page, one opened from the conversation, how
   * the task's comes back.
   */
  inTask?: { own: boolean; onOwn: () => void };
}) {
  // Its own width and text size don't apply here: the pane has its own width.
  const [display, setDisplay] = useState<PageDisplay | null>(null);
  useEscCloses(true, onClose);
  const buttons = <SidePaneButtons what="the page" closeTip="Close the page (Esc)" onFill={onFill} onClose={onClose} />;

  return (
    <aside
      ref={slide.ref}
      className={"pane-side side-page" + (slide.closing ? " closing" : "")}
      aria-label="Page in the side pane"
      inert={slide.closing}
    >
      <div className="pane-clip">
        <div className="pane-content">
          {inTask ? (
            <div className="task-tabs" role="tablist" aria-label="The task's page">
              <button
                role="tab"
                aria-selected={inTask.own}
                className={"task-tab task-tab-page" + (inTask.own ? " selected" : "")}
                title={inTask.own ? "The task's page" : "Back to the task's page"}
                onClick={() => !inTask.own && inTask.onOwn()}
              >
                <PageSign /> Page
              </button>
              <div className="spacer" />
              {buttons}
            </div>
          ) : (
            <PaneTitleBar>{buttons}</PaneTitleBar>
          )}
          <div className="side-page-scroll">
            <PageView
              key={id}
              ref={pageRef}
              id={id}
              diskVersion={diskVersion}
              reveal={reveal}
              onOpenLink={onOpenLink}
              onRenamed={onRenamed}
              display={display}
              onDisplay={setDisplay}
              onDeleted={onClose}
              onError={onError}
              onOpenPage={onOpenPage}
              reader={reader}
              linkable={linkable}
              bare={inTask?.own}
            />
          </div>
        </div>
      </div>
      <Resizer edge="left" label="Resize the side pane" width={width} limits={SIDE_PAGE_WIDTH} onResize={onResize} />
    </aside>
  );
}
