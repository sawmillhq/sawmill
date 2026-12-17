// Deleting a conversation, from the Activity view (ActivityView.tsx).
import type { ActivityRow } from "./activity.ts";
import { failed, workspaceApi } from "./api.ts";

/**
 * What moves a conversation of `workspace` (its folder) to the
 * Trash, where it can be restored, so without asking first. One that shows
 * in the conversation's pane (`showing`) gives way to a new one with the
 * same agent (`startNew`).
 */
export function chatRemoval(
  workspace: string,
  deps: {
    showing: string | null;
    startNew: (agent: string | null) => void;
    /** Read the workspace's conversations again. */
    listChats: () => void;
    setError: (message: string) => void;
  },
): (row: ActivityRow) => Promise<void> {
  return async (row) => {
    try {
      await workspaceApi(workspace).chat.delete(row.id);
      if (deps.showing === row.id) deps.startNew(row.agent);
    } catch (e) {
      deps.setError(failed("delete the chat", e));
    }
    deps.listChats();
  };
}
