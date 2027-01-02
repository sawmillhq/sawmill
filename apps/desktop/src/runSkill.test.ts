// @vitest-environment jsdom
// "Run" on a skill: a favorite skill's row has it (and its row on its
// project's page, projectSkills.test.ts), and the chat it opens asks its agent
// to do the skill at once, on its task.
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectSummary, InboxItem, PageSummary, TaskSummary } from "./api.ts";
import { ChatPanel } from "./ChatPanel.tsx";
import { Favorites } from "./Favorites.tsx";
import { runQuestion } from "./schedules.ts";
import { WorkspaceContext } from "./workspace.ts";
import { TaskTop } from "./TaskTop.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE = "/workspaces/team";
const project: ProjectSummary = { id: "mail", name: "Mail", description: "", icon: null, schedules: [] };
const page = (id: string, title: string, kind: PageSummary["kind"], parent: string | null = null): PageSummary => ({
  id,
  title,
  parent,
  kind,
  project: "mail",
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

it("runs a favorite skill from its row in Work's favorites, not a page under it", () => {
  const onRun = vi.fn();
  act(() =>
    root.render(
      createElement(
        WorkspaceContext.Provider,
        { value: WORKSPACE },
        createElement(Favorites, {
          mode: "work",
          favorites: [{ page: triage, hasPages: true, project: "Mail" }, { page: policy, hasPages: false, project: "Mail" }],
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
const TASK: TaskSummary = {
  id: "t1",
  title: "Triage, Mon 8:00",
  made: 1,
  project: "mail",
  done: null,
  checklist: [
    { id: "i1", title: "Triage", done: null },
    { id: "i2", title: "Report", done: null },
  ],
  todos: { ticked: 0, total: 0 },
};

const TOP = {
  task: TASK,
  own: false,
  row: undefined,
  chats: [],
  chat: null,
  items: [],
  pageBeside: false,
  onPage: () => {},
  onOpenChat: () => {},
  onNewChat: () => {},
  onDeleteChat: () => {},
  onOpenItem: () => {},
  onChanged: () => {},
  onError: () => {},
};

/** The conversation beside the skill's page, starting with `startWith`. */
async function showChat(startWith: Parameters<typeof ChatPanel>[0]["startWith"], task: TaskSummary = TASK) {
  asked = [];
  mockIPC((cmd, args) => {
    if (cmd === "chat_list") return { chats: [], ai: "Claude Code" };
    if (cmd === "project_list") return [project];
    if (cmd === "read_page") return { body: "" };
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
          onOpenProject: noop,
          onConnect: noop,
          onClose: noop,
          startWith,
          onStarted: noop,
          onShowing: noop,
          tasks: [],
          onJoined: noop,
          done: null,
          taskTop: (on: string) => (on === task.id ? createElement(TaskTop, { ...TOP, task }) : null),
        }),
      ),
    ),
  );
}

it("asks the agent to do the skill in a new chat on its task, beside the open page", async () => {
  const question = runQuestion(triage.title);
  await showChat({ agent: "mail", ask: question, task: "t1" });
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]).toMatchObject({ workspace: WORKSPACE, agent: "mail", question, page: "triage", task: "t1" });
  // The conversation says which task it works on, with its checklist.
  expect(document.querySelector(".chat-task-name")?.textContent).toBe("Triage, Mon 8:00");
  expect([...document.querySelectorAll(".task-item-title")].map((item) => item.textContent)).toEqual(["Triage", "Report"]);
  expect(document.querySelector(".chat-picker")?.textContent).toBe("Mail");
});

it("asks a new chat started on a task on that task", async () => {
  await showChat({ agent: "mail", task: "t1" });
  await vi.waitFor(() => expect(document.querySelector(".chat-task-name")?.textContent).toBe("Triage, Mon 8:00"));
  const field = document.querySelector<HTMLTextAreaElement>("[aria-label='Your question']")!;
  await vi.waitFor(() => expect(field.disabled).toBe(false));
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    set.call(field, "Only the urgent ones");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector<HTMLButtonElement>("button[aria-label='Ask']")!.click());
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]).toMatchObject({ agent: "mail", question: "Only the urgent ones", task: "t1" });
});

it("lists a task's conversations at the top of each, the open one marked, so the list stays the same", () => {
  const row = (id: string, title: string, asked: number) =>
    ({ id, title, agent: "mail", asked, answered: asked, task: "t1", failed: false, state: "idle" }) as const;
  const chats = [row("3", "Send the declines", 3), row("1", "Run skill “Triage”", 1)];
  const onOpenChat = vi.fn();
  const top = (chat: string) =>
    act(() =>
      root.render(
        createElement(
          WorkspaceContext.Provider,
          { value: WORKSPACE },
          createElement(TaskTop, { ...TOP, chats, chat, onOpenChat }),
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
});

it("shows the first few of a long list at the top, the rest a click away, so the conversation keeps its room", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ agent: "mail", id: `i${i}`, title: `Reply ${i}`, task: "t1" }) as InboxItem);
  const row = (id: string) => ({ id, title: `Chat ${id}`, agent: "mail", asked: 1, answered: 1, task: "t1", failed: false, state: "idle" }) as const;
  const chats = ["6", "5", "4", "3", "2", "1"].map(row);
  const top = (chat: string, list: InboxItem[] = items) =>
    act(() =>
      root.render(
        createElement(
          WorkspaceContext.Provider,
          { value: WORKSPACE },
          createElement(TaskTop, { ...TOP, chats, chat, items: list }),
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
