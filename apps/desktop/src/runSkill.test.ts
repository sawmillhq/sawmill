// @vitest-environment jsdom
// "Run" on a skill: the sidebar's skill rows have it, and the chat it opens
// asks the agent to do the skill at once, on the step of its task.
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentList } from "./AgentList.tsx";
import type { AgentSummary, InboxItem, OnTask, PageSummary, TaskSummary, WorkspaceInfo } from "./api.ts";
import { ChatPanel } from "./ChatPanel.tsx";
import { Favorites } from "./Favorites.tsx";
import { runQuestion } from "./schedules.ts";
import { WorkspaceContext } from "./workspace.ts";
import { TaskTop } from "./TaskTop.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE = "/workspaces/team";
const agent: AgentSummary = { id: "mail", name: "Mail", description: "", icon: null, schedules: [], keep: "90d" };
const page = (id: string, title: string, kind: PageSummary["kind"], parent: string | null = null): PageSummary => ({
  id,
  title,
  parent,
  kind,
  agent: "mail",
  database: null,
  position: null,
  icon: null,
});
const triage = page("triage", "Triage", "skill");
const policy = page("policy", "Policy", "page", "triage");

let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  clearMocks();
});

it("runs a skill from its row in the sidebar, not a page under it", () => {
  const onRun = vi.fn();
  const noop = () => {};
  act(() =>
    root.render(
      createElement(AgentList, {
        workspace: { path: WORKSPACE, name: "Team" } as WorkspaceInfo,
        agents: [agent],
        pages: [triage, policy],
        open: null,
        selected: null,
        onSelect: noop,
        onOpenPage: noop,
        onNewSkill: noop,
        onRun,
        onNew: noop,
        onChat: noop,
        onMove: noop,
      }),
    ),
  );
  expect(document.querySelector("[aria-label='Run Policy']")).toBeNull();
  act(() => document.querySelector<HTMLButtonElement>("[aria-label='Run Triage']")!.click());
  expect(onRun).toHaveBeenCalledWith("mail", triage);
});

it("runs a favorite skill from its row in Work's favorites, not a page under it", () => {
  const onRun = vi.fn();
  act(() =>
    root.render(
      createElement(
        WorkspaceContext.Provider,
        { value: WORKSPACE },
        createElement(Favorites, {
          mode: "work",
          favorites: [{ page: triage, hasPages: true, agent: "Mail" }, { page: policy, hasPages: false, agent: "Mail" }],
          selected: null,
          onSelect: () => {},
          onRun,
        }),
      ),
    ),
  );
  expect(document.querySelector("[aria-label='Run Policy']")).toBeNull();
  act(() => document.querySelector<HTMLButtonElement>("[aria-label='Run Triage']")!.click());
  expect(onRun).toHaveBeenCalledWith("mail", triage);
});

/** What was asked of the AI, as the backend got it. */
let asked: Record<string, unknown>[] = [];
const TASK = {
  id: "t1",
  title: "Triage, Mon 8:00",
  made: 1,
  done: null,
  steps: [
    { id: "s1", title: "Triage", agent: "mail", skill: "triage", done: null, result: null, pages: [], skipped: null },
    { id: "s2", title: "Report", agent: "mail", skill: null, done: null, result: null, pages: [], skipped: null },
  ],
};

/** The conversation beside the skill's page, starting with `startWith`. */
async function showChat(startWith: Parameters<typeof ChatPanel>[0]["startWith"], onOpenTask = (_task: string) => {}, task: TaskSummary = TASK) {
  asked = [];
  mockIPC((cmd, args) => {
    if (cmd === "chat_list") return { chats: [], ai: "Claude Code" };
    if (cmd === "agent_list") return [agent];
    if (cmd === "chat_ask") {
      asked.push(args as Record<string, unknown>);
      return new Promise(() => {});
    }
    return null;
  });
  const noop = () => {};
  await act(async () =>
    root.render(
      createElement(
        WorkspaceContext.Provider,
        { value: WORKSPACE },
        createElement(ChatPanel, {
          hidden: false,
          opened: 1,
          place: "side",
          onFill: noop,
          width: 400,
          onResize: noop,
          pages: [triage, policy],
          page: "triage",
          workspaceName: "Team",
          aiVersion: 0,
          onBeforeAsk: async () => {},
          onOpenLink: noop,
          onOpenPage: noop,
          onOpenAgent: noop,
          onConnect: noop,
          onClose: noop,
          startWith,
          onStarted: noop,
          onShowing: noop,
          tasks: [],
          onJoined: noop,
          taskTop: (on: OnTask, working: boolean) =>
            createElement(TaskTop, {
              on,
              working,
              task: on.task === task.id ? task : undefined,
              row: undefined,
              chats: [],
              chat: null,
              items: [],
              onOpenTask,
              onOpenChat: noop,
              onOpenItem: noop,
              onChanged: noop,
              onError: noop,
            }),
        }),
      ),
    ),
  );
}

