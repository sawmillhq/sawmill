// The app's windows, each showing one workspace (windows.rs): which
// workspace each shows, the first opened first, as they open, close and
// switch.
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useEffect, useState } from "react";
import { type ShownWindow, api, events } from "./api.ts";

/** This window's label. */
export const thisWindow = () => getCurrentWebviewWindow().label;

/** The workspace this window was opened for, as the list has it; null for none (the main window at start). */
export function openedFor(list: ShownWindow[]): string | null {
  return list.find((w) => w.label === thisWindow())?.workspace ?? null;
}

/**
 * The window opened first, of those open, starts the scheduled skills of
 * every workspace, whichever it shows: a workspace no window shows keeps
 * running its schedules, and none runs twice.
 */
export function runsSchedules(list: ShownWindow[]): boolean {
  return list[0]?.label === thisWindow();
}

/** The windows open, as they change; empty until they're read. */
export function useWindows(): ShownWindow[] {
  const [list, setList] = useState<ShownWindow[]>([]);
  useEffect(() => {
    void api.windowList().then(setList, () => {});
    const unlisten = events.onWindowsChanged(setList);
    return () => void unlisten.then((f) => f());
  }, []);
  return list;
}
