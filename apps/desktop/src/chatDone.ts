// Saying a conversation of no task is done, or that it isn't any more: from
// its title bar (ChatPanel.tsx), its row in Work's sidebar (ProjectWork.tsx)
// and "Done" (DoneView.tsx). The Rust side keeps it with the chat
// (`chat_done`); its agent says the same with `finish`.
import { failed, workspaceApi } from "./api.ts";

/**
 * What marks conversation `chat` of `workspace` (its folder) done, or with
 * `done` false opens it again, and reads the workspace's conversations
 * again (`listChats`).
 */
export function chatDone(workspace: string, deps: { listChats: () => void; setError: (message: string) => void }): (chat: string, done: boolean) => Promise<void> {
  return async (chat, done) => {
    try {
      await workspaceApi(workspace).chat.setDone(chat, done);
    } catch (e) {
      deps.setError(failed(done ? "mark the chat as done" : "open the chat again", e));
    }
    deps.listChats();
  };
}
