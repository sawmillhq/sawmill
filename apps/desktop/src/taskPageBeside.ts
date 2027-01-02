// A task's page beside its conversations (tasks-design.md, "The task"). It
// shows there by itself when a task comes into view and the window has
// room for both, another task in view shows its own, and it leaves when
// what's in view is of no task. Put away by the person it stays away, on
// this device, until "Page" in a task's tabs brings it back.
import { useEffect } from "react";
import type { TaskSummary } from "./api.ts";
import { WORK_HOST } from "./panes.ts";
import { taskPage } from "./preferences.ts";
import type { useSidePage } from "./sidePane.ts";

export interface TaskInView {
  /** Work shows, not Library. */
  work: boolean;
  tasks: TaskSummary[];
  /** The task in view, whichever of its conversations shows, or its page. */
  task: string | undefined;
  /** Its conversation fills the main pane, and the window has room for a page beside it. */
  room: boolean;
  /** What's in view is of no task for certain: the Inbox, a project, a conversation of none. */
  other: boolean;
  /** Show a task's page in the main pane, in its conversation's place. */
  fill: (task: string) => void;
}

export function useTaskPageBeside(side: ReturnType<typeof useSidePage>, { work, tasks, task, room, other, fill }: TaskInView) {
  const wanted = taskPage.use() === "on";
  const isTask = (id: string | null) => tasks.some((t) => t.id === id);
  // The task whose page Work keeps beside, if it's one's.
  const held = work && isTask(side.held) ? side.held : null;
  const show = (id: string) => side.put("work", { host: WORK_HOST, page: id });

  // A task comes into view, or the window gets room for two: its page
  // takes another task's place there, and an empty place unless the person
  // put it away. A document beside stays.
  useEffect(() => {
    if (!work || !task || !isTask(task) || task === side.held) return;
    if (held || (!side.held && wanted && room)) show(task);
  }, [work, task, isTask(task ?? null), room]);
  // It leaves with its task, and where the window has no room for two:
  // there "Page" shows it in the conversation's place.
  useEffect(() => {
    if (held && (other || (task === held && !room))) side.put("work", null);
  }, [other, held, task, room]);

  return {
    /** "Page" in a task's tabs: beside its conversation where there is room, otherwise in its place. */
    page: (id: string) => {
      if (!room) return fill(id);
      taskPage.set("on");
      show(id);
    },
    /** The person puts the side pane's page away: a task's stays away from then on. */
    close: () => {
      if (isTask(side.shown)) taskPage.set("off");
      side.close();
    },
  };
}
