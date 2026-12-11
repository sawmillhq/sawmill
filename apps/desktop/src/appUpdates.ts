// The app's own version: a newer one, downloaded in the background to update to, and the running one's
// release notes until they've been seen.

import { useEffect, useState, useSyncExternalStore } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { type AppUpdate, events, updates } from "./api.ts";
import { notesSeen, unseenRelease } from "./releaseNotes.ts";

// A newer version (release builds only), and whether its dialog is open.
// Kept here, not in a component: the sidebar shows it, the update dialog
// and "Check for Updates…" open it, also over the welcome screen.
let update: AppUpdate | null = null;
let shown = false;
let listening = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (!listening) {
    listening = true;
    const set = (u: AppUpdate | null) => {
      update = u;
      changed();
    };
    void updates.status().then(set, () => {});
    void events.onUpdateStatus(set);
  }
  return () => void listeners.delete(listener);
};

/** The newer version found, if any, and how far it is. */
export const useAppUpdate = () => useSyncExternalStore(subscribe, () => update);
/** Whether the update dialog is open. */
export const useUpdateShown = () => useSyncExternalStore(subscribe, () => shown && update !== null);

export function showUpdate(open = true) {
  shown = open;
  changed();
}

/** How far a download is, 0 to 1; null when its size isn't known. */
export function downloadShare(status: AppUpdate["status"]): number | null {
  if (status.state === "installing" || status.state === "ready") return 1;
  if (status.state !== "downloading" || !status.total) return null;
  return Math.min(1, status.downloaded / status.total);
}

/** What the download is doing, in a few words. */
export function progressText(status: AppUpdate["status"]): string {
  if (status.state === "installing") return "Installing…";
  if (status.state !== "downloading") return "";
  const share = downloadShare(status);
  if (share !== null) return `Downloading… ${Math.floor(share * 100)}%`;
  return `Downloading… ${(status.downloaded / 1e6).toFixed(1)} MB`;
}

export function useAppUpdates() {
  // This version's release notes, pointed out until they've been seen.
  const [running, setRunning] = useState<string | null>(null);
  useEffect(() => void getVersion().then(setRunning, () => {}), []);
  const seen = notesSeen.use();
  const newNotes = running ? unseenRelease(running, seen) : null;
  const notesShown = () => {
    if (running) notesSeen.set(running);
  };
  return { newNotes, notesShown };
}
