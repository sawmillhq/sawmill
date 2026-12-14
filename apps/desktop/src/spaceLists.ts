// What the window lists of every open space: its folders, pages, agents, Inbox
// items, tasks, chats and sync status, read as spaces open and again when asked.

import { useCallback, useEffect, useState } from "react";
import { type AgentSummary, type ChatSummary, type FolderInfo, type InboxItem, type PageSummary, type SyncStatus, type TaskSummary, events, failed, spaceApi } from "./api.ts";
import { answers } from "./ChatPanel.tsx";

/** `openPaths`: the open spaces' paths, one per line. */
export function useSpaceLists(openPaths: string, setError: (message: string | null) => void) {
  const [pages, setPages] = useState<Record<string, PageSummary[]>>({});
  const [folders, setFolders] = useState<Record<string, FolderInfo[]>>({});
  const [statuses, setStatuses] = useState<Record<string, SyncStatus | null>>({});
  const [agents, setAgents] = useState<Record<string, AgentSummary[]>>({});
  const [inboxItems, setInboxItems] = useState<Record<string, InboxItem[]>>({});
  // Each open space's chats, the newest first, for Activity.
  const [chats, setChats] = useState<Record<string, ChatSummary[]>>({});
  // Each open space's tasks, which gather its chats and Inbox items in Activity.
  const [tasks, setTasks] = useState<Record<string, TaskSummary[]>>({});

  const reload = useCallback(
    async (space: string) => {
      // Files changed: an agent may have been made, changed or removed too.
      spaceApi(space)
        .agents.list()
        .then((list) => setAgents((now) => ({ ...now, [space]: list })), () => {});
      // Or started or finished a task.
      spaceApi(space)
        .tasks.list()
        .then((list) => setTasks((now) => ({ ...now, [space]: list })), () => {});
      // A folder may have been made, renamed or deleted, here or on another device.
      spaceApi(space)
        .folders.list()
        .then((list) => setFolders((now) => ({ ...now, [space]: list })), () => {});
      // Or reported something, or an item was marked done on another device.
      spaceApi(space)
        .inbox.list()
        .then((list) => setInboxItems((now) => ({ ...now, [space]: list })), () => {});
      try {
        const list = await spaceApi(space).listPages();
        setPages((now) => ({ ...now, [space]: list }));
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
    (space: string) =>
      void spaceApi(space)
        .chat.list()
        .then((found) => setChats((now) => ({ ...now, [space]: found.chats })), () => {}),
    [],
  );
  useEffect(() => answers.onEnded((answered) => listChats(answered.workspace)), [listChats]);
  useEffect(() => answers.onNamed(listChats), [listChats]);

  // Every open space's pages, chats and sync status, as spaces open.
  useEffect(() => {
    for (const space of openPaths.split("\n")) {
      void reload(space);
      listChats(space);
      void spaceApi(space)
        .syncStatus()
        .then((s) => s && setStatuses((now) => (now[space] ? now : { ...now, [space]: s })), () => {});
    }
  }, [openPaths, reload, listChats]);
  useEffect(() => {
    const unlisten = events.onSyncStatus((space, status) => setStatuses((now) => ({ ...now, [space]: status })));
    return () => void unlisten.then((f) => f());
  }, []);

  return { pages, folders, statuses, agents, inboxItems, setInboxItems, chats, tasks, reload, listChats };
}
