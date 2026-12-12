// @vitest-environment jsdom
// The whole window, walked through the places its main pane shows: a page,
// an agent's page, the Inbox, the conversation filling it, a new tab; back
// and forward between them, and the switch between the two modes.
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.tsx";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { Dialogs } from "./Dialogs.tsx";
import { chatPlace } from "./preferences.ts";
import { isMac } from "./shortcuts.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SPACE = "/spaces/team";
const HOME = "/spaces/home";
const info = (path: string, name: string): WorkspaceInfo => ({
  path,
  name,
  icon: null,
  device: "Laptop",
  deviceId: "d1",
  person: null,
  personId: null,
  favorites: [],
  remote: null,
  keptIn: null,
  insideCloud: null,
  movedTo: null,
});
const page = (id: string, title: string, agent?: string): PageSummary => ({
  id,
  title,
  parent: null,
  kind: agent ? "skill" : "page",
  ...(agent && { agent }),
  database: null,
  position: null,
  icon: null,
});
const mail: AgentSummary = { id: "mail", name: "Mail", description: "Answers the mail", icon: null, schedules: [] };
const chat = (id: string, title: string, asked: number) => ({ id, title, asked, agent: null });
// Each space's pages, agents and chats: a page is only there in its own.
const SPACES: Record<string, { name: string; pages: PageSummary[]; agents: AgentSummary[]; chats: ReturnType<typeof chat>[] }> = {
  [SPACE]: { name: "Team", pages: [], agents: [mail], chats: [chat("t1", "Plan the week", 3), chat("t2", "Sort the mail", 2)] },
  [HOME]: { name: "Home", pages: [], agents: [], chats: [chat("h1", "Seeds to buy", 1)] },
};
/** Asked for a page in a space that doesn't have it, as when the window reads one in the wrong space. */
let missing: string[] = [];

