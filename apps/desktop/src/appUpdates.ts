// The app's own version: a newer one installed in the background, and the
// running one's release notes until they've been seen.

import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { events, updates } from "./api.ts";
import { notesSeen, unseenRelease } from "./releaseNotes.ts";

export function useAppUpdates() {
  // A newer version installed in the background (release builds only).
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  useEffect(() => {
    void updates.ready().then(setUpdateVersion, () => {});
    const unlisten = events.onUpdateReady(setUpdateVersion);
    return () => void unlisten.then((f) => f());
  }, []);
  // This version's release notes, pointed out until they've been seen.
  const [running, setRunning] = useState<string | null>(null);
  useEffect(() => void getVersion().then(setRunning, () => {}), []);
  const seen = notesSeen.use();
  const newNotes = running ? unseenRelease(running, seen) : null;
  const notesShown = () => {
    if (running) notesSeen.set(running);
  };
  return { updateVersion, newNotes, notesShown };
}
