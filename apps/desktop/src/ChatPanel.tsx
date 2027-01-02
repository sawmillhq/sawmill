// The conversation, the AI chat: talk to Sawyer, the built-in assistant, or
// an agent of the workspace about what's open, or have pages, databases and
// rows made or changed. "New project" makes one by talking about what it should
// do; the chat is with that agent from then on, and any agent can be asked to
// change how it works in the same way. It shows in either pane (panes.ts):
// beside what's open, from "Ask" in the main pane's bar (AskButton), or
// filling the window. Chats are kept on this device by the Rust
// side (src-tauri/src/chat.rs); the earlier ones are under their project in the sidebar (ProjectWork.tsx), in "Done"
// (DoneView.tsx) or in their task, and several can be answering at once (`answers`). One of no task is marked
// done from its title bar, and is back under its project when more is said in it. Sawyer and each agent have
// tools on this device (DeviceSettings.tsx) and ask before some of what they do there:
// the answer being written shows that, with Allow and Don't allow. The logic
// is in chat.ts.
import { type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUp, Check, ChevronDown, Plus, Settings2, Sparkles, Square, SquarePen } from "lucide-react";
import { type ProjectSummary, type AiChoice, type AiChoosable, type ChatSummary, type ChatTurn, type PageSummary, type TaskSummary, aiApi, errorText, failed } from "./api.ts";
import { useEmojiInput } from "./EmojiInput.tsx";
import { ProjectIcon } from "./IconPicker.tsx";
import { WorkspaceContext, useWorkspace } from "./workspace.ts";
import { ASSISTANT, Answers, NEW_PROJECT, newChatId } from "./chat.ts";
import { Turn } from "./ChatTurn.tsx";
import { ModelMenu } from "./ModelMenu.tsx";
import { Popover } from "./Popover.tsx";
import { Resizer } from "./Resizer.tsx";
import { TaskJoin } from "./TaskJoin.tsx";
import { tip } from "./shortcuts.ts";
import { CHAT_WIDTH } from "./sidebarLayout.ts";
import { useEscCloses } from "./SidePage.tsx";
import { PaneTitleBar, SidePaneButtons } from "./TitleBar.tsx";

/** The answers being written, in every workspace and chat. */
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

const DONE_SHOWS = 4000;

interface ChatPanelProps {
  /** Put away, or under a page in the side pane: kept as it is, out of sight, so an answer in the making isn't lost. */
  hidden: boolean;
  /** Goes up each time the person opens the chat: the question field takes the keyboard then. */
  opened: number;
  /** The pane it's in: the main one, where it has the window's width, or the side one. */
  place: "main" | "side";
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
  /** The workspace's name, for where a new project is set up. */
  workspaceName: string;
  /** Changes when another AI may have been connected (Settings closed). */
  aiVersion: number;
  /** Saves the open page, so the AI reads what's on screen. */
  onBeforeAsk: () => Promise<void>;
  onOpenLink: (href: string) => void;
  onOpenPage: (id: string) => void;
  /** Open a project's page: what it is and its notes, changed by hand. */
  onOpenProject: (id: string) => void;
  /** Opens Settings › AI. */
  onConnect: () => void;
  onClose: () => void;
  /**
   * A chat to show: with `chat`, that one (from the sidebar, or a task's); otherwise a new
   * one with this agent (null: Sawyer), or making one (`NEW_PROJECT`), with
   * what the question starts with if it's about something, or with `ask`
   * asked at once (a skill's "Run"). Null: none asked for.
   */
  startWith: { agent: string | null; chat?: string; draft?: string; ask?: string; task?: string } | null;
  /** The chat asked for in `startWith` is showing. */
  onStarted: () => void;
  /** The chat showing changed (null: a new one, not asked in yet), or the task it works on (null: none). */
  onShowing: (chat: string | null, task: string | null) => void;
  /**
   * At its top, the chats and the page of the task it works on
   * (TaskTabs.tsx). In the main pane they take the bar's place: the
   * task's header, over them, says whose it is (TaskHead.tsx).
   */
  taskTabs: (task: string) => ReactNode;
  /** The workspace's tasks, which a conversation with an agent can be added to (TaskJoin.tsx). */
  tasks: TaskSummary[];
  /** A conversation was added to a task, maybe a new one. */
  onJoined: () => void;
  /**
   * For the chat showing, when it's one of no task whose answer ended:
   * whether it's done, and saying that it is or isn't any more.
   */
  done: { is: boolean; set: (done: boolean) => void } | null;
}

