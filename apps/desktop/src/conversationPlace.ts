// Where the conversation is: filling the main pane, beside it, or put away
// (panes.ts). Once shown it stays in the window, hidden when put away, so
// an answer in the making isn't lost.

import { useEffect, useRef, useState } from "react";
import type { ChatPlace } from "./panes.ts";
import { chatPlace } from "./preferences.ts";

/**
 * `mainTaken`: something else is in the main pane. The conversation fills
 * the main pane only while nothing else is there: what opens there puts it
 * away. `used`: it has been shown since the window opened. `pane`: the pane
 * it's in, or was in when put away.
 */
export function useChatPlace(mainTaken: boolean) {
  const chatAt = chatPlace.use();
  const now: ChatPlace = chatAt === "main" && mainTaken ? "off" : chatAt;
  useEffect(() => {
    if (chatAt !== now) chatPlace.set(now);
  }, [chatAt, now]);
  const [used, setUsed] = useState(chatAt !== "off");
  useEffect(() => {
    if (chatAt !== "off") setUsed(true);
  }, [chatAt]);
  // Put away, it stays in the pane it was in: it slides out of the side
  // pane, and is gone from the main one at once.
  const pane = useRef<"main" | "side">(now === "main" ? "main" : "side");
  if (now !== "off") pane.current = now;
  return { chatNow: now, chatMain: now === "main", chatUsed: used, chatPane: pane.current };
}