it("asks the agent to do the skill in a new chat on its task's step, beside the open page", async () => {
  const question = runQuestion(triage.title);
  await showChat({ agent: "mail", ask: question, task: { task: "t1", step: "s1" } });
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]).toMatchObject({ workspace: WORKSPACE, agent: "mail", question, page: "triage", task: { task: "t1", step: "s1" } });
  // The conversation says which task it works on; while it answers, it can't be marked done.
  expect(document.querySelector(".chat-task-title")?.textContent).toBe("Triage, Mon 8:00");
  // Its steps are one line, with this conversation's marked.
  const line = [...document.querySelectorAll(".chat-task-step")];
  expect(line.map((step) => [step.textContent, step.getAttribute("aria-current")])).toEqual([["Triage", "step"], ["Report", null]]);
  expect(document.querySelector(".chat-task-button")).toBeNull();
  expect(document.querySelector(".chat-picker")?.textContent).toBe("Mail");
});

it("asks a new chat started on a task's step on that step, and leads to the task", async () => {
  const onOpenTask = vi.fn();
  await showChat({ agent: "mail", task: { task: "t1", step: "s1" } }, onOpenTask);
  await vi.waitFor(() => expect(document.querySelector(".chat-task-title")?.textContent).toBe("Triage, Mon 8:00"));
  const field = document.querySelector<HTMLTextAreaElement>("[aria-label='Your question']")!;
  await vi.waitFor(() => expect(field.disabled).toBe(false));
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    set.call(field, "Only the urgent ones");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector<HTMLButtonElement>("button[aria-label='Ask']")!.click());
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]).toMatchObject({ agent: "mail", question: "Only the urgent ones", task: { task: "t1", step: "s1" } });

  act(() => document.querySelector<HTMLButtonElement>(".chat-task-title")!.click());
  expect(onOpenTask).toHaveBeenCalledWith("t1");
});

it("shows all of a task of one step at the top of its conversation: where it stands, what came of it, and marking it done", async () => {
  const one: TaskSummary = { ...TASK, steps: [{ ...TASK.steps[0], done: 5, result: "14 archived, 5 sent" }] };
  await showChat({ agent: "mail", task: { task: "t1", step: "s1" } }, undefined, one);
  const top = () => document.querySelector("[aria-label='Task “Triage, Mon 8:00”']");
  await vi.waitFor(() => expect(top()).not.toBeNull());
  expect(top()!.querySelector(".chat-task-name")?.textContent).toBe("Triage, Mon 8:00");
  expect(top()!.textContent).toContain("Done");
  expect(top()!.querySelector(".chat-task-result")?.textContent).toBe("14 archived, 5 sent");
  // Done by its step: nothing to mark, and no link to a task that is this.
  expect(top()!.querySelector("button")).toBeNull();
  const open: TaskSummary = { ...TASK, steps: [TASK.steps[0]] };
  const onOpenTask = vi.fn();
  await showChat({ agent: "mail", task: { task: "t1", step: "s1" } }, onOpenTask, open);
  await vi.waitFor(() => expect(top()?.querySelector(".chat-task-button")?.textContent).toBe("Mark as done"));
  // While it's open it can get more steps, in the task's own view.
  act(() => top()!.querySelector<HTMLButtonElement>(".chat-task-standing button")!.click());
  expect(onOpenTask).toHaveBeenCalledWith("t1");
});