export function ChatPanel(props: ChatPanelProps) {
  const { hidden, opened, place, page, aiVersion, onBeforeAsk } = props;
  const main = place === "main";
  // Beside what's open, Esc puts it away, as it does a page there.
  useEscCloses(!main && !hidden, props.onClose);
  const { chat: chatApi, projects: projectApi } = useWorkspace();
  const workspace = useContext(WorkspaceContext)!;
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
  // The workspace's projects: their agents are who to talk to besides Sawyer.
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  // The chat that's showing; null for a new one, which starts with its first question.
  const [chat, setChat] = useState<string | null>(null);
  const showing = useRef(chat);
  showing.current = chat;
  // Who it's with: an agent's id, or null for Sawyer.
  const [agent, setAgent] = useState<string | null>(null);
  // The task it works on, if any.
  const [on, setOn] = useState<string | null>(null);
  // Its questions and answers; null while they're read.
  const [turns, setTurns] = useState<ChatTurn[] | null>(null);
  // The answer being written in it, if any.
  const inChat = chat ? answers.in(workspace, chat) : undefined;
  const writing = inChat?.turn;
  const [draft, setDraft] = useState("");
  // The draft a chat was started with, as long as nothing was typed into it since.
  const putDraft = useRef<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const emoji = useEmojiInput(input, draft, setDraft);
  const scroller = useRef<HTMLDivElement>(null);
  // Follow the answer down, unless the person scrolled up to read.
  const following = useRef(true);
  const started = useRef(false);

  const fail = (e: unknown) => setProblem(errorText(e));

  const open = (opened: Pick<ChatSummary, "id" | "agent" | "model" | "effort" | "fast" | "task">) => {
    setChat(opened.id);
    setAgent(opened.agent);
    setOn(opened.task ?? null);
    setChatChoice(choiceOf(opened));
    setPicked({});
    setTurns(null);
    setProblem(null);
    following.current = true;
    chatApi.read(opened.id).then(setTurns, fail);
  };

  /** A new chat with `withAgent`, on `task` if it's given. */
  const startNew = (withAgent = agent, task: string | null = null) => {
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
  // A new chat on a task (a skill started) says which.
  const askOn =
    (task: string | null = null): typeof chatApi.ask =>
    (chat, agent, question, page, onProgress) =>
      chatApi.ask(chat, agent, question, page, onProgress, picked.model ?? null, picked.effort ?? null, picked.fast ?? null, task, null);
  const askWith = askOn();

  /**
   * Ask `question` of `withAgent` in `inChat`, or in a new chat that's named after it, on `task` if it's given.
   */
  const begin = (
    question: string,
    withAgent: string | null,
    inChat: string | null = null,
    task: string | null = null,
  ) => {
    const id = inChat ?? newChatId();
    setChat(id);
    setAgent(withAgent);
    if (!inChat) setTurns([]);
    if (!inChat) setOn(task);
    setProblem(null);
    following.current = true;
    const where = { workspace, chat: id, agent: withAgent, task };
    void answers.ask(askOn(task), where, question, page, onBeforeAsk);
    if (!inChat) answers.name(where, question, chatApi.name);
  };

  const listProjects = () => projectApi.list().then(setProjects, () => {});
  // Who the chat showing is with: a "New project" chat is with the agent of
  // the project it made once it has. `opened`: the one just opened, which may not be in
  // `showing` yet when the list comes.
  const relist = (opened?: string) =>
    chatApi.list().then((found) => {
      const id = opened ?? showing.current;
      const now = found.chats.find((c) => c.id === id);
      if (now) {
        setAgent(now.agent);
        setChatChoice(choiceOf(now));
        // Its first report may have made its task.
        setOn(now.task ?? null);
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
    void listProjects();
  }, [aiVersion]);

  // A chat with an agent asked for from its page: a new one, not the last.
  const { startWith, onStarted } = props;
  useEffect(() => {
    if (!startWith) return;
    started.current = true;
    if (startWith.chat) {
      open({ id: startWith.chat, agent: startWith.agent, task: startWith.task });
      // Its model, and its task if it wasn't said, which the one asking for it doesn't know.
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
    // What it's about, unless a question is being written already,
    // other than the draft put in before.
    if (startWith.draft) setDraft((now) => (now && now !== putDraft.current ? now : startWith.draft!));
    putDraft.current = startWith.draft ?? null;
    // It may be new since the projects were listed.
    void listProjects();
    onStarted();
  }, [startWith]);

  const { onShowing } = props;
  useEffect(() => onShowing(chat, on), [chat, on, onShowing]);

  // An answer that ends shows in its chat, if that's the one showing.
  useEffect(
    () =>
      answers.onEnded((answered) => {
        if (answered.workspace !== workspace) return;
        // A project may have been made, or an agent changed its own.
        void listProjects();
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
      setDraft("");
      following.current = true;
      void answers.say(askWith, chatApi.steer, { workspace, chat, agent }, question, page, onBeforeAsk);
      return;
    }
    setDraft("");
    // A new chat started on a task is asked on it.
    begin(question, agent, chat, chat ? null : on);
  };

  /** Put the chat showing on a task of its project, or on a new task made from it (null). */
  const joinTask = (to: string | null) => {
    if (!chat) return;
    chatApi.joinTask(chat, to).then((now) => {
      setOn(now);
      props.onJoined();
    }, fail);
  };

  /** Talk to someone else: in a new chat, unless this one hasn't started. */
  const choose = (who: string | null) => {
    if (who === agent) return;
    if (chat || turns?.length) startNew(who);
    else setAgent(who);
  };

  const shown = [...(turns ?? []), ...(writing ? [writing] : [])];
  const agentName = (id: string) =>
    id === NEW_PROJECT ? "New project" : (projects.find((a) => a.id === id)?.name ?? "An agent");
  const who = agent ? agentName(agent) : ASSISTANT;
  /** The picture of who the conversation is with: Sawyer's, the agent's own, or "New project"'s. */
  const whoIcon = (size: number) =>
    agent === NEW_PROJECT ? (
      <Plus size={size} />
    ) : agent ? (
      <ProjectIcon icon={projects.find((p) => p.id === agent)?.icon ?? null} project={agent} workspace={workspace} size={size} />
    ) : (
      <Sparkles size={size} />
    );
  const choice: AiChoice | null = offer.choice && {
    model: picked.model ?? chatChoice.model ?? offer.choice.model,
    effort: picked.effort ?? chatChoice.effort ?? offer.choice.effort,
    fast: picked.fast ?? chatChoice.fast ?? offer.choice.fast,
  };

  // The tabs of the task it works on, once the window lists that task: a task made a moment ago isn't yet.
  const taskTabs = on ? props.taskTabs(on) : null;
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
          {main && taskTabs ? (
            taskTabs
          ) : (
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
                        if (!expanded) void listProjects();
                        toggle();
                      }}
                    >
                      <span className="chat-picker-icon" aria-hidden>
                        {whoIcon(16)}
                      </span>
                      <span className="chat-picker-name">{who}</span>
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
                      {projects.length > 0 && <div className="menu-separator" role="separator" />}
                      {projects.map((a) => (
                        <PickerItem
                          key={a.id}
                          name={a.name}
                          line={a.description}
                          icon={<ProjectIcon icon={a.icon} project={a.id} workspace={workspace} size={14} />}
                          selected={agent === a.id}
                          onPick={() => {
                            choose(a.id);
                            close();
                          }}
                        />
                      ))}
                      <div className="menu-separator" role="separator" />
                      <PickerItem
                        name="New project"
                        line="Say what it should do, and it's made for you"
                        icon={<Plus size={14} />}
                        selected={agent === NEW_PROJECT}
                        onPick={() => {
                          choose(NEW_PROJECT);
                          close();
                        }}
                      />
                      {agent !== NEW_PROJECT && (
                        <>
                          <div className="menu-separator" role="separator" />
                          <button
                            role="menuitem"
                            className="menu-item"
                            onClick={() => {
                              close();
                              // Sawyer's are in Settings › AI.
                              if (agent) props.onOpenProject(agent);
                              else props.onConnect();
                            }}
                          >
                            <span className="menu-check">
                              <Settings2 size={14} />
                            </span>
                            <span className="menu-label">{agent ? "Project settings" : `${ASSISTANT} settings`}</span>
                          </button>
                        </>
                      )}
                    </>
                  )}
                </Popover>
              }
            >
              {chat && !on && props.done && (
                <button
                  className="button task-head-button"
                  title={props.done.is ? `Open this chat again: it's back with ${who}` : "Say this chat is finished: it moves to Done"}
                  onClick={() => props.done?.set(!props.done.is)}
                >
                  {props.done.is ? "Reopen" : "Mark as done"}
                </button>
              )}
              {/* Only an agent works on a task, in a chat that has started. */}
              {chat && !on && agent && agent !== NEW_PROJECT && <TaskJoin tasks={props.tasks} project={agent} onJoin={joinTask} />}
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
          )}
          {main && props.notices}
          {!main && taskTabs}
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
                  {whoIcon(20)}
                </span>
                {ai && agent === NEW_PROJECT ? (
                  <>
                    <h2>Make a new project</h2>
                    <p>
                      Say what it's for. It's set up in “{props.workspaceName}” with a name and its first skills, and
                      you can talk to its agent here from then on.
                    </p>
                  </>
                ) : ai && agent ? (
                  <>
                    <h2>Talk to {who}</h2>
                    <p>{projects.find((a) => a.id === agent)?.description || "Ask it in your own words."}</p>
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
                pages={props.pages}
                onOpenLink={props.onOpenLink}
                onOpenPage={props.onOpenPage}
              />
            ))}
          </div>
          {problem && (
            <p className="error small chat-problem" role="alert">
              {problem}
            </p>
          )}
          {ai && choice && offer.provider && offer.models.length > 0 && (
            <div className="chat-model muted small">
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
                    : agent === NEW_PROJECT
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
