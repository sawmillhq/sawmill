// A card in the Inbox's list: the row that opens its item, then all the
// item says (its summary, why it needs you, its text and facts, long text
// folded), and what it asks, to answer right there (InboxView.tsx). The
// blocks and the decision are drawn the same in the item opened.
import { type MouseEvent, type ReactNode, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, MessageSquare } from "lucide-react";
import type { AgentSummary, InboxItem } from "./api.ts";
import { answerHtml } from "./chat.ts";
import { AgentIcon } from "./IconPicker.tsx";
import { type Decision, type Chosen, blockOf, decisionOf, isAnswer, isChoice, itemWhen, wasUpdated } from "./inbox.ts";
import { keysLabel } from "./shortcuts.ts";
import { WorkspaceContext } from "./workspace.ts";

/** Who an item is from: its agent. */
export interface From {
  agent?: AgentSummary;
  name: string;
}

export function Card({
  item,
  from,
  chosen,
  focused,
  onOpen,
  onPick,
  onAnswer,
  onChat,
  onDone,
  onOpenLink,
  task,
  hasChat,
}: {
  item: InboxItem;
  from: From;
  /** The title of the task it came from, to name on its line; none when it's said elsewhere. */
  task?: string;
  /** What's chosen in its decision. */
  chosen: Chosen;
  /** It has a chat already, which "Chat" opens again. */
  hasChat: boolean;
  /** The keyboard is on it. */
  focused: boolean;
  onOpen: () => void;
  onPick: (pick: Chosen) => void;
  onAnswer: (pick: Chosen) => void;
  onChat: () => void;
  onDone: () => void;
  onOpenLink: (href: string) => void;
}) {
  const workspace = useContext(WorkspaceContext)!;
  const decision = useMemo(() => decisionOf(item.decision), [item.decision]);
  const { agent, name } = from;
  const li = useRef<HTMLLIElement>(null);
  // The card the keyboard moves to is in view.
  useLayoutEffect(() => {
    if (focused) li.current?.scrollIntoView({ block: "nearest" });
  }, [focused]);
  return (
    <li ref={li} className={"inbox-card" + (focused ? " focused" : "")}>
      <div className="inbox-card-top">
        <button className="inbox-row" title="Open it, with all of its context (O)" onClick={onOpen}>
          <span className="inbox-row-icon" aria-hidden>
            <AgentIcon icon={agent?.icon ?? null} agent={item.agent} workspace={workspace} size={20} />
          </span>
          <span className="inbox-row-text">
            <span className="inbox-row-top">
              <span className="inbox-row-title">{item.title}</span>
              <span className="muted small">{(wasUpdated(item) ? "Updated " : "") + itemWhen(item)}</span>
            </span>
            <span className="inbox-row-line muted">{[name, task, item.changed].filter(Boolean).join(" · ")}</span>
          </span>
          <ChevronRight className="inbox-row-open" size={16} aria-hidden />
        </button>
        {/* Nothing to answer: done once the person has done what it needs. */}
        {!decision && (
          <button className="button small" title="Take it out of the Inbox, on all your devices (D)" onClick={onDone}>
            <Check size={14} aria-hidden /> Done
          </button>
        )}
      </div>
      <div className="inbox-card-body">
        {item.summary && <p className="inbox-card-summary">{item.summary}</p>}
        {item.needs && (
          <p className="inbox-card-needs">
            <span className="muted">Needs you</span> {item.needs}
          </p>
        )}
        {item.blocks.length > 0 && (
          <Folded key={item.updated}>
            {item.blocks.map((block, i) => (
              <BlockView key={i} block={block} onOpenLink={onOpenLink} />
            ))}
          </Folded>
        )}
        {decision && (
          <DecisionView
            card
            decision={decision}
            chosen={chosen}
            to={name}
            onPick={onPick}
            onAnswer={onAnswer}
            onChat={onChat}
            hasChat={hasChat}
          />
        )}
      </div>
    </li>
  );
}

/**
 * What an item says, on its card: all of it, unless it's long. Then it's
 * folded to its first lines, fading out, with "Show more" to unfold it in
 * place, so it's read without opening the item.
 */
