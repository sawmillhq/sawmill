import { expect, test } from "vitest";
import type { ChatProgress, ChatReply, ChatStep, ChatTurn, PageSummary } from "./api.ts";
import {
  type Answered,
  type Answering,
  Answers,
  answerHtml,
  asked,
  changedPages,
  chatWhen,
  chatsWithAnswers,
  messageWhen,
  newChatId,
  groupSteps,
  stepLabel,
  stepsLabel,
  tookLabel,
  turnParts,
  withProgress,
} from "./chat.ts";

const step = (did: string, more: Partial<ChatStep> = {}): ChatStep => ({ did, changed: false, failed: false, ...more });
const page = (id: string, title: string): PageSummary => ({ id, title, parent: null, kind: "page", database: null, position: null, icon: null });

test("an answer grows by text and steps, in the order they come, and what it asks waits beside it", () => {
  let writing: Answering = { workspace: "/a", chat: "1", agent: "coach", turn: asked("How many pages?", 1), asking: [] };
  writing = withProgress(writing, { type: "text", text: "Let me " });
  writing = withProgress(writing, { type: "text", text: "look." });
  writing = withProgress(writing, { type: "step", step: step("Looked through the pages") });
  const asking = { id: "r1", does: "Run the command", what: "ls", why: "See the files" };
  writing = withProgress(writing, { type: "asking", asking });
  expect(writing.asking).toEqual([asking]);
  expect(writing.turn).toEqual({
    question: "How many pages?",
    asked: 1,
    answer: "Let me look.",
    steps: [step("Looked through the pages")],
    stopped: false,
  });
});

test("an answer's Markdown becomes HTML, lists and tables included", () => {
  expect(answerHtml("It has **3** pages:\n\n- [Roadmap](../abc/page.md)\n- Notes")).toBe(
    '<p>It has <strong>3</strong> pages:</p>\n<ul>\n<li><a href="../abc/page.md">Roadmap</a></li>\n<li>Notes</li>\n</ul>',
  );
  expect(answerHtml("| A | B |\n|---|---|\n| 1 | 2 |")).toContain("<table>");
  // Half-written, as while it arrives.
  expect(answerHtml("Some `code")).toBe("<p>Some `code</p>");
});

test("HTML and unsafe links in an answer can't do anything", () => {
  expect(answerHtml('<img src=x onerror="alert(1)"> hi')).toBe('<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt; hi</p>');
  expect(answerHtml("[x](javascript:alert(1))")).toBe('<p><a href="">x</a></p>');
});

test("a step reads as a sentence", () => {
  expect(stepLabel(step("Read", { what: "Roadmap" }))).toBe("Read “Roadmap”");
  expect(stepLabel(step("Looked through the pages"))).toBe("Looked through the pages");
  expect(stepsLabel([step("a")])).toBe("1 step");
  expect(stepsLabel([step("a"), step("b")])).toBe("2 steps");
});

test("a chat in the list says when it was last asked in", () => {
  const now = new Date(2026, 10, 29, 16, 30).getTime();
  const at = (...date: [number, number, number, number?, number?]) => chatWhen(new Date(...date).getTime(), now, "en-GB");
  expect(at(2026, 10, 29, 9, 5)).toBe("9:05");
  expect(at(2026, 10, 28, 23, 59)).toBe("Yesterday");
  expect(at(2026, 10, 27, 12)).toBe("27 Nov");
  expect(at(2025, 11, 3, 12)).toBe("3 Dec 2025");
});

test("a message says when it was sent, and an answer how long it took", () => {
  const now = new Date(2026, 10, 29, 16, 30).getTime();
  const at = (...date: [number, number, number, number?, number?]) => messageWhen(new Date(...date).getTime(), now, "en-GB");
  expect(at(2026, 10, 29, 9, 5)).toBe("9:05");
  expect(at(2026, 10, 28, 23, 59)).toBe("28 Nov, 23:59");
  expect(at(2025, 11, 3, 12)).toBe("3 Dec 2025, 12:00");
  expect(tookLabel(400)).toBe("0s");
  expect(tookLabel(4_400)).toBe("4s");
  expect(tookLabel(72_000)).toBe("1m 12s");
  expect(tookLabel(120_000)).toBe("2m");
  expect(tookLabel(7_500_000)).toBe("2h 5m");
});

