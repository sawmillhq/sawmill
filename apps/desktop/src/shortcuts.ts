// Keyboard shortcuts: one list, so menus, tooltips and the ⌘/ overview all
// show the same keys. "mod" is ⌘ on macOS and Ctrl elsewhere.

import { useEffect, useRef } from "react";

export const SHORTCUTS = {
  search: { keys: "mod+k", label: "Search" },
  toggleSidebar: { keys: "mod+\\", label: "Show or hide the sidebar" },
  newPage: { keys: "mod+n", label: "New page" },
  newSubpage: { keys: "mod+shift+n", label: "New page inside this one" },
  previousPage: { keys: "mod+alt+arrowup", label: "Previous page" },
  nextPage: { keys: "mod+alt+arrowdown", label: "Next page" },
  back: { keys: "mod+[", label: "Back" },
  forward: { keys: "mod+]", label: "Forward" },
  // On macOS the menu bar's "Close Tab" takes it (menu.rs).
  newTab: { keys: "mod+t", label: "New tab" },
  closeTab: { keys: "mod+w", label: "Close tab" },
  nextTab: { keys: "mod+shift+]", label: "Next tab" },
  previousTab: { keys: "mod+shift+[", label: "Previous tab" },
  // ⌘1 to ⌘8: that tab; ⌘9: the last, as in a browser. One row in the ⌘/ overview.
  tab1: { keys: "mod+1", label: "Tab 1 to 8, or the last" },
  tab2: { keys: "mod+2", label: "Tab 2" },
  tab3: { keys: "mod+3", label: "Tab 3" },
  tab4: { keys: "mod+4", label: "Tab 4" },
  tab5: { keys: "mod+5", label: "Tab 5" },
  tab6: { keys: "mod+6", label: "Tab 6" },
  tab7: { keys: "mod+7", label: "Tab 7" },
  tab8: { keys: "mod+8", label: "Tab 8" },
  tab9: { keys: "mod+9", label: "The last tab" },
  deletePage: { keys: "mod+shift+backspace", label: "Move page to Trash" },
  togglePeek: { keys: "mod+shift+enter", label: "Side pane: fill the window, or a row back beside its database" },
  syncNow: { keys: "mod+s", label: "Save and sync now" },
  showShortcuts: { keys: "mod+/", label: "Keyboard shortcuts" },
  toggleChat: { keys: "mod+l", label: "Ask AI: the conversation beside what's open" },
  newChat: { keys: "mod+shift+o", label: "New chat" },
  openSettings: { keys: "mod+,", label: "Settings" },
  // Handled in zoom.ts, which also takes ⌘= and the number pad.
  zoomIn: { keys: "mod+plus", label: "Zoom in" },
  zoomOut: { keys: "mod+minus", label: "Zoom out" },
  resetZoom: { keys: "mod+0", label: "Actual size" },
  toggleDevPanel: { keys: "mod+j", label: "Developer panel" },
  toggleDevPanelSize: { keys: "mod+shift+j", label: "Developer panel: fill the window" },
  copyLog: { keys: "mod+shift+c", label: "Developer log: copy" },
  filterLog: { keys: "mod+f", label: "Developer log: filter" },
} as const;

export type ShortcutId = keyof typeof SHORTCUTS;

/**
 * Keys in code blocks, handled by the editor; listed in the ⌘/ overview.
 * `typed` is shown as is; `keys` are combinations, as in SHORTCUTS.
 */
export const CODE_BLOCK_KEYS: { label: string; keys?: string[]; typed?: string }[] = [
  { label: "Start a code block", typed: "```" },
  { label: "Indent / outdent", keys: ["tab", "shift+tab"] },
  { label: "Move lines up / down", keys: ["alt+arrowup", "alt+arrowdown"] },
  { label: "Copy lines up / down", keys: ["shift+alt+arrowup", "shift+alt+arrowdown"] },
  { label: "Comment lines out or in", keys: ["mod+/"] },
  { label: "First character of the line", keys: ["home"] },
  { label: "Select the code", keys: ["mod+a"] },
  { label: "Leave the code block", keys: ["mod+enter"] },
];

/** Keys for blocks, handled by the editor; listed in the ⌘/ overview. */
export const BLOCK_KEYS: { label: string; keys: string[] }[] = [
  { label: "Select the block", keys: ["escape"] },
  { label: "Duplicate the block", keys: ["mod+d"] },
  { label: "Move the block up / down", keys: ["mod+shift+arrowup", "mod+shift+arrowdown"] },
  { label: "Delete the selected block", keys: ["backspace"] },
  { label: "Edit the selected block's text", keys: ["enter"] },
  { label: "Open or close a toggle", keys: ["mod+enter"] },
];

/**
 * Keys in the Inbox, handled by its view (`keyAction` in inbox.ts);
 * listed in the ⌘/ overview. They are plain keys, so they only count while
 * nothing is being typed.
 */
