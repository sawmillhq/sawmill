// What the Trash shows of an item (TrashView.tsx). What's in it is read
// from the workspace's history (src-tauri/src/trash.rs), and its chats
// deleted on this device.
import type { TrashItem } from "./api.ts";
import { chatWhen } from "./chat.ts";

/** Whether `query` is in an item's title or where it was, ignoring case. */
export function matches(item: TrashItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.title || "Untitled", item.parentTitle ?? ""].some((text) => text.toLowerCase().includes(q));
}

/** Where it was: "In Plans", "In Contacts" (a row), "Skill of Helper", "Database", "Project", "Folder", "Chat with Sawyer"; null for a page at the top level. */
export function whereItWas(item: TrashItem): string | null {
  const parent = item.parentTitle === null ? null : item.parentTitle || "Untitled";
  if (item.kind === "chat") return parent === null ? "Chat" : `Chat with ${parent}`;
  if (item.kind === "skill") return parent === null ? "Skill" : `Skill of ${parent}`;
  if (item.kind === "table") return "Database";
  if (item.kind === "project") return "Project";
  if (item.kind === "folder") return "Folder";
  return parent === null ? null : `In ${parent}`;
}

/** "In Plans · Yesterday by Ada": where it was, when it was deleted and by whom (a chat: by whoever uses this device). */
export function trashLine(item: TrashItem, now = Date.now(), locale?: string): string {
  const when = chatWhen(item.time * 1000, now, locale);
  const deleted = item.kind === "chat" ? when : `${when} by ${item.by || "someone"}`;
  const where = whereItWas(item);
  return where ? `${where} · ${deleted}` : deleted;
}