test("changed pages are listed once, by their title now", () => {
  const pages = [page("a", "Plan"), page("b", ""), page("c", "Only read")];
  const steps = [
    step("Read", { page: "c" }),
    step("Created", { what: "Roadmap", page: "a", changed: true }),
    step("Changed", { what: "Roadmap", page: "a", changed: true }),
    step("Changed", { page: "b", changed: true }),
    step("Changed", { what: "Deleted since", page: "gone", changed: true }),
    step("Created", { what: "Refused", failed: true }),
  ];
  expect(changedPages(steps, pages)).toEqual([
    { id: "a", title: "Plan" },
    { id: "b", title: "Untitled" },
  ]);
});

test("a new chat is named by when it started, in digits", () => {
  expect(newChatId(1_795_966_109_563)).toBe("1795966109563");
  expect(newChatId(42)).toBe("0000000000042");
});

/** An `ask` that answers when told to, chat by chat. */
function scripted() {
  const waiting = new Map<string, { progress: (p: ChatProgress) => void; done: (turn: ChatTurn) => void; fail: (e: unknown) => void }>();
  const ask = (chat: string, _agent: string | null, question: string, _page: string | null, onProgress: (p: ChatProgress) => void) =>
    new Promise<ChatTurn>((done, fail) => {
      waiting.set(chat, { progress: onProgress, done: (turn) => done({ ...turn, question }), fail });
    });
  return { ask, waiting };
}

test("several chats answer at once, each on its own", async () => {
  const answers = new Answers();
  const { ask, waiting } = scripted();
  const ended: Answered[] = [];
  answers.onEnded((a) => ended.push(a));
  let changes = 0;
  answers.subscribe(() => changes++);

  const first = answers.ask(ask, { workspace: "/a", chat: "1", agent: null }, "First?", null);
  const second = answers.ask(ask, { workspace: "/a", chat: "2", agent: "coach" }, "Second?", "page1");
  // Not twice in one chat.
  await answers.ask(ask, { workspace: "/a", chat: "1", agent: null }, "Again?", null);
  await Promise.resolve();
  expect(answers.all().map((a) => a.chat)).toEqual(["1", "2"]);
  expect(answers.in("/b", "1")).toBeUndefined();

  waiting.get("2")!.progress({ type: "text", text: "Half" });
  expect(answers.in("/a", "2")!.turn.answer).toBe("Half");
  expect(answers.in("/a", "1")!.turn.answer).toBe("");

  waiting.get("2")!.done({ ...asked("", 5), answer: "Done." });
  await second;
  expect(answers.all().map((a) => a.chat)).toEqual(["1"]);
  expect(ended).toEqual([{ workspace: "/a", chat: "2", agent: "coach", turn: { ...asked("Second?", 5), answer: "Done." } }]);

  waiting.get("1")!.fail("The AI is still answering.");
  await first;
  expect(answers.all()).toEqual([]);
  expect(ended[1]).toEqual({ workspace: "/a", chat: "1", agent: null, question: "First?", problem: "The AI is still answering." });
  expect(changes).toBeGreaterThan(3);
});

test("chats being written are in the list, new ones first", () => {
  const kept = [{ id: "100", title: "About the roadmap", asked: 100, agent: null }];
  const waits = { id: "r1", does: "Run the command" };
  const writing = [
    { workspace: "/a", chat: "100", agent: null, turn: asked("More?", 300), asking: [] },
    { workspace: "/a", chat: "200", agent: "coach", turn: asked("Check the hook\nplease", 200), asking: [waits] },
    { workspace: "/b", chat: "900", agent: null, turn: asked("Elsewhere", 900), asking: [] },
  ];
  expect(chatsWithAnswers(kept, writing, "/a")).toEqual([
    { id: "200", title: "Check the hook", asked: 200, agent: "coach", answering: true, asking: true },
    { id: "100", title: "About the roadmap", asked: 100, agent: null, answering: true, asking: false },
  ]);
  expect(chatsWithAnswers(kept, [], "/a")[0].answering).toBe(false);
});

