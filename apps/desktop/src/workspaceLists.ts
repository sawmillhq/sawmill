// What the window lists of every open workspace: its folders, pages, agents, Inbox
// items, tasks, chats and sync status, read as workspaces open and again when asked.

import { useCallback, useEffect, useState } from "react";
import { type AgentSummary, type ChatSummary, type FolderInfo, type InboxItem, type PageSummary, type SyncStatus, type TaskSummary, events, failed, workspaceApi } from "./api.ts";
import { answers } from "./ChatPanel.tsx";

/** `openPaths`: the open workspaces' paths, one per line. */
export function useWorkspaceLists(openPaths: string, setError: (message: string | null) => void) {
  const [pages, setPages] = useState<Record<string, PageSummary[]>>({});
  const [folders, setFolders] = useState<Record<string, FolderInfo[]>>({});
  const [statuses, setStatuses] = useState<Record<string, SyncStatus | null>>({});
  const [agents, setAgents] = useState<Record<string, AgentSummary[]>>({});
  const [inboxItems, setInboxItems] = useState<Record<string, InboxItem[]>>({});
  // Each open workspace's chats, the newest first, for Activity.
  const [chats, setChats] = useState<Record<string, ChatSummary[]>>({});
  // Each open workspace's tasks, which gather its chats and Inbox items in Activity.
  const [tasks, setTasks] = useState<Record<string, TaskSummary[]>>({});

  const reload = useCallback(
    async (workspace: string) => {
      // Files changed: an agent may have been made, changed or removed too.
      workspaceApi(workspace)
        .agents.list()
        .then((list) => setAgents((now) => ({ ...now, [workspace]: list })), () => {});
      // Or started or finished a task.
      workspaceApi(workspace)
        .tasks.list()
        .then((list) => setTasks((now) => ({ ...now, [workspace]: list })), () => {});
      // A folder may have been made, renamed or deleted, here or on another device.
      workspaceApi(workspace)
        .folders.list()
        .then((list) => setFolders((now) => ({ ...now, [workspace]: list })), () => {});
      // Or reported something, or an item was marked done on another device.
      workspaceApi(workspace)
        .inbox.list()
        .then((list) => setInboxItems((now) => ({ ...now, [workspace]: list })), () => {});
      try {
        const list = await workspaceApi(workspace).listPages();
        setPages((now) => ({ ...now, [workspace]: list }));
        return list;
      } catch (e) {
        setError(failed("read the pages of this workspace", e));
        return [];
      }
    },
    [setError],
  );

  // Chats are kept on this device, apart from the files: they change as answers end.
  const listChats = useCallback(
    (workspace: string) =>
      void workspaceApi(workspace)
        .chat.list()
        .then((found) => setChats((now) => ({ ...now, [workspace]: found.chats })), () => {}),
    [],
  );
  useEffect(() => answers.onEnded((answered) => listChats(answered.workspace)), [listChats]);
  useEffect(() => answers.onNamed(listChats), [listChats]);

  // Every open workspace's pages, chats and sync status, as workspaces open.
  useEffect(() => {
    for (const workspace of openPaths.split("\n")) {
      void reload(workspace);
      listChats(workspace);
      void workspaceApi(workspace)
        .syncStatus()
        .then((s) => s && setStatuses((now) => (now[workspace] ? now : { ...now, [workspace]: s })), () => {});
    }
  }, [openPaths, reload, listChats]);
  useEffect(() => {
    const unlisten = events.onSyncStatus((workspace, status) => setStatuses((now) => ({ ...now, [workspace]: status })));
    return () => void unlisten.then((f) => f());
  }, []);

  return { pages, folders, statuses, agents, inboxItems, setInboxItems, chats, tasks, reload, listChats };
}