let root: Root;
beforeEach(() => {
  localStorage.clear();
  // Kept in memory too: where an earlier test left the conversation.
  chatPlace.set("off");
  missing = [];
  SPACES[SPACE].pages = [page("notes", "Notes"), page("triage", "Triage", "mail")];
  SPACES[HOME].pages = [page("garden", "Garden")];
  // Where the window was left: on the page, from before there were tabs.
  localStorage.setItem("sawmill.lastSpace", SPACE);
  localStorage.setItem(`sawmill.lastPage.${SPACE}`, "notes");
  mockWindows("main");
  mockIPC(
    (cmd, args) => {
      const { workspace = "", id = "" } = (args ?? {}) as { workspace?: string; id?: string };
      const space = SPACES[workspace];
      switch (cmd) {
        case "open_workspaces":
        case "list_workspaces":
          return Object.entries(SPACES).map(([path, { name }]) => ({ path, name, missing: false, info: info(path, name), lastOpened: 0 }));
        case "list_pages":
          return space.pages;
        case "read_page": {
          const found = space.pages.find((p) => p.id === id);
          if (!found) {
            missing.push(`${id} in ${workspace}`);
            throw `page ${id} doesn't exist`;
          }
          return { id, title: found.title, body: "Some notes.", conflicts: [], icon: null, display: {}, database: null, row: null, metaChanged: false };
        }
        case "delete_page":
          space.pages = space.pages.filter((p) => p.id !== id);
          return null;
        case "agent_list":
          return space.agents;
        case "agent_read":
          return { ...mail, notes: "" };
        case "chat_list":
          return { chats: space.chats, ai: "Claude Code" };
        case "chat_read":
          return [{ question: "Where are my notes?", asked: 1, answer: "In [Notes](../notes/page.md).", steps: [] }];
        case "inbox_list":
        case "backlinks":
        case "ai_providers":
          return [];
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
  // jsdom has no layout.
  Element.prototype.scrollIntoView = () => {};
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  // The window stops listening for events a moment after it goes.
  await new Promise((done) => setTimeout(done));
  clearMocks();
});

const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label='${label}']`);
const click = async (target: HTMLElement | null) => {
  expect(target).not.toBeNull();
  await act(async () => target!.click());
};
const mode = () => document.querySelector(".mode-switch [aria-checked='true']")?.textContent;
const main = () => document.querySelector(".main-scroll");
/** What the main pane shows, in a word. */
const shows = () =>
  document.querySelector(".chat-main") && !main()
    ? "chat"
    : main()?.querySelector(".new-tab")
      ? "new tab"
      : main()?.querySelector(".agent-page-home")
        ? "agent"
        : main()?.textContent?.includes("Nothing in your Inbox")
          ? "inbox"
          : main()?.querySelector(".ProseMirror")
            ? "page"
            : "nothing";
const start = async () => {
  await act(async () => root.render(createElement("div", null, createElement(App), createElement(Dialogs))));
  await showing("page", "Library");
};
/** The agent's page, from its row in Work's sidebar: the switch only changes the sidebar while no tab shows Work. */
const openAgent = async () => {
  await click(button("Work"));
  await vi.waitFor(() => expect(document.querySelector(".agents button.row-button")).not.toBeNull());
  await click(document.querySelector<HTMLButtonElement>(".agents button.row-button"));
};
const showing = (what: string, inMode: string) =>
  vi.waitFor(() => {
    expect(shows()).toBe(what);
    expect(mode()).toBe(inMode);
  });

it("goes back and forward between the places the main pane showed, each in its mode", async () => {
  await start();
  await openAgent();
  await showing("agent", "Work");
  await click(document.querySelector<HTMLButtonElement>("button[title='What your agents have for you']"));
  await showing("inbox", "Work");
  await click(button("New chat with Mail"));
  await showing("chat", "Work");

  await click(button("Back"));
  await showing("inbox", "Work");
  await click(button("Back"));
  await showing("agent", "Work");
  await click(button("Back"));
  await showing("page", "Library");
  await click(button("Forward"));
  await showing("agent", "Work");
});

it("switches to where the other mode was left, in its tab", async () => {
  await start();
  await click(button("New tab"));
  await showing("new tab", "Library");
  await openAgent();
  await showing("agent", "Work");

  await click(button("Library"));
  await showing("page", "Library");
  await click(button("Work"));
  await showing("agent", "Work");
});

it("moves the conversation from beside the page to filling the window, and away", async () => {
  /** Where the conversation is in sight: filling the main pane, beside it, or nowhere. */
  const chatAt = () => {
    const chat = document.querySelector("aside.chat:not([aria-hidden])");
    return !chat ? "off" : chat.classList.contains("chat-main") ? "main" : "side";
  };
  await start();
  await click(button("Ask AI"));
  await vi.waitFor(() => expect(chatAt()).toBe("side"));
  await showing("page", "Library");

  await click(button("Fill the window"));
  await vi.waitFor(() => expect(chatAt()).toBe("main"));
  await showing("chat", "Work");

  // Back leads to the page alone: what was beside it isn't part of the history.
  await click(button("Back"));
  await showing("page", "Library");
  await vi.waitFor(() => expect(chatAt()).toBe("off"));
  await click(button("Ask AI"));
  await vi.waitFor(() => expect(chatAt()).toBe("side"));
  await click(button("Close the chat"));
  await vi.waitFor(() => expect(chatAt()).toBe("off"));
  await showing("page", "Library");
});

it("fills the window with a page opened beside the conversation, without the conversation", async () => {
  await start();
  await click(button("Work"));
  await click(document.querySelector<HTMLButtonElement>(".activity button[aria-label^='Plan the week']"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(document.querySelector(".chat-main a[href='../notes/page.md']")).not.toBeNull());
  await click(document.querySelector<HTMLElement>(".chat-main a[href='../notes/page.md']"));
  await vi.waitFor(() => expect(document.querySelector(".side-page .ProseMirror")).not.toBeNull());

  await click(document.querySelector<HTMLButtonElement>(".side-page button[aria-label='Fill the window']"));
  await showing("page", "Library");
  await vi.waitFor(() => expect(document.querySelector("aside.chat:not([aria-hidden])")).toBeNull());
  await click(button("Back"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(document.querySelector(".side-page .ProseMirror")).not.toBeNull());

  // The chat puts the keyboard in its question box as it shows again; Esc there still closes the page beside it.
  await vi.waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Your question"));
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await vi.waitFor(() => expect(document.querySelector(".side-page")).toBeNull());
});

it("opens chats of either space from Activity, each a place to go back to", async () => {
  /** The chat Activity marks as the one filling the window. */
  const openChat = () => document.querySelector(".activity [aria-current='page']")?.getAttribute("aria-label");
  const activityRow = (title: string) => document.querySelector<HTMLButtonElement>(`.activity button[aria-label^='${title}']`);
  await start();
  await click(button("Work"));
  for (const title of ["Seeds to buy", "Plan the week", "Sort the mail"]) {
    await click(activityRow(title));
    await showing("chat", "Work");
    await vi.waitFor(() => expect(openChat()).toBe(title));
  }
  for (const title of ["Plan the week", "Seeds to buy"]) {
    await click(button("Back"));
    await showing("chat", "Work");
    await vi.waitFor(() => expect(openChat()).toBe(title));
  }
  await click(button("Back"));
  await showing("page", "Library");
  await click(button("Forward"));
  await vi.waitFor(() => expect(openChat()).toBe("Seeds to buy"));
  // No page was read in a space it isn't in, and nothing went wrong.
  expect(missing).toEqual([]);
  expect(document.querySelector(".banner-error")).toBeNull();
});

describe("moving the page to the Trash", () => {
  const trash = () =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", shiftKey: true, metaKey: isMac, ctrlKey: !isMac, bubbles: true }));
    });
  const tabCount = () => document.querySelectorAll("[role='tab']").length;

  it("closes its tab, and shows the tab beside it", async () => {
    await start();
    await click(button("New tab"));
    await openAgent();
    await showing("agent", "Work");
    await click(document.querySelectorAll<HTMLElement>("[role='tab']")[0]);
    await showing("page", "Library");
    expect(tabCount()).toBe(2);

    await trash();
    await showing("agent", "Work");
    expect(tabCount()).toBe(1);
  });

  it("closes the last tab too, which leaves Library's empty pane", async () => {
    await start();
    await trash();
    await showing("nothing", "Library");
    expect(tabCount()).toBe(0);
  });

  it("leaves a skill's agent in its tab", async () => {
    localStorage.setItem(`sawmill.lastPage.${SPACE}`, "triage");
    await act(async () => root.render(createElement("div", null, createElement(App), createElement(Dialogs))));
    await showing("page", "Work");
    await trash();
    await showing("agent", "Work");
    expect(tabCount()).toBe(1);
  });
});
