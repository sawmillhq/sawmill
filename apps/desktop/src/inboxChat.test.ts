// @vitest-environment jsdom
// The conversation about an Inbox item, in the item: "Chat" on a card shows
// the item alone with its message box, what's written there goes to its
// agent on the item's task, the answer shows in the item, and the list
// comes back as the person had it.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, createElement, useState } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentSummary, InboxItem } from "./api.ts";
import { type ItemRef, inboxLayout } from "./inbox.ts";
import { InboxView } from "./InboxView.tsx";
import { WorkspaceContext } from "./workspace.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mail: AgentSummary = { id: "mail", name: "Mail", description: "", icon: null, schedules: [], keep: "90d" };
const item = (id: string, title: string, more: Partial<InboxItem> = {}): InboxItem => ({
  id,
  agent: "mail",
  title,
  summary: "",
  needs: "",
  about: [],
  blocks: [],
  decision: { question: "Send it?", options: [{ label: "Send", recommended: true }] },
  changed: null,
  made: 1,
  updated: 1,
  ...more,
});
const ITEMS = [item("reply", "Reply to the landlord", { task: "t1", step: "s1" }), item("invoice", "Pay the invoice", { made: 2, updated: 2 })];

/** What was asked of the agent. */
let asked: Record<string, unknown>[] = [];
let root: Root;
beforeEach(() => {
  localStorage.clear();
  inboxLayout.set("list");
  asked = [];
  mockIPC((cmd, args) => {
    if (cmd === "chat_ask") {
      const { onProgress: _, workspace: __, ...rest } = args as Record<string, unknown>;
      asked.push(rest);
      return { question: rest.question, asked: 5, answer: "Friday it is.", steps: [] };
    }
    if (cmd === "chat_name") return "Landlord";
    return null;
  });
  Element.prototype.scrollIntoView = () => {};
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  clearMocks();
});

/** The Inbox as the window holds it: which item is open is the window's. */
function Inbox() {
  const [open, setOpen] = useState<ItemRef | null>(null);
  return createElement(
    WorkspaceContext.Provider,
    { value: "/ws" },
    createElement(InboxView, {
      items: ITEMS,
      agents: [mail],
      pages: [],
      open,
      onOpen: setOpen,
      onDone: () => {},
      onAnswer: () => {},
      chatOf: () => null,
      onOpenChat: () => {},
      onBeforeAsk: async () => {},
      onOpenPage: () => {},
      onOpenLink: () => {},
      tasks: [],
      rows: [],
      onOpenTask: () => {},
    }),
  );
}

const box = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label='Write to Mail']");
const steps = () => document.querySelector(".inbox-steps")?.textContent;

it("chats about an item in the item, shown one at a time until the list is back", async () => {
  await act(async () => root.render(createElement(Inbox)));
  expect(document.querySelectorAll(".inbox-list .inbox-card")).toHaveLength(2);
  expect(box()).toBeNull();

  // "Chat" on the first card: that item alone, with the keyboard in its message box.
  const chat = document.querySelector<HTMLButtonElement>(".inbox-card .inbox-chat");
  await act(async () => chat!.click());
  expect(document.querySelector(".inbox-list")).toBeNull();
  expect(document.querySelector(".page-title")?.textContent).toBe("Reply to the landlord");
  expect(steps()).toBe("1 of 2");
  expect(document.activeElement).toBe(box());

  // What's written goes to its agent, about the item and on its task; the answer shows in the item.
  const write = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    write.call(box(), "Say Friday instead");
    box()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => box()!.form!.requestSubmit());
  await vi.waitFor(() => expect(document.querySelector(".inbox-talk .chat-answer")?.textContent).toContain("Friday it is."));
  expect(asked).toEqual([
    expect.objectContaining({ agent: "mail", question: "Say Friday instead", item: "reply", task: { task: "t1", step: "s1" } }),
  ]);
  expect(document.querySelector(".inbox-talk .chat-question")?.textContent).toBe("Say Friday instead");

  // Away from the box, the arrows walk the items, and the next one's box leaves the keyboard where it was.
  box()!.blur();
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })));
  expect(steps()).toBe("2 of 2");
  expect(document.activeElement).not.toBe(box());
  // Esc: the list, as the person had it.
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(document.querySelectorAll(".inbox-list .inbox-card")).toHaveLength(2);
  expect(inboxLayout.get()).toBe("list");
});

it("keeps one at a time when that's how the person has it, and steps to the next item's own conversation", async () => {
  inboxLayout.set("one");
  await act(async () => root.render(createElement(Inbox)));
  expect(steps()).toBe("1 of 2");
  expect(box()).not.toBeNull();
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })));
  expect(steps()).toBe("2 of 2");
  expect(box()?.value).toBe("");
  // Esc doesn't leave a layout the person chose.
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(steps()).toBe("2 of 2");
});
