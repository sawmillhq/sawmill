// The conversation about an Inbox item, in the item, under its report and
// its decision (product-design.md, "The Inbox"). When no option will do,
// what's written here goes to the item's agent: in the chat the item has
// (`chatOf` in inbox.ts), or else in a new one about the item, on its task.
// The conversation carries on here, and it's an ordinary chat too, listed
// under its task, which the item's bar opens in full (InboxView.tsx).
import { useContext, useEffect, useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";
import { type ChatTurn, type InboxItem, type PageSummary, errorText } from "./api.ts";
import { answers, useAnswers } from "./ChatPanel.tsx";
import { Turn } from "./ChatTurn.tsx";
import { newChatId } from "./chat.ts";
import { useEmojiInput } from "./EmojiInput.tsx";
import { itemTask } from "./inbox.ts";
import { WorkspaceContext, useWorkspace } from "./workspace.ts";

export interface ItemChatProps {
  item: InboxItem;
  /** Its agent's name, for the message box. */
  agentName: string;
  /** The chat the item has; null: none yet. */
  chat: string | null;
  /** The person asked to write about the item: the message box takes the keyboard, then says so. */
  focus: boolean;
  onFocused: () => void;
  pages: PageSummary[];
  onOpenLink: (href: string) => void;
  onOpenPage: (id: string) => void;
  /** Saves what's open, so the agent reads what's on screen. */
  onBeforeAsk: () => Promise<void>;
}

/** Keyed by the item: each item its own conversation. */
export function ItemChat({
  item,
  agentName,
  chat: known,
  focus,
  onFocused,
  pages,
  onOpenLink,
  onOpenPage,
  onBeforeAsk,
}: ItemChatProps) {
  const workspace = useContext(WorkspaceContext)!;
  const { chat: chatApi } = useWorkspace();
  // A chat started here, until the list of chats has it.
  const [begun, setBegun] = useState<string | null>(null);
  const chat = known ?? begun;
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const emoji = useEmojiInput(input, draft, setDraft);
  // Drawn again as the answer being written changes.
  useAnswers();
  const inChat = answers.in(workspace, chat);
  const writing = inChat?.turn;

  // Its questions and answers so far; one started here has none to read.
  useEffect(() => {
    if (!chat || chat === begun) return;
    chatApi.read(chat).then(setTurns, (e) => setProblem(errorText(e)));
  }, [chat]);

  // An answer that ends shows here.
  useEffect(
    () =>
      answers.onEnded((answered) => {
        if (answered.workspace !== workspace || answered.chat !== chat) return;
        if ("turn" in answered) {
          const turn = answered.turn;
          setTurns((now) => (now.some((t) => t.asked === turn.asked) ? now : [...now, turn]));
        } else {
          // It never got asked: give the question back to try again.
          setProblem(answered.problem);
          setDraft((now) => now || answered.question);
        }
      }),
    [workspace, chat],
  );

  useEffect(() => {
    if (!focus) return;
    input.current?.focus();
    input.current?.scrollIntoView({ block: "nearest" });
    onFocused();
  }, [focus]);

  // As tall as what's typed, up to a few lines (styles/chat.css has the limit).
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  const send = (e?: { preventDefault: () => void }) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setProblem(null);
    const id = chat ?? newChatId();
    // A new chat is about the item, on its task, and named after what's written first: also one started
    // here whose first question never got asked.
    const fresh = !chat || (chat === begun && !turns.length && !writing);
    const task = fresh ? itemTask(item) : null;
    const where = { workspace, chat: id, agent: item.agent, ...task, ...(fresh ? { item: item.id } : {}) };
    if (fresh) setBegun(id);
    const ask: typeof chatApi.ask = (chat, agent, question, page, onProgress) =>
      chatApi.ask(chat, agent, question, page, onProgress, null, null, null, task, fresh ? item.id : null);
    void answers.say(ask, chatApi.steer, where, text, null, onBeforeAsk);
    if (fresh) answers.name(where, text, chatApi.name);
  };

  const shown = [...turns, ...(writing ? [writing] : [])];
  return (
    <section className="inbox-talk" aria-label={`Conversation with ${agentName}`}>
      {shown.map((turn) => (
        <Turn
          key={turn.asked}
          turn={turn}
          writing={turn === writing}
          asking={turn === writing ? inChat!.asking : []}
          onAnswer={(id, reply) =>
            void answers.answer({ workspace, chat: chat!, agent: item.agent }, id, reply, (where, id, reply) =>
              chatApi.answer(where.chat, id, reply, where.agent),
            )
          }
          pages={pages}
          onOpenLink={onOpenLink}
          onOpenPage={onOpenPage}
        />
      ))}
      {/* In view while the item is: it stays at the bottom of the window. */}
      <div className="inbox-talk-box">
        {problem && (
          <p className="error small chat-problem" role="alert">
            {problem}
          </p>
        )}
        <form className="chat-ask" onSubmit={send}>
          <textarea
            ref={input}
            rows={1}
            value={draft}
            placeholder={writing ? "Steer it while it works…" : `When none of this will do, write to ${agentName}…`}
            aria-label={`Write to ${agentName}`}
            {...emoji.fieldProps}
            onKeyDown={(e) => {
              if (emoji.onKeyDown(e)) return;
              // Enter sends; with Shift it's a new line. Not while a word is still being composed.
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e);
            }}
          />
          {writing && !draft.trim() ? (
            <button
              type="button"
              className="chat-send"
              title="Stop"
              aria-label="Stop"
              onClick={() => void chatApi.stop(chat!)}
            >
              <Square size={11} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              className="chat-send"
              title={writing ? "Tell it now" : "Send"}
              aria-label={writing ? "Tell it now" : "Send"}
              disabled={!draft.trim()}
            >
              <ArrowUp size={16} />
            </button>
          )}
          {emoji.menu}
        </form>
      </div>
    </section>
  );
}
