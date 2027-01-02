// Doing, answering and skipping the Inbox's items: each leaves the list at
// once, and an answer or a skip waits a moment before it goes, so it can be
// taken back.

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { type ChatSummary, type InboxItem, type PageSummary, failed, workspaceApi } from "./api.ts";
import { answers } from "./ChatPanel.tsx";
import { newChatId } from "./chat.ts";
import { type ItemAnswer, type ItemRef, type Outgoing, type SkippedItem, Held, answersChat, byAgent, isSkip, sameItem } from "./inbox.ts";

/** The Inbox's items of `workspace` (its folder), as they're done, answered and skipped; `chats`: its chats. */
export function useInboxAnswers(
  workspace: string,
  chats: ChatSummary[],
  setInboxItems: (update: (now: InboxItem[]) => InboxItem[]) => void,
  reload: () => Promise<PageSummary[]>,
  setError: (message: string | null) => void,
) {
  // Done or answered: gone from the list right away, and from the file a moment later.
  const dropItem = (item: ItemRef) => setInboxItems((now) => now.filter((i) => !sameItem(i, item)));
  const doneItem = async (item: ItemRef) => {
    dropItem(item);
    try {
      await workspaceApi(workspace).inbox.done(item.agent, item.id);
    } catch (e) {
      setError(failed("take it out of the Inbox", e));
      void reload();
    }
  };
  const skipItem = async (item: SkippedItem) => {
    dropItem(item);
    try {
      // Changed by its agent meanwhile, it's back: the person hasn't seen that.
      if (!(await workspaceApi(workspace).inbox.skip(item.agent, item.id, item.seen))) void reload();
    } catch (e) {
      setError(failed("skip the item", e));
      void reload();
    }
  };

  // Items' decisions answered, one or several at once: each agent carries
  // on from its answers in the chat it reported them in, or else a new one,
  // which nobody has to open. If they don't get through, the items are back
  // and the window says why.
  const relays = useRef(new Set<string>());
  const sendAnswers = (given: ItemAnswer[]) => {
    for (const group of byAgent(given)) {
      const { agent } = group[0];
      group.forEach(dropItem);
      const kept = answersChat(group, workspace, chats, answers.all());
      const chat = kept ?? newChatId();
      relays.current.add(`${workspace}\n${chat}`);
      const said = group.map((one) => one.said).join("\n");
      // It carries on in the items' task, which the Rust side finds from them too.
      const { task } = group[0];
      const where = { workspace: workspace, chat, agent, task };
      void answers.ask(
        (chat, _agent, _question, _page, onProgress) =>
          workspaceApi(workspace).inbox.answer(
            chat,
            agent,
            group.map((one) => ({ id: one.id, options: one.options, ...(one.other ? { other: one.other } : {}) })),
            said,
            onProgress,
          ),
        where,
        said,
        null,
      );
      // A new one is named after them; the one they were reported in has its name.
      if (!kept) answers.name(where, said, workspaceApi(workspace).chat.name);
    }
  };
  // What's given waits a moment before it goes, out of the list already, so it can be taken back.
  const send = (given: Outgoing[]) => {
    for (const item of given.filter(isSkip)) void skipItem(item);
    sendAnswers(given.filter((one): one is ItemAnswer => !isSkip(one)));
  };
  const sending = useRef(send);
  sending.current = send;
  const held = useMemo(() => new Held((given) => sending.current(given)), []);
  const heldItems = useSyncExternalStore(held.subscribe, held.all);
  useEffect(
    () =>
      answers.onEnded((answered) => {
        if (!relays.current.delete(`${answered.workspace}\n${answered.chat}`)) return;
        const problem = "turn" in answered ? answered.turn.problem : answered.problem;
        if (problem) setError(`Your answer didn't get through. ${problem}`);
        // The item is back then; or the agent left something new.
        void reload();
      }),
    [reload, setError],
  );

  return { doneItem, held, heldItems };
}
