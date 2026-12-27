// The Inbox, in the middle of the window: what the workspace's agents
// need from you, as a list of cards, and one item opened from it. An
// item is a report its agent wrote and keeps up to date: a title, its
// context (who, about what, why it needs you, what changed), blocks drawn
// here and at most one decision, answered by choosing from its options,
// which goes to the agent (agents-design.md, "Inbox items"). A card
// (InboxCard.tsx) shows all its item says and holds its decision, to answer
// from the list, with what its agent recommends chosen; the item opened adds
// its context. One
// button sends all that's chosen in the cards, and the list works from the
// keyboard (`keyAction` in inbox.ts). An answer or "Done" takes the item
// out of the Inbox, on every device. The Inbox shows its items that way, as
// a list, or one at a time (`inboxLayout`): an item as it shows opened, with
// a way to the one before and after it. An item opened holds the
// conversation about it (ItemChat.tsx), and "Chat" on a card shows that item
// one at a time, with the keyboard in its message box, until the list is
// back. Items of one task stand together
// under a line for it, unless the person chose one list (`inboxByTask`); an empty Inbox shows where the tasks stand instead
// (InboxOverview.tsx).
import { type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  ListChecks,
  MessageSquare,
  Rows3,
  RectangleHorizontal,
  Send,
} from "lucide-react";
import type { ActivityRow } from "./activity.ts";
import type { AgentSummary, InboxItem, PageSummary, TaskSummary } from "./api.ts";
import { AgentIcon } from "./IconPicker.tsx";
import { PageSummaryIcon } from "./PageTree.tsx";
import { BlockView, Card, DecisionView, type From } from "./InboxCard.tsx";
import {
  type InboxAction,
  type InboxLayout,
  type ItemAnswer,
  type ItemRef,
  type Chosen,
  type Picks,
  answerOf,
  answersFor,
  chosenIn,
  decisionOf,
  ordered,
  inboxLayout,
  inboxOrder,
  itemKey,
  itemWhen,
  keyAction,
  oneStep,
  pickKey,
  sameItem,
  shownOne,
  stepFrom,
  wasUpdated,
} from "./inbox.ts";
import { InboxOverview } from "./InboxOverview.tsx";
import { ItemChat } from "./ItemChat.tsx";
import { byTask, inboxByTask, overview, stepsDone, taskOf } from "./inboxTasks.ts";
import { keysLabel, modHeld } from "./shortcuts.ts";
import { WorkspaceContext } from "./workspace.ts";

interface InboxViewProps {
  /** The workspace's items, the last updated first. */
  items: InboxItem[];
  agents: AgentSummary[];
  pages: PageSummary[];
  /** The item that's open; the list without one. */
  open: ItemRef | null;
  onOpen: (item: ItemRef | null) => void;
  onDone: (item: ItemRef) => void;
  /** Answer an item's decision, or those of several items at once. */
  onAnswer: (answers: ItemAnswer[]) => void;
  /** Take back the answers just sent, while they can be; undefined when there are none. */
  onUndo?: () => void;
  /** The chat an item has, if any: its conversation, shown in the item. */
  chatOf: (item: InboxItem) => string | null;
  /** Open an item's chat in full, as a conversation in the main pane. */
  onOpenChat: (item: InboxItem, chat: string) => void;
  /** Saves what's open, before something is written to an agent. */
  onBeforeAsk: () => Promise<void>;
  /** Open a page the open item is about. */
  onOpenPage: (id: string) => void;
  onOpenLink: (href: string) => void;
  /** The workspace's tasks, and the rows (activity.ts) that say which are at work. */
  tasks: TaskSummary[];
  rows: ActivityRow[];
  /** Open a task, in Work's main pane. */
  onOpenTask: (task: string) => void;
}

/** Keys that a button, a link or a choice with the keyboard's focus keeps for itself. */
const OWN_KEYS: [selector: string, keys: string[]][] = [
  ["button, a, summary", ["enter", " "]],
  ["input", [" ", "arrowup", "arrowdown", "arrowleft", "arrowright"]],
];