test("what an answer asked goes once it's answered, and comes back when that fails", async () => {
  const answers = new Answers();
  let progress: (progress: ChatProgress) => void = () => {};
  let done: (turn: ChatTurn) => void = () => {};
  const ask = (_c: string, _a: string | null, _q: string, _p: string | null, onProgress: (p: ChatProgress) => void) =>
    new Promise<ChatTurn>((resolve) => {
      progress = onProgress;
      done = resolve;
    });
  const where = { workspace: "/a", chat: "1", agent: "coach" };
  const answering = answers.ask(ask, where, "Cut the video", null);
  await Promise.resolve();
  progress({ type: "asking", asking: { id: "r1", does: "Run the command", what: "ffmpeg" } });
  progress({ type: "asking", asking: { id: "r2", does: "Write the file" } });

  const sent: [string, string, ChatReply][] = [];
  const send = async (to: { chat: string }, id: string, reply: ChatReply) => void sent.push([to.chat, id, reply]);
  await answers.answer(where, "r1", { yes: true, folder: "/videos" }, send);
  expect(sent).toEqual([["1", "r1", { yes: true, folder: "/videos" }]]);
  expect(answers.in("/a", "1")!.asking.map((a) => a.id)).toEqual(["r2"]);

  await answers.answer(where, "r2", { yes: false }, () => Promise.reject(new Error("gone")));
  expect(answers.in("/a", "1")!.asking.map((a) => a.id)).toEqual(["r2"]);
  // Nothing asked by that id: nothing sent.
  await answers.answer(where, "r9", { yes: true }, send);
  expect(sent).toHaveLength(1);

  done(asked("Cut the video", 2));
  await answering;
  expect(answers.all()).toEqual([]);
});

test("what the person said while it answered shows where they said it", () => {
  const turn: ChatTurn = {
    ...asked("Read the repo"),
    answer: "Reading the rules.\n\nVoici le résumé.",
    said: [
      { text: "Answer in French", after: "Reading the rules.\n\n".length },
      { text: "And keep it short", after: 999 },
    ],
  };
  expect(turnParts(turn)).toEqual({
    work: [],
    answer: [{ markdown: "Reading the rules.\n\n" }, { said: turn.said![0] }, { markdown: "Voici le résumé." }, { said: turn.said![1] }],
  });
  expect(turnParts({ ...asked("Hi"), answer: "Hello" })).toEqual({ work: [], answer: [{ markdown: "Hello" }] });
});

test("what it said and did on the way goes apart from its answer", () => {
  const look = step("Read", { what: "Inbox", after: "Let me look.".length });
  const count = step("Counted", { after: "Let me look. Now counting.".length });
  const turn: ChatTurn = { ...asked("How many?"), answer: "Let me look. Now counting. There are 9.", steps: [look, count] };
  expect(turnParts(turn)).toEqual({
    work: [{ markdown: "Let me look." }, { step: look }, { markdown: " Now counting." }, { step: count }],
    answer: [{ markdown: " There are 9." }],
  });
  // Nothing said after its last step: what it said before that is the answer.
  const ended: ChatTurn = { ...turn, answer: "Let me look. There are 9.", steps: [look, { ...count, after: 25 }] };
  expect(turnParts(ended)).toEqual({
    work: [{ markdown: "Let me look." }, { step: look }, { step: { ...count, after: 25 } }],
    answer: [{ markdown: " There are 9." }],
  });
  // While it's written, all of it is on the way, in the order it came.
  expect(turnParts(ended, true)).toEqual({
    work: [{ markdown: "Let me look." }, { step: look }, { markdown: " There are 9." }, { step: { ...count, after: 25 } }],
    answer: [],
  });
  // Steps kept before they had a place are all on the way.
  const older: ChatTurn = { ...asked("Hi"), answer: "Hello", steps: [step("Read")] };
  expect(turnParts(older)).toEqual({ work: [{ step: step("Read") }], answer: [{ markdown: "Hello" }] });
});

