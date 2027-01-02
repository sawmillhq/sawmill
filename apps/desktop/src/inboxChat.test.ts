// @vitest-environment jsdom
// An Inbox item's answer in the person's own words, typed on its card, and
// the conversation about it, in the item opened: what's written there goes
// to its agent on the item's task, and the answer shows in the item.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, createElement, useState } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectSummary, InboxItem } from "./api.ts";
import { type ItemAnswer, type ItemRef, inboxLayout } from "./inbox.ts";
import { InboxView } from "./InboxView.tsx";
import { WorkspaceContext } from "./workspace.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mail: ProjectSummary = { id: "mail", name: "Mail", description: "", icon: null, schedules: [] };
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
const ITEMS = [item("reply", "Reply to the landlord", { task: "t1" }), item("invoice", "Pay the invoice", { made: 2, updated: 2 })];

/** What was asked of the agent. */
let asked: Record<string, unknown>[] = [];
/** The answers sent. */
let answered: ItemAnswer[] = [];
/** The items skipped. */
let skipped: string[] = [];
let root: Root;
beforeEach(() => {
  localStorage.clear();
  inboxLayout.set("list");
  asked = [];
  answered = [];
  skipped = [];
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
      projects: [mail],
      pages: [],
      device: "d1",
      open,
      onOpen: setOpen,
      onDone: () => {},
      onSkip: (item: InboxItem) => void skipped.push(item.id),
      onAnswer: (given: ItemAnswer[]) => void answered.push(...given),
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

/** Type `text` in a text box. */
const type = (into: HTMLTextAreaElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(into, text);
    into.dispatchEvent(new Event("input", { bubbles: true }));
  });

it("answers on the card in the person's own words, in place of the one option", async () => {
  await act(async () => root.render(createElement(Inbox)));
  const card = document.querySelector(".inbox-card")!;
  const other = card.querySelector<HTMLTextAreaElement>(".inbox-other textarea")!;
  const button = () => card.querySelector<HTMLButtonElement>(".inbox-actions button")!;
  const enter = (shiftKey = false) =>
    act(async () => void other.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey, bubbles: true, cancelable: true })));
  expect(button().textContent).toBe("Send");
  // Enter in the empty box doesn't agree to the option.
  await enter();
  expect(answered).toEqual([]);

  await type(other, "Say Friday instead\nand keep it short");
  expect(button().textContent).toBe("Send your answer");
  await enter(true);
  expect(answered).toEqual([]);
  await enter();
  expect(answered).toMatchObject([{ id: "reply", options: [], other: "Say Friday instead\nand keep it short" }]);

  await type(other, "");
  await act(async () => button().click());
  expect(answered[1]).toMatchObject({ id: "reply", options: ["Send"] });
  expect(answered[1].other).toBeUndefined();
});

it("skips an item from its card, from the item opened and with S, and answers nothing", async () => {
  await act(async () => root.render(createElement(Inbox)));
  const skip = () => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === "Skip");
  expect(skip()).toHaveLength(2);
  await act(async () => skip()[1].click());
  expect(skipped).toEqual(["invoice"]);

  const press = (key: string) => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key })));
  await press("j");
  await press("s");
  expect(skipped).toEqual(["invoice", "reply"]);

  // Opened, it's in one place, and "Done" isn't there for what asks something.
  await press("o");
  expect(skip()).toHaveLength(1);
  expect([...document.querySelectorAll("button")].map((b) => b.textContent?.trim())).not.toContain("Done");
  await act(async () => skip()[0].click());
  expect(skipped).toEqual(["invoice", "reply", "reply"]);
  expect(answered).toEqual([]);
});

it("holds the conversation about an item in the item opened", async () => {
  await act(async () => root.render(createElement(Inbox)));
  expect(document.querySelectorAll(".inbox-list .inbox-card")).toHaveLength(2);
  expect(box()).toBeNull();

  await act(async () => document.querySelector<HTMLButtonElement>(".inbox-card .inbox-row")!.click());
  expect(document.querySelector(".inbox-list")).toBeNull();
  expect(document.querySelector(".page-title")?.textContent).toBe("Reply to the landlord");

  // What's written goes to its agent, about the item and on its task; the answer shows in the item.
  await type(box()!, "Say Friday instead");
  await act(async () => box()!.form!.requestSubmit());
  await vi.waitFor(() => expect(document.querySelector(".inbox-talk .chat-answer")?.textContent).toContain("Friday it is."));
  expect(asked).toEqual([
    expect.objectContaining({ agent: "mail", question: "Say Friday instead", item: "reply", task: "t1" }),
  ]);
  expect(document.querySelector(".inbox-talk .chat-question")?.textContent).toBe("Say Friday instead");

  // Esc: the list again.
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(document.querySelectorAll(".inbox-list .inbox-card")).toHaveLength(2);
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
