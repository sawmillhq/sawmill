// A turn of a conversation, as the chat shows it: a question, its answer,
// what it did on the way and what it asks to do on this device. The chat
// (ChatPanel.tsx) and an Inbox item's conversation (ItemChat.tsx) draw them.
import { type MouseEvent, useEffect, useMemo, useState } from "react";
import { Check, Clock, Copy, FileText, Globe, Search, Terminal } from "lucide-react";
import type { ChatAsking, ChatReply, ChatSaid, ChatStep, ChatTurn, PageSummary } from "./api.ts";
import {
  type StepGroup,
  type TurnPart,
  answerHtml,
  changedPages,
  groupSteps,
  messageWhen,
  stepLabel,
  stepsLabel,
  tookLabel,
  turnParts,
} from "./chat.ts";
import { SawSpinner } from "./Graphics.tsx";

/** What a turn opens: a page it read or changed, or a link in its answer. */
interface Opens {
  pages: PageSummary[];
  onOpenLink: (href: string) => void;
  onOpenPage: (id: string) => void;
}

/**
 * A question, its answer, the pages it changed and, folded away, what it did.
 * While it's written, what it asks to do on this device, for the person's yes.
 */
export function Turn({
  turn,
  writing,
  asking,
  onAnswer,
  pages,
  onOpenLink,
  onOpenPage,
}: {
  turn: ChatTurn;
  writing: boolean;
  asking: ChatAsking[];
  onAnswer: (id: string, reply: ChatReply) => void;
} & Opens) {
  // What it said and did on the way, and its answer, with what the person said meanwhile where they said it.
  const { work, answer } = useMemo(() => {
    const parts = turnParts(turn, writing);
    return { work: groupSteps(parts.work), answer: parts.answer };
  }, [turn, writing]);
  const answerText = answer.flatMap((part) => ("markdown" in part ? [part.markdown] : [])).join("").trim();
  const changed = changedPages(turn.steps, pages);
  // How long it's been at it, counting up while it's written.
  const now = useNow(writing);

  // Links in the answer open here (a page) or in the browser, never in the window itself.
  const openLink = (e: MouseEvent) => {
    const link = (e.target as HTMLElement).closest("a");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href");
    if (href) onOpenLink(href);
  };
  const show = (part: TurnPart | { group: StepGroup }, i: number) =>
    "said" in part ? (
      <SaidMeanwhile key={i} said={part.said} writing={writing} />
    ) : "group" in part ? (
      <StepGroupLine key={i} group={part.group} />
    ) : "step" in part ? (
      <StepLine key={i} step={part.step} pages={pages} onOpenPage={onOpenPage} />
    ) : (
      <Markdown key={i} markdown={part.markdown} onClick={openLink} />
    );
  const took = turn.answered ? tookLabel(turn.answered - turn.asked) : null;

  return (
    <div className="chat-turn">
      <div className="chat-message chat-message-question">
        <div className="chat-question">{turn.question}</div>
        <div className="chat-meta muted">
          <CopyButton text={turn.question} what="your message" />
          <time dateTime={new Date(turn.asked).toISOString()}>{messageWhen(turn.asked)}</time>
        </div>
      </div>
      {/* While it works everything shows as it comes; once it's done, what came on the way folds away. */}
      {writing ? (
        work.map(show)
      ) : work.length > 0 ? (
        <details className="chat-work">
          <summary>
            {took ? `${turn.stopped || turn.problem ? "Ran" : "Worked"} for ${took}` : stepsLabel(turn.steps)}
          </summary>
          <div className="chat-work-parts">{work.map(show)}</div>
        </details>
      ) : null}
      <div className="chat-message chat-message-answer">
        {answer.map(show)}
        {!writing && (answerText || turn.answered) && (
          <div className="chat-meta muted">
            {answerText && <CopyButton text={answerText} what="the answer" />}
            {turn.answered && (
              <time dateTime={new Date(turn.answered).toISOString()}>{messageWhen(turn.answered)}</time>
            )}
          </div>
        )}
      </div>
      {asking.map((one) => (
        <AskingCard key={one.id} asking={one} onAnswer={(reply) => onAnswer(one.id, reply)} />
      ))}
      {writing && !asking.length && (
        <div className="chat-working muted">
          <SawSpinner size={14} />
          {turn.answer.trim() || turn.steps.length ? "Working…" : "Thinking…"}
          <span className="chat-took" title="How long it's been working">
            {tookLabel(now - turn.asked)}
          </span>
        </div>
      )}
      {turn.problem && (
        <p className="error chat-note" role="alert">
          {turn.problem}
        </p>
      )}
      {turn.stopped && <p className="muted small chat-note">Stopped.</p>}
      {turn.notice && <p className="muted small chat-note">{turn.notice}</p>}
      {changed.length > 0 && (
        <div className="chat-changed">
          {changed.map((p) => (
            <button key={p.id} className="chat-page" title={`Open “${p.title}”`} onClick={() => onOpenPage(p.id)}>
              <FileText size={13} aria-hidden />
              <span>{p.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Part of an answer's Markdown, drawn. */
function Markdown({ markdown, onClick }: { markdown: string; onClick: (e: MouseEvent) => void }) {
  const html = useMemo(() => answerHtml(markdown), [markdown]);
  return <div className="chat-answer" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

const GROUP_ICONS = { command: Terminal, file: FileText, search: Search, web: Globe };

/** Steps on this device as one line, "Ran 2 commands", which opens to show each. */
function StepGroupLine({ group }: { group: StepGroup }) {
  const Icon = GROUP_ICONS[group.kind];
  const failed = group.steps.filter((step) => step.failed).length;
  return (
    <details className="chat-step-group">
      <summary>
        <Icon size={13} aria-hidden />
        <span>
          {group.label}
          {failed > 0 && ` (${failed === group.steps.length ? "" : `${failed} `}didn't work)`}
        </span>
      </summary>
      <div className="chat-work-parts">
        {group.steps.map((step, i) => (
          <StepLine key={i} step={step} />
        ))}
      </div>
    </details>
  );
}

/** A step it took, on a line of its own; a page it read or changed opens from it. */
function StepLine({
  step,
  pages = [],
  onOpenPage,
}: { step: ChatStep } & Partial<Pick<Opens, "pages" | "onOpenPage">>) {
  return (
    <p className={"chat-step muted" + (step.failed ? " chat-step-failed" : "")}>
      {step.page && pages.some((p) => p.id === step.page) ? (
        <button className="link" onClick={() => onOpenPage?.(step.page!)}>
          {stepLabel(step)}
        </button>
      ) : (
        stepLabel(step)
      )}
      {step.failed && " (didn't work)"}
    </p>
  );
}

/** The time now, a second at a time while `ticking`. */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

/** Puts `text` on the clipboard, with a check for a moment when it's there. */
function CopyButton({ text, what }: { text: string; what: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const label = copied ? "Copied" : `Copy ${what}`;
  return (
    <button
      className="icon-button chat-copy"
      title={label}
      aria-label={label}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

/**
 * What the person said while the answer was written: waiting for the agent's next step, then read. An answer
 * that ended first never read it.
 */
function SaidMeanwhile({ said, writing }: { said: ChatSaid; writing: boolean }) {
  const note = said.heard ? "Read" : writing ? "Read at its next step" : "It finished before reading this";
  return (
    <div className={"chat-said" + (said.heard ? "" : " waiting")}>
      <div className="chat-question">{said.text}</div>
      <p className="chat-said-note muted small">
        {said.heard ? <Check size={12} aria-hidden /> : writing ? <Clock size={12} aria-hidden /> : null}
        {note}
      </p>
    </div>
  );
}

/**
 * Something the agent asks to do on this device: what exactly, why, and the person's answer. Asked to
 * read a file, it can also be given the file's whole folder for good, so it doesn't ask for each file.
 */
function AskingCard({ asking, onAnswer }: { asking: ChatAsking; onAnswer: (reply: ChatReply) => void }) {
  const folder = asking.folder;
  return (
    <div className="chat-asking" role="group" aria-label="It asks first">
      <p className="chat-asking-does">{asking.does}{asking.what ? ":" : "?"}</p>
      {asking.what && <pre className="chat-asking-what">{asking.what}</pre>}
      {asking.why && <p className="muted small chat-asking-why">{asking.why}</p>}
      <div className="chat-asking-buttons">
        <button className="button" onClick={() => onAnswer({ yes: false })}>
          Don't allow
        </button>
        {folder && (
          <button className="button" title={folder} onClick={() => onAnswer({ yes: true, folder })}>
            <span>Allow all of “{folderName(folder)}”</span>
          </button>
        )}
        <button className="button primary" onClick={() => onAnswer({ yes: true })}>
          Allow
        </button>
      </div>
    </div>
  );
}

/** A folder by its own name: "email" for "/Users/ada/code/email". */
function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}
