// @vitest-environment jsdom
// "Run" on a skill: the sidebar's skill rows have it, and the chat it opens
// asks the agent to do the skill at once, on the step of its task.
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentList } from "./AgentList.tsx";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { ChatPanel } from "./ChatPanel.tsx";
import { runQuestion } from "./schedules.ts";
import { SpaceContext } from "./space.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SPACE = "/spaces/team";
const agent: AgentSummary = { id: "mail", name: "Mail", description: "", icon: null, schedules: [] };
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
        spaces: [{ path: SPACE, name: "Team" } as WorkspaceInfo],
        agents: { [SPACE]: [agent] },
        pages: { [SPACE]: [triage, policy] },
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
  expect(onRun).toHaveBeenCalledWith(SPACE, "mail", triage);
});

/** What was asked of the AI, as the backend got it. */
let asked: Record<string, unknown>[] = [];
const TASK = {
  id: "t1",
  title: "Triage, Mon 8:00",
  made: 1,
  done: null,
  steps: [{ id: "s1", title: "Triage", agent: "mail", skill: "triage", done: null, result: null, skipped: null }],
};

/** The conversation beside the skill's page, starting with `startWith`. */
async function showChat(startWith: Parameters<typeof ChatPanel>[0]["startWith"], onOpenTask = (_task: string) => {}) {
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
        SpaceContext.Provider,
        { value: SPACE },
        createElement(ChatPanel, {
          hidden: false,
          opened: 1,
          place: "side",
          onFill: noop,
          width: 400,
          onResize: noop,
          pages: [triage, policy],
          page: "triage",
          spaceName: "Team",
          aiVersion: 0,
          onBeforeAsk: async () => {},
          onOpenLink: noop,
          onOpenPage: noop,
          onOpenAgent: noop,
          elsewhere: [],
          onChatIn: noop,
          onConnect: noop,
          onClose: noop,
          startWith,
          onStarted: noop,
          onShowing: noop,
          tasks: [TASK],
          onTaskDone: noop,
          onOpenTask,
        }),
      ),
    ),
  );
}

it("asks the agent to do the skill in a new chat on its task's step, beside the open page", async () => {
  const question = runQuestion(triage.title);
  await showChat({ agent: "mail", ask: question, task: { task: "t1", step: "s1" } });
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]).toMatchObject({ workspace: SPACE, agent: "mail", question, page: "triage", task: { task: "t1", step: "s1" } });
  // The conversation says which task it works on; while it answers, it can't be marked done.
  expect(document.querySelector(".chat-task-title")?.textContent).toBe("Triage, Mon 8:00");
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