function Folded({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  });
  return (
    <div className="inbox-card-text">
      <div ref={box} className={"inbox-fold" + (open ? " open" : long ? " cut" : "")}>
        {children}
      </div>
      {long && (
        <button className="link inbox-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

/** One block of an item, as its agent wrote it: on its card, and in the item opened. */
export function BlockView({ block: raw, onOpenLink }: { block: unknown; onOpenLink: (href: string) => void }) {
  const block = useMemo(() => blockOf(raw), [raw]);
  const html = useMemo(() => (block.type === "text" ? answerHtml(block.text) : ""), [block]);
  if (block.type === "facts") {
    return (
      <dl className="inbox-facts">
        {block.facts.map((fact, i) => (
          <div key={i} className="inbox-fact">
            <dd>{fact.value}</dd>
            <dt>{fact.label}</dt>
          </div>
        ))}
      </dl>
    );
  }
  if (block.type === "unknown") return <p className="inbox-block muted small">This part needs a newer version of Sawmill.</p>;
  // Links open here (a page) or in the browser, never in the window itself.
  const openLink = (e: MouseEvent) => {
    const link = (e.target as HTMLElement).closest("a");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href");
    if (href) onOpenLink(href);
  };
  return <div className="chat-answer inbox-block" onClick={openLink} dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * The one thing an item asks. Several options are one to choose, or boxes
 * to tick where several can be chosen, with `chosen` chosen: what its
 * agent recommends, until the person chooses. Where the agent offers it,
 * "Other" is one more, with a line to answer in their own words. "Send"
 * sends it. One option alone is a button, something to agree to, and a
 * click answers. The answer goes to the agent `to`. As a `card` it's part
 * of the item's card in the list, with a quiet button to chat with the
 * agent instead, or to go back to the chat about it (`hasChat`).
 */
export function DecisionView({
  decision,
  chosen,
  to,
  card,
  hasChat,
  onPick,
  onAnswer,
  onChat,
}: {
  decision: Decision;
  chosen: Chosen;
  to: string;
  card?: boolean;
  hasChat?: boolean;
  onPick: (pick: Chosen) => void;
  onAnswer: (pick: Chosen) => void;
  onChat?: () => void;
}) {
  const name = useId();
  const { options, multiple } = decision;
  const pick = (label: string, on: boolean) =>
    onPick(
      multiple
        ? { ...chosen, options: on ? [...chosen.options, label] : chosen.options.filter((other) => other !== label) }
        : { options: [label] },
    );
  // "Other" chosen, with what's typed; where only one can be chosen, in place of an option.
  const other = (text: string | undefined) =>
    onPick(text === undefined ? { options: chosen.options } : { options: multiple ? chosen.options : [], other: text });
  // Choosing "Other" puts the keyboard in its line.
  const otherField = useRef<HTMLInputElement>(null);
  const otherChosen = chosen.other !== undefined;
  const wasChosen = useRef(otherChosen);
  useEffect(() => {
    if (otherChosen && !wasChosen.current) otherField.current?.focus();
    wasChosen.current = otherChosen;
  }, [otherChosen]);
  const enter = keysLabel("enter");
  const Question = card ? "h3" : "h2";
  return (
    <section className="inbox-decision" aria-label="Your answer">
      <Question className="inbox-question">{decision.question}</Question>
      {isChoice(decision) && (
        <div className="inbox-options" role={multiple ? "group" : "radiogroup"} aria-label={decision.question}>
          {options.map((option) => (
            <label key={option.label} className="check">
              <input
                type={multiple ? "checkbox" : "radio"}
                name={name}
                checked={chosen.options.includes(option.label)}
                onChange={(e) => pick(option.label, e.target.checked)}
              />
              <span>
                {option.label}
                {option.recommended && <span className="inbox-recommended">Recommended</span>}
                {option.detail && <span className="inbox-option-detail muted">{option.detail}</span>}
              </span>
            </label>
          ))}
          {decision.other && (
            <div className="check inbox-other">
              <input
                type={multiple ? "checkbox" : "radio"}
                name={name}
                aria-label="Other"
                checked={otherChosen}
                onChange={(e) => other(e.target.checked ? (chosen.other ?? "") : undefined)}
              />
              <input
                ref={otherField}
                className="input"
                placeholder="Other: say it in your own words…"
                aria-label="Other, in your own words"
                value={chosen.other ?? ""}
                onChange={(e) => other(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && isAnswer(chosen)) {
                    e.preventDefault();
                    onAnswer(chosen);
                  } else if (e.key === "Escape") e.currentTarget.blur();
                }}
              />
            </div>
          )}
        </div>
      )}
      <div className="inbox-actions">
        {!isChoice(decision) ? (
          <>
            <button className="button primary" title={`${options[0].label} (${enter})`} onClick={() => onAnswer({ options: [options[0].label] })}>
              {options[0].label}
            </button>
            {options[0].detail && <span className="muted">{options[0].detail}</span>}
          </>
        ) : (
          // Quiet: with several cards, "Send all" below them is the main button.
          <button className="button small" title={`Send (${enter})`} disabled={!isAnswer(chosen)} onClick={() => onAnswer(chosen)}>
            Send
          </button>
        )}
        {onChat && (
          <button
            className="link inbox-chat"
            title={hasChat ? `Back to your chat with ${to} about it, in the item (C)` : `When none of this will do: write to ${to} about it, in the item (C)`}
            onClick={onChat}
          >
            <MessageSquare size={14} aria-hidden /> {hasChat ? "Back to the chat" : "Chat"}
          </button>
        )}
      </div>
      {/* Said once, in the item: a list of cards doesn't repeat it. */}
      {!card && <p className="muted small">Your answer goes to {to}, which carries on from it.</p>}
    </section>
  );
}
