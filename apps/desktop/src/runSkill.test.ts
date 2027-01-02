// @vitest-environment jsdom
// "Run" on a skill: a favorite skill's row has it (and its row on its
// project's page, projectSkills.test.ts), and the chat it opens asks its agent
// to do the skill at once, on its task.
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectSummary, PageSummary, TaskSummary } from "./api.ts";
import { ChatPanel } from "./ChatPanel.tsx";
import { Favorites } from "./Favorites.tsx";
import { runQuestion } from "./schedules.ts";
import { WorkspaceContext } from "./workspace.ts";
import { TaskTabs } from "./TaskTabs.tsx";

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
  todos: { ticked: 1, total: 2 },
};

const TABS = { chats: [], chat: null, own: false, pageBeside: false, onOpenChat: () => {}, onNewChat: () => {}, onPage: () => {} };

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
          taskTabs: (on: string) => (on === task.id ? createElement(TaskTabs, TABS) : null),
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
  // The conversation has its task's tabs, this new chat among them, under who it's with.
  expect([...document.querySelectorAll(".task-tabs [role=tab]")].map((t) => t.textContent?.trim())).toEqual(["New chat", "Page"]);
  expect(document.querySelector(".chat-picker")?.textContent).toBe("Mail");
});

it("asks a new chat started on a task on that task", async () => {
  await showChat({ agent: "mail", task: "t1" });
  await vi.waitFor(() => expect(document.querySelector(".task-tabs")).not.toBeNull());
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
