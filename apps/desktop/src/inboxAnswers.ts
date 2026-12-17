// Doing and answering the Inbox's items: each leaves the list at once, and
// an answer waits a moment before it goes, so it can be taken back.

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { type InboxItem, type PageSummary, failed, spaceApi } from "./api.ts";
import { answers } from "./ChatPanel.tsx";
import { newChatId } from "./chat.ts";
import { type ItemAnswer, type ItemRef, Held, byAgent, sameItem } from "./inbox.ts";

/** The Inbox's items of workspace `space` (its folder), as they're done and answered. */
export function useInboxAnswers(
  space: string,
  setInboxItems: (update: (now: InboxItem[]) => InboxItem[]) => void,
  reload: () => Promise<PageSummary[]>,
  setError: (message: string | null) => void,
) {
  // Done or answered: gone from the list right away, and from the file a moment later.
  const dropItem = (item: ItemRef) => setInboxItems((now) => now.filter((i) => !sameItem(i, item)));
  const doneItem = async (item: ItemRef) => {
    dropItem(item);
    try {
      await spaceApi(space).inbox.done(item.agent, item.id);
    } catch (e) {
      setError(failed("take it out of the Inbox", e));
      void reload();
    }
  };

  // Items' decisions answered, one or several at once: each agent carries
  // on from its answers in a chat of its own, which nobody has to open. If
  // they don't get through, the items are back and the window says why.
  const relays = useRef(new Set<string>());
  const sendAnswers = (given: ItemAnswer[]) => {
    for (const group of byAgent(given)) {
      const { agent } = group[0];
      group.forEach(dropItem);
      const chat = newChatId();
      relays.current.add(`${space}\n${chat}`);
      const said = group.map((one) => one.said).join("\n");
      // It carries on in the items' task, which the Rust side finds from them too.
      const { task, step } = group[0];
      const where = { workspace: space, chat, agent, task, step };
      void answers.ask(
        (chat, _agent, _question, _page, onProgress) =>
          spaceApi(space).inbox.answer(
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
      answers.name(where, said, spaceApi(space).chat.name);
    }
  };
  // An answer waits a moment before it goes, out of the list already, so it can be taken back.
  const sending = useRef(sendAnswers);
  sending.current = sendAnswers;
  const held = useMemo(() => new Held((given) => sending.current(given)), []);
  const heldAnswers = useSyncExternalStore(held.subscribe, held.all);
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

  return { doneItem, held, heldAnswers };
}
