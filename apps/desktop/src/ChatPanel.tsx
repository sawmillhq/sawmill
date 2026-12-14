// The conversation, the AI chat: talk to Sawyer, the built-in assistant, or
// an agent about what's open (the picker lists every open space's agents;
// one in another space is talked to there), or have pages, databases and rows
// made or changed. "New agent" makes an agent by talking about what it should
// do; the chat is with that agent from then on, and any agent can be asked to
// change how it works in the same way. It shows in either pane (panes.ts):
// beside what's open, from "Ask" in the main pane's bar (AskButton), or
// filling the window. Chats are kept on this device by the Rust
// side (src-tauri/src/chat.rs); the earlier ones are in Activity
// (ActivityView.tsx), and several can be answering at once (`answers`). Sawyer and each agent have
// tools on this device (DeviceSettings.tsx) and ask before some of what they do there:
// the answer being written shows that, with Allow and Don't allow. The logic
// is in chat.ts.
import { Fragment, type MouseEvent, type ReactNode, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUp, Check, ChevronDown, Clock, Copy, FileText, Plus, Settings2, Sparkles, Square, SquarePen } from "lucide-react";
import { type AgentSummary, type AiChoice, type AiChoosable, type ChatAsking, type ChatReply, type ChatSaid, type ChatStep, type ChatSummary, type ChatTurn, type OnTask, type PageSummary, type TaskSummary, aiApi, errorText, failed } from "./api.ts";
import { useEmojiInput } from "./EmojiInput.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import { SpaceContext, useSpace } from "./space.ts";
import {
  ASSISTANT,
  Answers,
  NEW_AGENT,
  type TurnPart,
  answerHtml,
  changedPages,
  messageWhen,
  newChatId,
  stepLabel,
  stepsLabel,
  tookLabel,
  turnParts,
} from "./chat.ts";
import { SawSpinner } from "./Graphics.tsx";
import { ModelMenu } from "./ModelMenu.tsx";
import { Popover } from "./Popover.tsx";
import { Resizer } from "./Resizer.tsx";
import { tip } from "./shortcuts.ts";
import { CHAT_WIDTH } from "./sidebarLayout.ts";
import { useEscCloses } from "./SidePage.tsx";
import { PaneTitleBar, SidePaneButtons } from "./TitleBar.tsx";

/** The answers being written, in every space and chat. */
export const answers = new Answers();

/** Every answer being written, as it changes. */
export function useAnswers() {
  return useSyncExternalStore(answers.subscribe, answers.all);
}

/**
 * "Ask" in the main pane's bar, while the conversation isn't showing: opens
 * it beside what's there. It has a mark while an answer is written, another
 * when one waits for the person's yes, and a check for a moment when one came.
 */