export const INBOX_KEYS: { label: string; keys?: string[]; typed?: string }[] = [
  { label: "Next / previous item", keys: ["j", "k"] },
  { label: "One at a time: previous / next item", keys: ["arrowleft", "arrowright"] },
  { label: "Choose an option, by its number (“Other” is the last)", typed: "1–6" },
  { label: "Send the item's answer", keys: ["enter"] },
  { label: "Send all answers", keys: ["mod+enter"] },
  { label: "Skip the item, without an answer", keys: ["s"] },
  { label: "Take back what was just sent or skipped", keys: ["mod+z"] },
  { label: "Open the item / back to the list", keys: ["o", "escape"] },
  { label: "Mark an item with nothing to answer done", keys: ["d"] },
];

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Whether "mod" (⌘ on macOS, Ctrl elsewhere) is held during a click or key press. */
export const modHeld = (event: { metaKey: boolean; ctrlKey: boolean }, mac = isMac) =>
  mac ? event.metaKey : event.ctrlKey;

/**
 * The key an event is for, by physical key where it matters: with ⌥ held,
 * macOS turns letters into symbols ("∆" for J), so `event.key` won't do.
 */
function keyOf(event: KeyboardEvent): string {
  const { code } = event;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code === "Slash") return "/";
  if (code === "Backslash") return "\\";
  if (code === "Comma") return ",";
  if (code === "BracketLeft") return "[";
  if (code === "BracketRight") return "]";
  return event.key.toLowerCase();
}

/** Whether `event` is exactly the combination `keys` (no extra modifiers). */
export function matches(keys: string, event: KeyboardEvent, mac = isMac): boolean {
  const parts = keys.split("+");
  const key = parts.at(-1)!;
  const want = new Set(parts.slice(0, -1));
  const mod = mac ? event.metaKey : event.ctrlKey;
  const otherMod = mac ? event.ctrlKey : event.metaKey;
  return (
    keyOf(event) === key &&
    mod === want.has("mod") &&
    !otherMod &&
    event.shiftKey === want.has("shift") &&
    event.altKey === want.has("alt")
  );
}

const MAC_SYMBOLS: Record<string, string> = {
  mod: "⌘",
  shift: "⇧",
  alt: "⌥",
  backspace: "⌫",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  escape: "Esc",
  enter: "↩",
  tab: "⇥",
  home: "Home",
  plus: "+",
  minus: "−",
};

const OTHER_NAMES: Record<string, string> = {
  mod: "Ctrl",
  shift: "Shift",
  alt: "Alt",
  backspace: "Backspace",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  escape: "Esc",
  enter: "Enter",
  tab: "Tab",
  home: "Home",
  plus: "Plus",
  minus: "Minus",
};

/** How to show a combination: "⌘⇧J" on macOS, "Ctrl+Shift+J" elsewhere. */
export function keysLabel(keys: string, mac = isMac): string {
  const names = mac ? MAC_SYMBOLS : OTHER_NAMES;
  const parts = keys.split("+").map((p) => names[p] ?? p.toUpperCase());
  return parts.join(mac ? "" : "+");
}

/** A tooltip such as "Copy (⌘⇧C)". */
export function tip(text: string, id: ShortcutId): string {
  return `${text} (${keysLabel(SHORTCUTS[id].keys)})`;
}

/**
 * Mark the window while "mod" is held (`data-mod-held` on <html>), so what a
 * ⌘-click would do can show before the click: a database row opens as the
 * full page. Pointer moves catch a key let go while the window was away.
 */
export function useModHeldMark() {
  useEffect(() => {
    const root = document.documentElement;
    const mark = (held: boolean) => {
      if (held !== root.hasAttribute("data-mod-held")) root.toggleAttribute("data-mod-held", held);
    };
    const onEvent = (e: KeyboardEvent | PointerEvent) => mark(modHeld(e));
    const clear = () => mark(false);
    window.addEventListener("keydown", onEvent, true);
    window.addEventListener("keyup", onEvent, true);
    window.addEventListener("pointermove", onEvent, true);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", onEvent, true);
      window.removeEventListener("keyup", onEvent, true);
      window.removeEventListener("pointermove", onEvent, true);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, []);
}

/**
 * Run handlers for shortcuts, wherever the focus is (the editor included).
 * Handlers that are undefined are ignored, so a shortcut only takes effect
 * where it means something. A handler that returns false passes the key on
 * (to the editor, say).
 */
export function useShortcuts(handlers: Partial<Record<ShortcutId, () => void | false>>) {
  const current = useRef(handlers);
  current.current = handlers;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      for (const [id, handler] of Object.entries(current.current)) {
        if (handler && matches(SHORTCUTS[id as ShortcutId].keys, event)) {
          if (handler() === false) return;
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    };
    // Capture, so the editor doesn't swallow them first.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

/** Whether the text cursor is in a code block, where some keys mean what they do in a code editor. */
export function inCodeBlock(): boolean {
  const node = window.getSelection()?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  return !!element?.closest(".page-code-block pre");
}
