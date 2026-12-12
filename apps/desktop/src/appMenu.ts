// What the menu bar asks of the window: "Settings…" and "What's New…" in
// the app menu, and "New Tab" and "Close Tab" in the File menu, which take
// ⌘T and ⌘W before the window sees them (menu.rs). None of them while the welcome screen
// covers the window.
import { useEffect, useRef } from "react";
import { events } from "./api.ts";

export function useAppMenu(covered: boolean, handlers: { openSettings: () => void; showWhatsNew: () => void; closeTab: () => void; newTab: () => void }) {
  const now = useRef({ covered, handlers });
  now.current = { covered, handlers };
  useEffect(() => {
    const when = (run: () => void) => () => {
      if (!now.current.covered) run();
    };
    const unlisten = [
      events.onOpenSettings(when(() => now.current.handlers.openSettings())),
      events.onOpenWhatsNew(when(() => now.current.handlers.showWhatsNew())),
      events.onCloseTab(when(() => now.current.handlers.closeTab())),
      events.onNewTab(when(() => now.current.handlers.newTab())),
    ];
    return () => unlisten.forEach((u) => void u.then((f) => f()));
  }, []);
}