it("lists all of a task's conversations at the top of each, the open one marked, so the list stays the same, with several steps too", () => {
  const one: TaskSummary = { ...TASK, steps: [TASK.steps[0]] };
  const row = (id: string, title: string, asked: number) =>
    ({ id, title, agent: "mail", asked, answered: asked, task: "t1", step: "s1", failed: false, state: "done" }) as const;
  const chats = [row("3", "Send the declines", 3), row("1", "Run skill “Triage”", 1)];
  const onOpenChat = vi.fn();
  const top = (chat: string, task: TaskSummary = one) =>
    act(() =>
      root.render(
        createElement(
          WorkspaceContext.Provider,
          { value: WORKSPACE },
          createElement(TaskTop, {
            on: { task: "t1", step: "s1" },
            working: false,
            task,
            row: undefined,
            chats,
            chat,
            items: [],
            onOpenTask: () => {},
            onOpenChat,
            onOpenItem: () => {},
            onChanged: () => {},
            onError: () => {},
          }),
        ),
      ),
    );
  const rows = () => [...document.querySelectorAll<HTMLButtonElement>("[aria-label='Its conversations'] button")];
  const titles = () => rows().map((b) => b.querySelector(".chat-task-row-title")!.textContent);
  const marked = () => rows().filter((b) => b.getAttribute("aria-current") === "true").map((b) => b.querySelector(".chat-task-row-title")!.textContent);

  top("3");
  expect(titles()).toEqual(["Send the declines", "Run skill “Triage”"]);
  expect(marked()).toEqual(["Send the declines"]);
  act(() => rows()[0].click());
  expect(onOpenChat).not.toHaveBeenCalled();
  act(() => rows()[1].click());
  expect(onOpenChat).toHaveBeenCalledWith(chats[1]);

  top("1");
  expect(titles()).toEqual(["Send the declines", "Run skill “Triage”"]);
  expect(marked()).toEqual(["Run skill “Triage”"]);
  // The one showing says so.
  expect(rows()[1].textContent).toContain("Showing");

  // A task of several steps lists them too, each with its step.
  top("3", TASK);
  expect(titles()).toEqual(["Send the declines", "Run skill “Triage”"]);
  expect(rows()[0].textContent).toContain("Triage · Showing");
});

it("shows the first few of a long list at the top, the rest a click away, so the conversation keeps its room", () => {
  const one: TaskSummary = { ...TASK, steps: [TASK.steps[0]] };
  const items = Array.from({ length: 12 }, (_, i) => ({ agent: "mail", id: `i${i}`, title: `Reply ${i}`, task: "t1" }) as InboxItem);
  const row = (id: string) => ({ id, title: `Chat ${id}`, agent: "mail", asked: 1, answered: 1, task: "t1", step: "s1", failed: false, state: "done" }) as const;
  const chats = ["6", "5", "4", "3", "2", "1"].map(row);
  const top = (chat: string, list: InboxItem[] = items) =>
    act(() =>
      root.render(
        createElement(
          WorkspaceContext.Provider,
          { value: WORKSPACE },
          createElement(TaskTop, {
            on: { task: "t1", step: "s1" },
            working: false,
            task: one,
            row: undefined,
            chats,
            chat,
            items: list,
            onOpenTask: () => {},
            onOpenChat: () => {},
            onOpenItem: () => {},
            onChanged: () => {},
            onError: () => {},
          }),
        ),
      ),
    );
  const rows = (label: string) => document.querySelectorAll(`[aria-label='${label}'] li`).length;
  const more = (label: string) => document.querySelector<HTMLButtonElement>(`[aria-label='${label}'] + .chat-task-more`);

  top("6");
  expect(rows("In the Inbox")).toBe(3);
  expect(more("In the Inbox")?.textContent).toBe("Show 9 more");
  act(() => more("In the Inbox")!.click());
  expect(rows("In the Inbox")).toBe(12);
  expect(more("In the Inbox")?.textContent).toBe("Show fewer");
  // Conversations too, the one showing among the first.
  expect(rows("Its conversations")).toBe(3);
  // The one showing past the first few: all of them show, so it's marked where it is.
  top("1");
  expect(rows("Its conversations")).toBe(6);
  // One more than the few is shown, not hidden behind "Show 1 more".
  top("6", items.slice(0, 4));
  expect(rows("In the Inbox")).toBe(4);
  expect(more("In the Inbox")).toBeNull();
});
