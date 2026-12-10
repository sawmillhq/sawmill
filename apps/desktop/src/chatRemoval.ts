// Deleting a conversation, from the Activity view (ActivityView.tsx).
import type { ActivityRow } from "./activity.ts";
import { failed, spaceApi } from "./api.ts";
import { ask } from "./Dialogs.tsx";

/**
 * What deletes a conversation, after asking. One that shows in the
 * conversation's pane (`showing`) gives way to a new one with the same
 * agent (`startNew`).
 */
export function chatRemoval(deps: {
  showing: { space: string; chat: string } | null;
  startNew: (agent: string | null) => void;
  /** Read a space's conversations again. */
  listChats: (space: string) => void;
  setError: (message: string) => void;
}): (row: ActivityRow) => Promise<void> {
  return async (row) => {
    try {
      const sure = await ask(
        `Delete “${row.title}”? It's removed from this device. What it changed in your pages stays.`,
        { title: "Delete chat", okLabel: "Delete", danger: true },
      );
      if (!sure) return;
      await spaceApi(row.space).chat.delete(row.id);
      if (deps.showing?.space === row.space && deps.showing.chat === row.id) deps.startNew(row.agent);
    } catch (e) {
      deps.setError(failed("delete the chat", e));
    }
    deps.listChats(row.space);
  };
}
