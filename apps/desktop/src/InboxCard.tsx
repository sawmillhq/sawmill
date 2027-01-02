// A card in the Inbox's list: the row that opens its item, then all the
// item says (its summary, why it needs you, its text and facts, long text
// folded), and what it asks, to answer right there (InboxView.tsx). The
// blocks and the decision are drawn the same in the item opened.
import { type MouseEvent, type ReactNode, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import type { ProjectSummary, InboxItem } from "./api.ts";
import { answerHtml } from "./chat.ts";
import { ProjectIcon } from "./IconPicker.tsx";
import { type Decision, type Chosen, answerNow, blockOf, decisionOf, isAnswer, isChoice, itemWhen, wasUpdated } from "./inbox.ts";
import { keysLabel } from "./shortcuts.ts";
import { WorkspaceContext } from "./workspace.ts";

/** Who an item is from: its agent. */
export interface From {
  agent?: ProjectSummary;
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
  onSkip,
  onDone,
  onOpenLink,
  task,
}: {
  item: InboxItem;
  from: From;
  /** The title of the task it came from, to name on its line; none when it's said elsewhere. */
  task?: string;
  /** What's chosen in its decision. */
  chosen: Chosen;
  /** The keyboard is on it. */
  focused: boolean;
  onOpen: () => void;
  onPick: (pick: Chosen) => void;
  onAnswer: (pick: Chosen) => void;
  onSkip: () => void;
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
            <ProjectIcon icon={agent?.icon ?? null} project={item.agent} workspace={workspace} size={20} />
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
          <div className="inbox-card-out">
            <SkipButton small onSkip={onSkip} />
            <button className="button small" title="Take it out of the Inbox, on all your devices (D)" onClick={onDone}>
              <Check size={14} aria-hidden /> Done
            </button>
          </div>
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
            onSkip={onSkip}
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

/** Takes an item out of the Inbox without dealing with it: on every item, beside what answers it. */
export function SkipButton({ small, onSkip }: { small?: boolean; onSkip: () => void }) {
  return (
    <button
      className={"button" + (small ? " small" : "")}
      title="Take it out of the Inbox without an answer. Its agent is told the next time it runs (S)"
      onClick={onSkip}
    >
      Skip
    </button>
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
 * agent recommends, until the person chooses. "Other" is always one more,
 * with a box to answer in their own words. "Send" sends it. One option
 * alone is a button, something to agree to, and a click answers; what's
 * typed in the box goes in its place. The answer goes to the agent `to`.
 * "Skip" is there for no answer at all.
 * As a `card` it's part of the item's card in the list.
 */
export function DecisionView({
  decision,
  chosen,
  to,
  card,
  onPick,
  onAnswer,
  onSkip,
}: {
  decision: Decision;
  chosen: Chosen;
  to: string;
  card?: boolean;
  onPick: (pick: Chosen) => void;
  onAnswer: (pick: Chosen) => void;
  onSkip: () => void;
}) {
  const name = useId();
  const { options, multiple } = decision;
  const choice = isChoice(decision);
  const pick = (label: string, on: boolean) =>
    onPick(
      multiple
        ? { ...chosen, options: on ? [...chosen.options, label] : chosen.options.filter((other) => other !== label) }
        : { options: [label] },
    );
  // "Other" chosen, with what's typed; where only one can be chosen, in place of an option.
  const other = (text: string | undefined) =>
    onPick(text === undefined ? { options: chosen.options } : { options: multiple ? chosen.options : [], other: text });
  // Choosing "Other" puts the keyboard in its box.
  const otherField = useRef<HTMLTextAreaElement>(null);
  const otherChosen = chosen.other !== undefined;
  const wasChosen = useRef(otherChosen);
  useEffect(() => {
    if (otherChosen && !wasChosen.current) otherField.current?.focus();
    wasChosen.current = otherChosen;
  }, [otherChosen]);
  // As tall as what's typed, up to a limit (styles/inbox.css).
  useLayoutEffect(() => {
    const el = otherField.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [chosen.other]);
  const typed = !!chosen.other?.trim();
  const otherBox = (
    <textarea
      ref={otherField}
      className="input"
      rows={2}
      placeholder={choice ? "Other: say it in your own words…" : "Or say it in your own words…"}
      aria-label="Other, in your own words"
      value={chosen.other ?? ""}
      onChange={(e) => other(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        // Enter sends what's typed here; with Shift it's a new line.
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (typed) onAnswer(chosen);
        } else if (e.key === "Escape") {
          // Left empty, it isn't chosen.
          if (!typed) other(undefined);
          e.currentTarget.blur();
        }
      }}
    />
  );
  const enter = keysLabel("enter");
  const Question = card ? "h3" : "h2";
  return (
    <section className="inbox-decision" aria-label="Your answer">
      <Question className="inbox-question">{decision.question}</Question>
      {choice ? (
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
          <div className="check inbox-other">
            <input
              type={multiple ? "checkbox" : "radio"}
              name={name}
              aria-label="Other"
              checked={otherChosen}
              onChange={(e) => other(e.target.checked ? (chosen.other ?? "") : undefined)}
            />
            {otherBox}
          </div>
        </div>
      ) : (
        <div className="inbox-other">{otherBox}</div>
      )}
      <div className="inbox-actions">
        {choice || typed ? (
          // Quiet: with several cards, "Send all" below them is the main button.
          <button className="button small" title={`Send (${enter})`} disabled={!isAnswer(chosen)} onClick={() => onAnswer(chosen)}>
            {choice ? "Send" : "Send your answer"}
          </button>
        ) : (
          <>
            <button
              className="button primary"
              title={`${options[0].label} (${enter})`}
              onClick={() => onAnswer(answerNow(decision, chosen))}
            >
              {options[0].label}
            </button>
            {options[0].detail && <span className="muted">{options[0].detail}</span>}
          </>
        )}
        <SkipButton small={choice || typed} onSkip={onSkip} />
      </div>
      {/* Said once, in the item: a list of cards doesn't repeat it. */}
      {!card && <p className="muted small">Your answer goes to {to}, which carries on from it.</p>}
    </section>
  );
}
