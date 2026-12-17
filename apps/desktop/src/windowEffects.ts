// What the window does on its own, apart from what it shows (WorkspaceView.tsx):
// saving the open page before the window goes away or loses focus, the
// Inbox's count on the app's icon, and a page an agent asks to show.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef } from "react";
import { events } from "./api.ts";

/** Calls `flush` when the window loses focus or is about to close (and so before a sync on refocus). `flush` must stay the same function. */
export function useSaveOnLeave(flush: () => void) {
  useEffect(() => {
    window.addEventListener("blur", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("blur", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, [flush]);
}

/** `count` on the app's icon, where the system shows one (the Dock on macOS); none at 0. */
export function useBadge(count: number) {
  useEffect(() => {
    getCurrentWindow()
      .setBadgeCount(count || undefined)
      .catch(() => {});
  }, [count]);
}

/** Calls `show` when an AI agent shows a page (show.rs), with the latest `show` each time. */
export function useShownPages(show: (workspace: string, id: string) => void) {
  const latest = useRef(show);
  latest.current = show;
  useEffect(() => {
    const unlisten = events.onShowPage((workspace, id) => latest.current(workspace, id));
    return () => void unlisten.then((f) => f());
  }, []);
}