export function InboxView(props: InboxViewProps) {
  const { items, open, onOpen, onAnswer, onUndo, onDone } = props;
  const order = inboxOrder.use();
  const chosenLayout = inboxLayout.use();
  // "Chat" on a card shows that item alone, with its conversation, until the list is back.
  const [visit, setVisit] = useState(false);
  const layout: InboxLayout = visit ? "one" : chosenLayout;
  // The item the person asked to write about, until its message box has the keyboard.
  const [writeTo, setWriteTo] = useState<string | null>(null);
  const onChat = (item: InboxItem) => {
    if (chosenLayout === "list") setVisit(true);
    onOpen(refOf(item));
    setWriteTo(itemKey(item));
  };
  const toList = () => {
    setVisit(false);
    onOpen(null);
  };
  const pickLayout = (to: InboxLayout) => {
    if (to === "list" && layout === "one") onOpen(null);
    setVisit(false);
    inboxLayout.set(to);
  };
  useEffect(() => {
    if (!items.length) setVisit(false);
  }, [items.length]);
  const grouping = inboxByTask.use() === "on";
  // The cards in the order they show: those of one task together, when they're grouped.
  const groups = grouping ? byTask(ordered(items, order), props.tasks) : null;
  const listed = groups ? groups.flatMap((group) => group.items) : ordered(items, order);
  // One at a time, there's always one: where the person left off when none is open.
  const shownAt = useRef(0);
  const item = layout === "one" ? shownOne(listed, open, shownAt.current) : open && items.find((item) => sameItem(item, open));
  const itemAt = item ? listed.indexOf(item) : -1;
  useEffect(() => {
    if (itemAt >= 0) shownAt.current = itemAt;
  }, [itemAt]);
  // What's chosen in the decisions the person touched, in the list and in an item opened from it.
  const [picks, setPicks] = useState<Picks>({});
  const onPick = (item: InboxItem, pick: Chosen) => setPicks((now) => ({ ...now, [pickKey(item)]: pick }));
  // Done on another device, or withdrawn by its agent: back to the list, or
  // one at a time to the item that took its place.
  const openGone = !!open && !items.some((item) => sameItem(item, open));
  useEffect(() => {
    if (openGone) onOpen(null);
  }, [openGone, onOpen]);

  // An item opens at its top, and the list comes back where it was left.
  const listAt = useRef(0);
  const openKey = item ? itemKey(item) : null;
  useLayoutEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".main-scroll");
    if (!scroller) return;
    scroller.scrollTop = openKey ? 0 : listAt.current;
    if (openKey) return;
    const keep = () => (listAt.current = scroller.scrollTop);
    scroller.addEventListener("scroll", keep);
    return () => scroller.removeEventListener("scroll", keep);
  }, [openKey]);

  // The card the keyboard is on.
  const [cursor, setCursor] = useState<string | null>(null);
  // When its card goes (answered, done), the keyboard is on the one that takes its place.
  const at = useRef(-1);
  useEffect(() => {
    const now = listed.findIndex((item) => itemKey(item) === cursor);
    if (now >= 0) at.current = now;
    else if (cursor !== null) setCursor(listed.length ? itemKey(listed[Math.min(at.current, listed.length - 1)]) : null);
  });

  // Where the keyboard was when answers were last sent with it: taking them back puts it there again.
  const sentFrom = useRef<string | null>(null);
  const act = (action: InboxAction) => {
    if (action.kind === "move") setCursor(itemKey(action.to));
    else if (action.kind === "pick") onPick(action.item, action.pick);
    else if (action.kind === "send") {
      sentFrom.current = cursor;
      onAnswer(action.answers);
    }
    else if (action.kind === "open") onOpen(action.item);
    else if (action.kind === "chat") onChat(action.item);
    else onDone(action.item);
  };
  // The keys, while nothing is being typed: on the list, or on the item that's open.
  const keys = useRef((_: KeyboardEvent) => {});
  keys.current = (e) => {
    const target = e.target instanceof Element ? e.target : document.body;
    const typing = target.closest("input:not([type=radio], [type=checkbox]), textarea, select, [contenteditable]");
    if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey || typing || document.querySelector(".overlay")) return;
    const mod = modHeld(e);
    if ((e.metaKey || e.ctrlKey) && !mod) return;
    const key = e.key.toLowerCase();
    let done = true;
    if (mod && key === "z" && onUndo) {
      onUndo();
      setCursor((now) => sentFrom.current ?? now);
    }
    else if (!mod && key === "escape" && item && (layout === "list" || visit)) toList();
    else if (!mod && OWN_KEYS.some(([selector, own]) => own.includes(key) && target.closest(selector))) done = false;
    else if (!mod && item && layout === "one" && oneStep(key)) {
      const to = stepFrom(listed, item, oneStep(key) as -1 | 1);
      if (to) onOpen(refOf(to));
    }
    else {
      const action = keyAction(key, mod, item ? [item] : listed, item ? itemKey(item) : cursor, picks);
      // The item is open already.
      if (action && !(item && action.kind === "open")) act(action);
      else done = false;
    }
    if (done) e.preventDefault();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Who an item is from: its agent.
  const from = (item: InboxItem): From => {
    const agent = props.agents.find((agent) => agent.id === item.agent);
    return { agent, name: agent?.name ?? "An agent" };
  };

  if (item) {
    return (
      <ItemView
        {...props}
        item={item}
        from={from(item)}
        task={taskOf(item, props.tasks)}
        picks={picks}
        onPick={onPick}
        writeTo={writeTo}
        onWriting={() => setWriteTo(null)}
        onLayout={pickLayout}
        one={layout === "one" ? { at: itemAt, of: listed.length, step: (step) => stepFrom(listed, item, step) } : undefined}
      />
    );
  }

  const all = answersFor(listed, picks);
  const unchosen = all.answers.filter((answer) => !answer.options.length && !answer.other).length;
  if (items.length === 0) {
    return <InboxOverview overview={overview(props.tasks, props.rows)} onOpenTask={props.onOpenTask} />;
  }
  const card = (item: InboxItem) => {
    const ref = refOf(item);
    const decision = decisionOf(item.decision);
    return (
      <Card
        key={itemKey(item)}
        item={item}
        from={from(item)}
        // Grouped, the line above says it.
        task={grouping ? undefined : taskOf(item, props.tasks)?.title}
        chosen={decision ? chosenIn(item, decision, picks) : { options: [] }}
        hasChat={!!props.chatOf(item)}
        focused={itemKey(item) === cursor}
        onOpen={() => onOpen(ref)}
        onPick={(pick) => onPick(item, pick)}
        onAnswer={(pick) => decision && onAnswer([answerOf(item, decision, pick)])}
        onChat={() => onChat(item)}
        onDone={() => onDone(ref)}
        onOpenLink={props.onOpenLink}
      />
    );
  };
  return (
    <article className="page inbox-page">
      <header className="page-header inbox-header">
        <h1 className="page-title">Inbox</h1>
        <div className="inbox-tools">
          <button
            className="button inbox-order"
            title={order === "oldest" ? "Show the newest first" : "Show the oldest first"}
            onClick={() => inboxOrder.set(order === "oldest" ? "newest" : "oldest")}
          >
            {order === "oldest" ? <ArrowDownNarrowWide size={14} aria-hidden /> : <ArrowUpNarrowWide size={14} aria-hidden />}
            <span>{order === "oldest" ? "Oldest first" : "Newest first"}</span>
          </button>
          <button
            className="button inbox-order"
            title={grouping ? "Show them in one list" : "Show the items of one task together"}
            onClick={() => inboxByTask.set(grouping ? "off" : "on")}
          >
            {grouping ? <ListChecks size={14} aria-hidden /> : <Rows3 size={14} aria-hidden />}
            <span>{grouping ? "By task" : "One list"}</span>
          </button>
          <LayoutSwitch layout={layout} onPick={pickLayout} />
        </div>
      </header>
      {groups ? (
        <div className="inbox-groups">
          {groups.map((group) =>
            group.task ? (
              <TaskGroup
                key={group.task.id}
                task={group.task}
                items={group.items}
                picks={picks}
                // With one group, "Send all" below is the same.
                sendable={groups.length > 1}
                onOpenTask={props.onOpenTask}
                onAnswer={onAnswer}
              >
                {group.items.map(card)}
              </TaskGroup>
            ) : (
              <ul key={itemKey(group.items[0])} className="inbox-list">
                {card(group.items[0])}
              </ul>
            ),
          )}
        </div>
      ) : (
        <ul className="inbox-list">{listed.map(card)}</ul>
      )}
      {/* In view while the cards are: it stays at the bottom of the window. */}
      {all.answers.length > 1 && (
        <div className="inbox-all">
          <button
            className="button primary"
            title={`Send what's chosen in each of them (${keysLabel("mod+enter")})`}
            disabled={!all.ready}
            onClick={() => onAnswer(all.answers)}
          >
            <Send size={15} aria-hidden /> Send all {all.answers.length} answers
          </button>
          {unchosen > 0 && (
            <span className="muted small">{unchosen === 1 ? "1 still needs a choice" : `${unchosen} still need a choice`}</span>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * Items of one task, under a line for it: its title, which opens it, how
 * many of its items wait and how far it is, and a way to send what's
 * chosen in its cards alone.
 */
function TaskGroup({
  task,
  items,
  picks,
  sendable,
  onOpenTask,
  onAnswer,
  children,
}: {
  task: TaskSummary;
  items: InboxItem[];
  picks: Picks;
  sendable: boolean;
  onOpenTask: (task: string) => void;
  onAnswer: (answers: ItemAnswer[]) => void;
  children: ReactNode;
}) {
  const these = answersFor(items, picks);
  const title = task.title || "Untitled";
  return (
    <section className="inbox-task" aria-label={title}>
      <div className="inbox-task-line">
        <button className="link inbox-task-title" title="Open the task" onClick={() => onOpenTask(task.id)}>
          <ListChecks size={14} aria-hidden />
          <span>{title}</span>
        </button>
        <span className="muted small">{[`${items.length} waiting`, stepsDone(task)].filter(Boolean).join(" · ")}</span>
        {sendable && these.answers.length > 1 && (
          <button
            className="button small inbox-task-send"
            title={`Send what's chosen in this task's ${these.answers.length} items`}
            disabled={!these.ready}
            onClick={() => onAnswer(these.answers)}
          >
            <Send size={13} aria-hidden /> Send {these.answers.length}
          </button>
        )}
      </div>
      <ul className="inbox-list">{children}</ul>
    </section>
  );
}

function ItemView({
  item,
  from,
  task,
  pages,
  onOpen,
  onDone,
  onAnswer,
  chatOf,
  onOpenChat,
  onBeforeAsk,
  onOpenPage,
  onOpenLink,
  onOpenTask,
  picks,
  onPick,
  writeTo,
  onWriting,
  onLayout,
  one,
}: InboxViewProps & {
  item: InboxItem;
  from: From;
  /** The task it came from, if it's still there. */
  task: TaskSummary | null;
  picks: Picks;
  onPick: (item: InboxItem, pick: Chosen) => void;
  /** Its message box takes the keyboard when this goes up. */
  /** The item whose message box is to take the keyboard, if any. */
  writeTo: string | null;
  onWriting: () => void;
  onLayout: (to: InboxLayout) => void;
  /** One at a time: where the item is among them, and the one a step away, if any. */
  one?: { at: number; of: number; step: (step: -1 | 1) => InboxItem | null };
}) {
  const workspace = useContext(WorkspaceContext)!;
  const ref = refOf(item);
  // A page that's gone since has nothing to open.
  const about = item.about.flatMap((id) => pages.find((page) => page.id === id) ?? []);
  const when = itemWhen(item);
  const decision = useMemo(() => decisionOf(item.decision), [item.decision]);
  const chat = chatOf(item);
  return (
    <article className="page inbox-page inbox-item">
      <div className="inbox-item-bar">
        {one ? (
          <div className="inbox-steps">
            <StepButton to={one.step(-1)} label="Previous item (←)" icon={<ChevronLeft size={16} />} onOpen={onOpen} />
            <span className="muted small">
              {one.at + 1} of {one.of}
            </span>
            <StepButton to={one.step(1)} label="Next item (→)" icon={<ChevronRight size={16} />} onOpen={onOpen} />
          </div>
        ) : (
          <button className="link agent-doc-back" onClick={() => onOpen(null)}>
            <ChevronLeft size={14} aria-hidden /> Inbox
          </button>
        )}
        {chat && (
          <button className="button" title="Open the conversation in full, as a chat" onClick={() => onOpenChat(item, chat)}>
            <MessageSquare size={15} aria-hidden /> Open the conversation
          </button>
        )}
        <button
          // With something to answer, that is what the item is for.
          className={"button" + (decision ? "" : " primary")}
          title={(decision ? "Without answering: take" : "Take") + " it out of the Inbox, on all your devices"}
          onClick={() => onDone(ref)}
        >
          <Check size={15} aria-hidden /> Done
        </button>
        {one && <LayoutSwitch layout="one" onPick={onLayout} />}
      </div>
      <p className="inbox-item-from">
        <AgentIcon icon={from.agent?.icon ?? null} agent={item.agent} workspace={workspace} size={16} />
        <span>{from.name}</span>
      </p>
      <header className="page-header">
        <h1 className="page-title">{item.title}</h1>
      </header>
      {item.summary && <p className="agent-page-about">{item.summary}</p>}
      <dl className="inbox-context">
        {task && (
          <>
            <dt>Task</dt>
            <dd className="inbox-about">
              <button className="chat-page" title="Open the task" onClick={() => onOpenTask(task.id)}>
                <ListChecks size={14} aria-hidden />
                <span>{task.title || "Untitled"}</span>
              </button>
              {stepsDone(task) && <span className="muted small">{stepsDone(task)}</span>}
            </dd>
          </>
        )}
        {about.length > 0 && (
          <>
            <dt>About</dt>
            <dd className="inbox-about">
              {about.map((page) => (
                <button key={page.id} className="chat-page" title={`Open “${page.title || "Untitled"}”`} onClick={() => onOpenPage(page.id)}>
                  <PageSummaryIcon page={page} size={14} />
                  <span>{page.title || "Untitled"}</span>
                </button>
              ))}
            </dd>
          </>
        )}
        {item.needs && (
          <>
            <dt>Needs you</dt>
            <dd>{item.needs}</dd>
          </>
        )}
        <dt>{wasUpdated(item) ? "Updated" : "Reported"}</dt>
        <dd>{item.changed ? `${when}: ${item.changed}` : when}</dd>
      </dl>
      {item.blocks.map((block, i) => (
        <BlockView key={i} block={block} onOpenLink={onOpenLink} />
      ))}
      {decision && (
        <DecisionView
          decision={decision}
          chosen={chosenIn(item, decision, picks)}
          to={from.name}
          onPick={(pick) => onPick(item, pick)}
          onAnswer={(pick) => onAnswer([answerOf(item, decision, pick)])}
        />
      )}
      <ItemChat
        key={itemKey(item)}
        item={item}
        agentName={from.name}
        chat={chat}
        focus={writeTo === itemKey(item)}
        onFocused={onWriting}
        pages={pages}
        onOpenLink={onOpenLink}
        onOpenPage={onOpenPage}
        onBeforeAsk={onBeforeAsk}
      />
    </article>
  );
}

const refOf = (item: ItemRef): ItemRef => ({ agent: item.agent, id: item.id });

/** Whether the Inbox shows a list or one item at a time. */
function LayoutSwitch({ layout, onPick }: { layout: InboxLayout; onPick: (to: InboxLayout) => void }) {
  const choices: [InboxLayout, ReactNode, string][] = [
    ["list", <List size={15} />, "Show them in a list"],
    ["one", <RectangleHorizontal size={15} />, "Show one at a time"],
  ];
  return (
    <div className="segmented inbox-layout" role="radiogroup" aria-label="How the Inbox shows its items">
      {choices.map(([value, icon, label]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={layout === value}
          aria-label={label}
          title={label}
          className={"segment" + (layout === value ? " selected" : "")}
          onClick={() => onPick(value)}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}

/** One at a time: to the item before or after; off at either end. */
function StepButton({
  to,
  label,
  icon,
  onOpen,
}: {
  to: InboxItem | null;
  label: string;
  icon: ReactNode;
  onOpen: (item: ItemRef) => void;
}) {
  return (
    <button className="icon-button" aria-label={label} title={label} disabled={!to} onClick={() => to && onOpen(refOf(to))}>
      {icon}
    </button>
  );
}