test("commands and files in a row show as one line, up to the next text or page", () => {
  const ran = (what: string) => step("Ran the command", { what });
  const read = (what: string) => step("Read the file", { what });
  const said = { markdown: "Now the diagram." };
  const page = { step: step("Read", { what: "Roadmap" }) };
  const group = (kind: string, label: string, ...steps: ChatStep[]) => ({ group: { kind, label, steps } });
  const parts = (...steps: ChatStep[]) => steps.map((one) => ({ step: one }));

  expect(groupSteps([...parts(ran("ls"), ran("ls")), said, ...parts(ran("date")), page, ...parts(read("a.md"))])).toEqual([
    group("command", "Ran 2 commands", ran("ls"), ran("ls")),
    said,
    group("command", "Ran 1 command", ran("date")),
    page,
    // Alone, its name says more than a count.
    { step: read("a.md") },
  ]);
  // Counted by kind, a file read twice once.
  const mixed = [read("a.md"), ran("ls"), read("b.md"), read("a.md"), step("Searched the web for", { what: "saws" })];
  expect(groupSteps(parts(...mixed))).toEqual([group("file", "Read 2 files, ran 1 command, searched the web once", ...mixed)]);
  expect(groupSteps([said, page])).toEqual([said, page]);
});

test("steering shows at once, and goes again when the answer was done by then", async () => {
  const answers = new Answers();
  let done: (turn: ChatTurn) => void = () => {};
  const ask = () => new Promise<ChatTurn>((resolve) => (done = resolve));
  const where = { workspace: "/a", chat: "1", agent: null };
  const answering = answers.ask(ask, where, "Read the repo", null);
  await Promise.resolve();

  const sent: string[] = [];
  let told = answers.steer(where, "Answer in French", async (_chat, text) => (sent.push(text), true));
  expect(answers.in("/a", "1")!.turn.said).toEqual([{ text: "Answer in French", after: 0, heard: false }]);
  expect(await told).toBe(true);
  expect(sent).toEqual(["Answer in French"]);
  // Read once the agent takes it in.
  const now = answers.in("/a", "1")!;
  expect(withProgress(now, { type: "heard", text: "Answer in French" }).turn.said![0].heard).toBe(true);

  told = answers.steer(where, "Too late", async () => false);
  expect(await told).toBe(false);
  expect(answers.in("/a", "1")!.turn.said!.map((s) => s.text)).toEqual(["Answer in French"]);

  done(asked("Read the repo"));
  await answering;
  // No answer to steer: nothing sent.
  expect(await answers.steer(where, "Hello?", async () => true)).toBe(false);
});


test("what's written while it answers steers it, and is asked next when it can't", async () => {
  const answers = new Answers();
  const questions: string[] = [];
  let done: (turn: ChatTurn) => void = () => {};
  const ask = (_chat: string, _agent: string | null, question: string) => (
    questions.push(question), new Promise<ChatTurn>((resolve) => (done = resolve))
  );
  const where = { workspace: "/a", chat: "1", agent: null };
  void answers.say(ask, async () => true, where, "Read the repo", null);
  await Promise.resolve();
  const steered: string[] = [];
  await answers.say(ask, async (_chat, text) => (steered.push(text), true), where, "Only the docs", null);
  expect(steered).toEqual(["Only the docs"]);
  expect(questions).toEqual(["Read the repo"]);
  // Ended before it read it: asked as the next question.
  void answers.say(ask, async () => false, where, "And the tests", null);
  await Promise.resolve();
  done(asked("Read the repo"));
  await new Promise((resolve) => setTimeout(resolve));
  expect(questions).toEqual(["Read the repo", "And the tests"]);
});

test("a new chat gets a name from the AI, on its answer while it's written and in the list after", async () => {
  const answers = new Answers();
  let done: (turn: ChatTurn) => void = () => {};
  const ask = () => new Promise<ChatTurn>((resolve) => (done = resolve));
  const where = { workspace: "/a", chat: "1", agent: null };
  const named: string[] = [];
  answers.onNamed((workspace) => named.push(workspace));
  const answering = answers.ask(ask, where, "Can you help me reply to Anna about March?", null);
  answers.name(where, "Can you help me reply to Anna about March?", async () => "Sponsorship reply to Anna");
  await new Promise((resolve) => setTimeout(resolve));
  expect(chatsWithAnswers([], answers.all(), "/a")[0].title).toBe("Sponsorship reply to Anna");
  expect(named).toEqual(["/a"]);
  // Without a name, its question names it.
  answers.name(where, "Hello", () => Promise.reject(new Error("No AI")));
  done(asked("Can you help me reply to Anna about March?"));
  await answering;
  expect(named).toEqual(["/a"]);
});