export function AskButton({ onOpen }: { onOpen: () => void }) {
  const writing = useAnswers();
  const working = writing.length > 0;
  // An answer waits for the person's yes.
  const asking = writing.some((a) => a.asking.length > 0);
  // An answer that came while the chat was closed: a check for a moment, where the dot was.
  const [done, setDone] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = answers.onEnded((answered) => {
      if (!("turn" in answered) || answered.turn.problem || answered.turn.stopped) return;
      setDone(true);
      clearTimeout(timer);
      timer = setTimeout(() => setDone(false), DONE_SHOWS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);
  const state = asking ? " working asking" : working ? " working" : done ? " done" : "";
  const now = asking ? "waiting for you" : working ? "answering" : done ? "answered" : null;
  return (
    <button
      className={"ask-button" + state}
      title={tip(now ? `Ask AI (${now})` : "Ask AI", "toggleChat")}
      aria-label={now ? `Ask AI, ${now}` : "Ask AI"}
      onClick={onOpen}
    >
      <Sparkles size={14} aria-hidden />
      <span>Ask</span>
      {done && !working && <Check className="ask-button-done" size={8} strokeWidth={4} aria-hidden />}
    </button>
  );
}

/** The task and step a chat summary says it works on, if any. */
const onTask = (chat: Pick<ChatSummary, "task" | "step">): OnTask | null =>
  chat.task && chat.step ? { task: chat.task, step: chat.step } : null;

/**
 * At the top of a conversation on a task: which task, and whether its step
 * is done, with what came of it, or skipped; while it's open and nothing is
 * at work, the person can say it's done (tasks-design.md, "Where a task stands"). The
 * task's name leads to the task.
 */
function TaskLine({ on, task, working, onDone, onOpen }: { on: OnTask; task: TaskSummary | undefined; working: boolean; onDone: () => void; onOpen: () => void }) {
  if (!task) return null;
  const step = task.steps.find((s) => s.id === on.step);
  const title = task.title || "Untitled";
  return (
    <div className="chat-task small" role="status">
      <button className="link chat-task-title" title={step && step.title !== title ? `${title} › ${step.title}` : title} onClick={onOpen}>
        {title}
      </button>
      {step?.done !== null && step?.done !== undefined ? (
        <span className="chat-task-done">
          <Check size={13} aria-hidden />
          {step.result ? `Done: ${step.result}` : "Done"}
        </span>
      ) : step?.skipped ? (
        <span className="muted">Skipped</span>
      ) : (
        step &&
        !working && (
          <>
            <span className="muted">Not done yet</span>
            <button className="button chat-task-button" onClick={onDone}>
              Mark done
            </button>
          </>
        )
      )}
    </div>
  );
}

/** How long the button shows that an answer came. */
const DONE_SHOWS = 4000;

interface ChatPanelProps {
  /** Put away, or under a page in the side pane: kept as it is, out of sight, so an answer in the making isn't lost. */
  hidden: boolean;
  /** Goes up each time the person opens the chat: the question field takes the keyboard then. */
  opened: number;
  /** The pane it's in: the main one, where it has the window's width, or the side one. */
  place: "main" | "side";
  /** In the main pane: its tabs, over the bar, as over a page's (TabBar.tsx). */
  tabs?: ReactNode;
  /** In the main pane: the window's notices, which show under the bar there. */
  notices?: ReactNode;
  /** From the side pane to the main one. */
  onFill: () => void;
  /** Its width in the side pane, as asked for; the window can make it narrower. */
  width: number;
  onResize: (width: number) => void;
  pages: PageSummary[];
  /** The page in the other pane, which goes along with each question. */
  page: string | null;
  /** The space's name, for what the conversation is about when no page is open. */
  spaceName: string;
  /** Changes when another AI may have been connected (Settings closed). */
  aiVersion: number;
  /** Saves the open page, so the AI reads what's on screen. */
  onBeforeAsk: () => Promise<void>;
  onOpenLink: (href: string) => void;
  onOpenPage: (id: string) => void;
  /** Open an agent's page: who it is and its notes, changed by hand. */
  onOpenAgent: (id: string) => void;
  /** The other open spaces' agents, by space, in the sidebar's order. */
  elsewhere: { space: string; name: string; agents: AgentSummary[] }[];
  /** A new chat with an agent of another space, there, with what was being written. */
  onChatIn: (space: string, agent: string, draft: string) => void;
  /** Opens Settings › AI. */
  onConnect: () => void;
  onClose: () => void;
  /**
   * A chat to show: with `chat`, that one (from Activity); otherwise a new
   * one with this agent (null: Sawyer), or making one (`NEW_AGENT`), with
   * what the question starts with if it's about something, or with `ask`
   * asked at once (a skill's "Run"). Null: none asked for.
   */
  startWith: { agent: string | null; chat?: string; draft?: string; ask?: string; task?: OnTask } | null;
  /** The chat asked for in `startWith` is showing. */
  onStarted: () => void;
  /** The chat showing changed; null: a new one, not asked in yet. */
  onShowing: (chat: string | null) => void;
  /** The space's tasks: the one the chat works on shows at its top. */
  tasks: TaskSummary[];
  /** The person says the step the chat works on is done. */
  onTaskDone: (on: OnTask) => void;
  /** Open the task, by its page id. */
  onOpenTask: (task: string) => void;
}

export function ChatPanel(props: ChatPanelProps) {
  const { hidden, opened, place, page, aiVersion, onBeforeAsk } = props;
  const main = place === "main";
  // Beside what's open, Esc puts it away, as it does a page there.
  useEscCloses(!main && !hidden, props.onClose);
  const { chat: chatApi, agents: agentApi } = useSpace();
  const workspace = useContext(SpaceContext)!;
  const [ai, setAi] = useState<string | null>(null);
  // What the AI offers (its id, models and efforts), the favorites to switch to, and what a new chat is asked with.
  const [offer, setOffer] = useState<{
    provider: string | null;
    models: AiChoosable[];
    efforts: AiChoosable[];
    favorites: string[];
    choice: AiChoice | null;
  }>({ provider: null, models: [], efforts: [], favorites: [], choice: null });
  // What the chat showing was last asked with, and what was picked for its next question.
  const [chatChoice, setChatChoice] = useState<Partial<AiChoice>>({});
  const [picked, setPicked] = useState<Partial<AiChoice>>({});
  // The space's agents, to talk to besides Sawyer.
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  // The chat that's showing; null for a new one, which starts with its first question.
  const [chat, setChat] = useState<string | null>(null);
  const showing = useRef(chat);
  showing.current = chat;
  // Who it's with: an agent's id, or null for Sawyer.
  const [agent, setAgent] = useState<string | null>(null);
  // The task and step it works on, if any.
  const [on, setOn] = useState<OnTask | null>(null);
  // Its questions and answers; null while they're read.
  const [turns, setTurns] = useState<ChatTurn[] | null>(null);
  // The answer being written in it, if any.
  const inChat = chat ? answers.in(workspace, chat) : undefined;
  const writing = inChat?.turn;
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const emoji = useEmojiInput(input, draft, setDraft);
  const scroller = useRef<HTMLDivElement>(null);
  // Follow the answer down, unless the person scrolled up to read.
  const following = useRef(true);
  const started = useRef(false);

  const fail = (e: unknown) => setProblem(errorText(e));

  const open = (opened: Pick<ChatSummary, "id" | "agent" | "model" | "effort" | "fast" | "task" | "step">) => {
    setChat(opened.id);
    setAgent(opened.agent);
    setOn(onTask(opened));
    setChatChoice(choiceOf(opened));
    setPicked({});
    setTurns(null);
    setProblem(null);
    following.current = true;
    chatApi.read(opened.id).then(setTurns, fail);
  };

  /** A new chat with `withAgent`, on `task` if it's given. */
  const startNew = (withAgent = agent, task: OnTask | null = null) => {
    setChat(null);
    setAgent(withAgent);
    setOn(task);
    setChatChoice({});
    setPicked({});
    setTurns([]);
    setProblem(null);
    input.current?.focus();
  };

  // With the model, effort and speed picked, if they were: otherwise the chat's own, or the chats'.
  // A new chat on a task's step (a skill started) says which.
  const askOn =
    (task: OnTask | null = null): typeof chatApi.ask =>
    (chat, agent, question, page, onProgress) =>
      chatApi.ask(chat, agent, question, page, onProgress, picked.model ?? null, picked.effort ?? null, picked.fast ?? null, task);
  const askWith = askOn();

  /** Ask `question` of `withAgent` in `inChat`, or in a new chat that's named after it, on `task` if it's given. */
  const begin = (question: string, withAgent: string | null, inChat: string | null = null, task: OnTask | null = null) => {
    const id = inChat ?? newChatId();
    setChat(id);
    setAgent(withAgent);
    if (!inChat) setTurns([]);
    if (!inChat) setOn(task);
    setProblem(null);
    following.current = true;
    const where = { workspace, chat: id, agent: withAgent, ...task };
    void answers.ask(askOn(task), where, question, page, onBeforeAsk);
    if (!inChat) answers.name(where, question, chatApi.name);
  };

  const listAgents = () => agentApi.list().then(setAgents, () => {});
  // Who the chat showing is with: a "New agent" chat is with the agent it
  // made once it has. `opened`: the one just opened, which may not be in
  // `showing` yet when the list comes.
  const relist = (opened?: string) =>
    chatApi.list().then((found) => {
      const id = opened ?? showing.current;
      const now = found.chats.find((c) => c.id === id);
      if (now) {
        setAgent(now.agent);
        setChatChoice(choiceOf(now));
        // Its first report may have made its task.
        setOn(onTask(now));
      }
    }, () => {});

  useEffect(() => {
    chatApi.list().then((found) => {
      setAi(found.ai);
      setOffer({
        provider: found.provider,
        models: found.models,
        efforts: found.efforts,
        favorites: found.favorites,
        choice: found.choice,
      });
      // The first time: carry on where the person left off.
      if (started.current) return;
      started.current = true;
      if (found.chats.length) open(found.chats[0]);
      else setTurns([]);
    }, fail);
    void listAgents();
  }, [aiVersion]);

  // A chat with an agent asked for from its page: a new one, not the last.
  const { startWith, onStarted } = props;
  useEffect(() => {
    if (!startWith) return;
    started.current = true;
    if (startWith.chat) {
      open({ id: startWith.chat, agent: startWith.agent });
      // Its model and task, which the one asking for it doesn't know.
      void relist(startWith.chat);
      onStarted();
      return;
    }
    if (startWith.ask) {
      begin(startWith.ask, startWith.agent, null, startWith.task ?? null);
      onStarted();
      return;
    }
    startNew(startWith.agent, startWith.task ?? null);
    // What it's about, unless a question is being written already.
    if (startWith.draft) setDraft((now) => now || startWith.draft!);
    // It may be new since the agents were listed.
    void listAgents();
    onStarted();
  }, [startWith]);

  const { onShowing } = props;
  useEffect(() => onShowing(chat), [chat, onShowing]);

  // An answer that ends shows in its chat, if that's the one showing.
  useEffect(
    () =>
      answers.onEnded((answered) => {
        if (answered.workspace !== workspace) return;
        // An agent may have been made or changed itself.
        void listAgents();
        void relist();
        if (answered.chat !== showing.current) return;
        if ("turn" in answered) {
          const turn = answered.turn;
          setTurns((now) => (now?.some((t) => t.asked === turn.asked) ? now : [...(now ?? []), turn]));
        } else {
          // It never got asked: give the question back to try again.
          setProblem(answered.problem);
          setDraft((now) => now || answered.question);
        }
      }),
    [workspace],
  );

  // Not when the app starts with the chat showing: the page comes first
  // then. `ai` because the field can't be typed in before it's known.
  useEffect(() => {
    if (opened && !hidden) input.current?.focus();
  }, [opened, hidden, ai]);

  // A question it asks follows too, so the next one after an answer is in view.
  const asking = inChat?.asking;
  useEffect(() => {
    const el = scroller.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [turns, writing, asking, hidden, place]);

  // As tall as what's typed, up to a few lines (styles/chat.css has the limit).
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, hidden, place]);

  const ask = (e?: { preventDefault: () => void }) => {
    e?.preventDefault();
    const question = draft.trim();
    if (!question || !ai || !turns) return;
    // While it answers: tell it now, to steer it. Done meanwhile: it's the next question.
    if (writing && chat) {
      const where = { workspace, chat, agent };
      setDraft("");
      following.current = true;
      void answers.steer(where, question, chatApi.steer).then((told) => {
        if (!told) void answers.ask(askWith, where, question, page, onBeforeAsk);
      });
      return;
    }
    setDraft("");
    // A new chat started on a task's step is asked on it.
    begin(question, agent, chat, chat ? null : on);
  };

  /** Talk to someone else: in a new chat, unless this one hasn't started. */
  const choose = (who: string | null) => {
    if (who === agent) return;
    if (chat || turns?.length) startNew(who);
    else setAgent(who);
  };

  const shown = [...(turns ?? []), ...(writing ? [writing] : [])];
  const agentName = (id: string) =>
    id === NEW_AGENT ? "New agent" : (agents.find((a) => a.id === id)?.name ?? "An agent");
  const who = agent ? agentName(agent) : ASSISTANT;
  const elsewhere = props.elsewhere.filter((there) => there.agents.length > 0);
  const choice: AiChoice | null = offer.choice && {
    model: picked.model ?? chatChoice.model ?? offer.choice.model,
    effort: picked.effort ?? chatChoice.effort ?? offer.choice.effort,
    fast: picked.fast ?? chatChoice.fast ?? offer.choice.fast,
  };
  const about = page ? props.pages.find((p) => p.id === page)?.title || "Untitled" : props.spaceName;

  return (
    <aside
      className={"chat " + (main ? "chat-main" : "pane-side")}
      aria-label="AI chat"
      // It stays in the page when hidden, so it can slide away, but can't
      // be clicked or tabbed into.
      inert={hidden}
      aria-hidden={hidden || undefined}
    >
      <div className="pane-clip">
        <div className="pane-content">
          {main && props.tabs}
          <PaneTitleBar
            title={
              <Popover
                label="Talk to"
                trigger={(toggle, expanded) => (
                  <button
                    className="chat-picker"
                    title="Who you're talking to"
                    aria-haspopup="menu"
                    aria-expanded={expanded}
                    onClick={() => {
                      if (!expanded) void listAgents();
                      toggle();
                    }}
                  >
                    <span>{who}</span>
                    <ChevronDown size={14} aria-hidden />
                  </button>
                )}
              >
                {(close) => (
                  <>
                    <PickerItem
                      name={ASSISTANT}
                      line="The general assistant, works with any page"
                      icon={<Sparkles size={14} />}
                      selected={agent === null}
                      onPick={() => {
                        choose(null);
                        close();
                      }}
                    />
                    {agents.length > 0 && <div className="menu-separator" role="separator" />}
                    {agents.length > 0 && elsewhere.length > 0 && <div className="chat-picker-space">{props.spaceName}</div>}
                    {agents.map((a) => (
                      <PickerItem
                        key={a.id}
                        name={a.name}
                        line={a.description}
                        icon={<AgentIcon icon={a.icon} agent={a.id} workspace={workspace} size={14} />}
                        selected={agent === a.id}
                        onPick={() => {
                          choose(a.id);
                          close();
                        }}
                      />
                    ))}
                    {elsewhere.map((there) => (
                      <Fragment key={there.space}>
                        <div className="menu-separator" role="separator" />
                        <div className="chat-picker-space">{there.name}</div>
                        {there.agents.map((a) => (
                          <PickerItem
                            key={a.id}
                            name={a.name}
                            line={a.description}
                            icon={<AgentIcon icon={a.icon} agent={a.id} workspace={there.space} size={14} />}
                            selected={false}
                            onPick={() => {
                              close();
                              props.onChatIn(there.space, a.id, draft);
                            }}
                          />
                        ))}
                      </Fragment>
                    ))}
                    <div className="menu-separator" role="separator" />
                    <PickerItem
                      name="New agent"
                      line="Say what it should do, and it's made for you"
                      icon={<Plus size={14} />}
                      selected={agent === NEW_AGENT}
                      onPick={() => {
                        choose(NEW_AGENT);
                        close();
                      }}
                    />
                    {agent !== NEW_AGENT && (
                      <>
                        <div className="menu-separator" role="separator" />
                        <button
                          role="menuitem"
                          className="menu-item"
                          onClick={() => {
                            close();
                            // Sawyer's are in Settings › AI.
                            if (agent) props.onOpenAgent(agent);
                            else props.onConnect();
                          }}
                        >
                          <span className="menu-check">
                            <Settings2 size={14} />
                          </span>
                          <span className="menu-label">{agent ? "Agent settings" : `${ASSISTANT} settings`}</span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </Popover>
            }
          >
            {/* Filling the window, a new chat is the sidebar's "New chat". */}
            {!main && (
              <>
                <button
                  className="icon-button"
                  title="New chat"
                  aria-label="New chat"
                  disabled={!shown.length}
                  onClick={() => startNew()}
                >
                  <SquarePen size={15} />
                </button>
                <SidePaneButtons
                  what="the chat"
                  closeTip={tip("Close the chat", "toggleChat")}
                  onFill={props.onFill}
                  onClose={props.onClose}
                />
              </>
            )}
          </PaneTitleBar>
          {main && props.notices}
          {on && (
            <TaskLine
              on={on}
              task={props.tasks.find((t) => t.id === on.task)}
              working={!!writing}
              onDone={() => props.onTaskDone(on)}
              onOpen={() => props.onOpenTask(on.task)}
            />
          )}
          <div
            className="chat-scroll"
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
          >
            {turns && !shown.length && (
              <div className="chat-empty">
                <span className="choice-icon tint-accent" aria-hidden>
                  {agent === NEW_AGENT ? (
                    <Plus size={20} />
                  ) : agent ? (
                    <AgentIcon
                      icon={agents.find((a) => a.id === agent)?.icon ?? null}
                      agent={agent}
                      workspace={workspace}
                      size={20}
                    />
                  ) : (
                    <Sparkles size={20} />
                  )}
                </span>
                {ai && agent === NEW_AGENT ? (
                  <>
                    <h2>Make a new agent</h2>
                    <p>
                      Say what it should do. It's set up in “{props.spaceName}” with a name and its first skills, and
                      you can talk to it here from then on.
                    </p>
                  </>
                ) : ai && agent ? (
                  <>
                    <h2>Talk to {who}</h2>
                    <p>{agents.find((a) => a.id === agent)?.description || "Ask it in your own words."}</p>
                  </>
                ) : ai ? (
                  <>
                    <h2>Ask about your pages</h2>
                    <p>
                      Or have a page, a database or rows made or changed. {ai} only looks at this workspace when you ask.
                    </p>
                  </>
                ) : (
                  <>
                    <h2>No AI is connected yet</h2>
                    <p>Sawmill works with the AI you already have.</p>
                    <button className="button primary" onClick={props.onConnect}>
                      Connect an AI…
                    </button>
                  </>
                )}
              </div>
            )}
            {shown.map((turn) => (
              <Turn
                key={turn.asked}
                turn={turn}
                writing={turn === writing}
                asking={turn === writing ? inChat!.asking : []}
                onAnswer={(id, reply) =>
                  void answers.answer({ workspace, chat: chat!, agent }, id, reply, (where, id, reply) =>
                    chatApi.answer(where.chat, id, reply, where.agent),
                  )
                }
                {...props}
              />
            ))}
          </div>
          {problem && (
            <p className="error small chat-problem" role="alert">
              {problem}
            </p>
          )}
          {ai && (
            <div className="chat-about muted small">
              <span className="chat-about-what" title="What goes along with your question">
                About: <span>{about}</span>
              </span>
              {choice && offer.provider && offer.models.length > 0 && (
                <ModelMenu
                  look="chip"
                  label="Model"
                  provider={{ id: offer.provider, name: ai }}
                  models={offer.models}
                  efforts={offer.efforts}
                  favorites={offer.favorites}
                  current={choice}
                  onPick={(part) => setPicked((now) => ({ ...now, ...part }))}
                  onFavorites={(favorites) => {
                    const provider = offer.provider!;
                    setOffer((now) => ({ ...now, favorites }));
                    aiApi.setFavorites(provider, favorites).then(
                      (kept) => setOffer((now) => ({ ...now, favorites: kept })),
                      (e) => setProblem(failed("change the favorites", e)),
                    );
                  }}
                />
              )}
            </div>
          )}
          <form className="chat-ask" onSubmit={ask}>
            <textarea
              ref={input}
              rows={1}
              value={draft}
              placeholder={
                !ai
                  ? "Connect an AI to ask"
                  : writing
                    ? "Steer it while it works…"
                    : agent === NEW_AGENT
                      ? "What should it do?"
                      : `Ask ${who}…`
              }
              aria-label="Your question"
              disabled={!ai}
              {...emoji.fieldProps}
              onKeyDown={(e) => {
                if (emoji.onKeyDown(e)) return;
                // Enter asks; with Shift it's a new line. Not while a word is still being composed.
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) ask(e);
              }}
            />
            {writing && draft.trim() ? (
              <button type="submit" className="chat-send" title="Tell it now" aria-label="Tell it now">
                <ArrowUp size={16} />
              </button>
            ) : writing ? (
              <button type="button" className="chat-send" title="Stop" aria-label="Stop" onClick={() => void chatApi.stop(chat!)}>
                <Square size={11} fill="currentColor" />
              </button>
            ) : (
              <button type="submit" className="chat-send" title="Ask" aria-label="Ask" disabled={!draft.trim() || !ai}>
                <ArrowUp size={16} />
              </button>
            )}
            {emoji.menu}
          </form>
        </div>
      </div>
      {!main && (
        <Resizer
          edge="left"
          label="Resize the side pane"
          width={props.width}
          limits={CHAT_WIDTH}
          onResize={props.onResize}
        />
      )}
    </aside>
  );
}

/** What a chat was last asked with, as far as it says. */
function choiceOf(chat: Pick<ChatSummary, "model" | "effort" | "fast">): Partial<AiChoice> {
  return { model: chat.model ?? undefined, effort: chat.effort ?? undefined, fast: chat.fast ?? undefined };
}

/** Someone to talk to, in the picker. */
function PickerItem({
  name,
  line,
  icon,
  selected,
  onPick,
}: {
  name: string;
  line: string;
  icon: ReactNode;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <button
      role="menuitemradio"
      aria-checked={selected}
      className={"menu-item chat-picker-item" + (selected ? " selected" : "")}
      title={line || undefined}
      onClick={onPick}
    >
      <span className="menu-check">{icon}</span>
      <span className="menu-label">
        {name}
        {line && <span className="muted small">{line}</span>}
      </span>
    </button>
  );
}

/**
 * A question, its answer, the pages it changed and, folded away, what it did.
 * While it's written, what it asks to do on this device, for the person's yes.
 */
function Turn({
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
} & Pick<ChatPanelProps, "pages" | "onOpenLink" | "onOpenPage">) {
  // What it said and did on the way, and its answer, with what the person said meanwhile where they said it.
  const { work, answer } = useMemo(() => turnParts(turn, writing), [turn, writing]);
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
  const show = (part: TurnPart, i: number) =>
    "said" in part ? (
      <SaidMeanwhile key={i} said={part.said} writing={writing} />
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

/** A step it took, on a line of its own; a page it read or changed opens from it. */
function StepLine({
  step,
  pages,
  onOpenPage,
}: { step: ChatStep } & Pick<ChatPanelProps, "pages" | "onOpenPage">) {
  return (
    <p className={"chat-step muted" + (step.failed ? " chat-step-failed" : "")}>
      {step.page && pages.some((p) => p.id === step.page) ? (
        <button className="link" onClick={() => onOpenPage(step.page!)}>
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
