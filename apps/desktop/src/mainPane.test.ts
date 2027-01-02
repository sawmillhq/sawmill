// @vitest-environment jsdom
// The whole window, walked through the places its main pane shows: a page,
// a project's page, the Inbox, the conversation filling it, a new tab; back
// and forward between them, and the switch between the two modes.
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.tsx";
import type { ProjectSummary, ChatSummary, PageSummary, TaskSummary, WorkspaceInfo } from "./api.ts";
import { Dialogs } from "./Dialogs.tsx";
import { chatPlace, developerMode, taskPage } from "./preferences.ts";
import { isMac } from "./shortcuts.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE = "/workspaces/team";
const HOME = "/workspaces/home";
const info = (path: string, name: string): WorkspaceInfo => ({
  path,
  name,
  icon: null,
  keep: "90d",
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
const page = (id: string, title: string, project?: string): PageSummary => ({
  id,
  title,
  parent: null,
  kind: project ? "skill" : "page",
  ...(project && { project }),
  database: null,
  position: null,
  icon: null,
});
const mail: ProjectSummary = { id: "mail", name: "Mail", description: "Answers the mail", icon: null, schedules: [] };
const chat = (id: string, title: string, asked: number): Partial<ChatSummary> => ({ id, title, asked, agent: null });
// Each workspace's pages, projects, chats and tasks: a page is only there in its own.
const WORKSPACES: Record<string, { name: string; pages: PageSummary[]; projects: ProjectSummary[]; chats: Partial<ChatSummary>[]; tasks?: TaskSummary[] }> = {
  [WORKSPACE]: { name: "Team", pages: [], projects: [mail], chats: [chat("t1", "Plan the week", 3), chat("t2", "Sort the mail", 2)] },
  [HOME]: { name: "Home", pages: [], projects: [], chats: [chat("h1", "Seeds to buy", 1)] },
};
/** Asked for a page in a workspace that doesn't have it, as when the window reads one in the wrong workspace. */
let missing: string[] = [];
/** What was asked of the backend about files, beyond reading them. */
let fileCalls: unknown[] = [];
/** The display options set, as [page, key, value]. */
let displays: unknown[][] = [];
/** Each workspace's Inbox items. */
let inbox: Record<string, unknown[]> = {};
/** The windows open, and what each shows. */
let windows: { label: string; workspace: string | null }[] = [];
/** The text of the pages that have another than "Some notes.", by id. */
let bodies: Record<string, string> = {};
/** The to-do items in `body`, counted as the Rust side does. */
const todos = (body: string) => ({ ticked: (body.match(/^\s*- \[x\] /gm) ?? []).length, total: (body.match(/^\s*- \[[ x]\] /gm) ?? []).length });

/** Give the window a width: with 1600 a page has room beside the main pane. */
const widen = (width: number) => {
  window.innerWidth = width;
  window.dispatchEvent(new Event("resize"));
};

let root: Root;
beforeEach(() => {
  localStorage.clear();
  // Kept in memory too: where an earlier test left the conversation.
  chatPlace.set("off");
  developerMode.set("off");
  taskPage.set("on");
  // Too narrow for a page beside the main pane, until a test widens it.
  widen(1024);
  missing = [];
  fileCalls = [];
  displays = [];
  windows = [{ label: "main", workspace: null }];
  inbox = {};
  bodies = {};
  WORKSPACES[WORKSPACE].pages = [page("notes", "Notes"), page("triage", "Triage", "mail")];
  WORKSPACES[HOME].pages = [page("garden", "Garden")];
  WORKSPACES[WORKSPACE].chats = [chat("t1", "Plan the week", 3), chat("t2", "Sort the mail", 2)];
  WORKSPACES[WORKSPACE].tasks = [];
  // Where the window was left: on the page, from before there were tabs.
  localStorage.setItem("sawmill.lastSpace", WORKSPACE);
  localStorage.setItem(`sawmill.lastPage.${WORKSPACE}`, "notes");
  mockWindows("main");
  mockIPC(
    (cmd, args) => {
      const { workspace = "", id = "" } = (args ?? {}) as { workspace?: string; id?: string };
      const lists = WORKSPACES[workspace];
      switch (cmd) {
        case "open_workspaces":
        case "list_workspaces":
          return Object.entries(WORKSPACES).map(([path, { name }]) => ({ path, name, missing: false, info: info(path, name), lastOpened: 0 }));
        case "list_pages":
          return lists.pages;
        case "read_page": {
          const found = lists.pages.find((p) => p.id === id);
          if (!found) {
            missing.push(`${id} in ${workspace}`);
            throw `page ${id} doesn't exist`;
          }
          return { id, title: found.title, body: bodies[id] ?? "Some notes.", conflicts: [], icon: null, display: {}, database: null, row: null, metaChanged: false };
        }
        case "write_page": {
          bodies[id] = (args as { body: string }).body;
          // A task is listed with its page's to-do items counted.
          const task = lists.tasks?.find((t) => t.id === id);
          if (task) task.todos = todos(bodies[id]);
          return { status: "written", conflicts: [] };
        }
        case "delete_page":
          lists.pages = lists.pages.filter((p) => p.id !== id);
          return null;
        case "create_page": {
          // Under a page of a project's, it is that project's too.
          const { parent } = args as { parent: string | null };
          const above = lists.pages.find((p) => p.id === parent);
          lists.pages = [...lists.pages, { ...page("made", "", above?.project), kind: "page", parent }];
          return "made";
        }
        case "project_list":
          return lists.projects;
        case "project_read":
          return { ...mail, notes: "" };
        case "project_files":
          return [
            { path: "scripts", folder: true, runtime: false, size: 0 },
            { path: "scripts/node_modules", folder: true, runtime: true, size: 0 },
            { path: "scripts/fetch.py", folder: false, runtime: false, size: 12 },
            { path: "project.json", folder: false, runtime: false, size: 40 },
            { path: "notes.md", folder: false, runtime: false, size: 30 },
          ];
        case "project_file":
          return { kind: "text", text: `# ${(args as { path: string }).path}\ndef hi():\n    pass\n` };
        case "plugin:dialog|save":
          return "/Downloads/copy.py";
        case "project_file_save":
        case "project_file_reveal": {
          const { path, dest } = args as { path: string; dest?: string };
          fileCalls.push([cmd, path, ...(dest ? [dest] : [])]);
          return null;
        }
        case "chat_list":
          // A new list each time, as the Rust side sends.
          return { chats: structuredClone(lists.chats), ai: "Claude Code" };
        case "chat_done": {
          const { chat: which, done } = args as { chat: string; done: boolean };
          lists.chats.find((c) => c.id === which)!.done = done ? 99 : null;
          return null;
        }
        case "task_list":
          // A new list each time, as the Rust side sends.
          return structuredClone(lists.tasks ?? []);
        case "task_start": {
          // A task for the skill, which is a page too.
          lists.pages = [...lists.pages, { ...page("run1", "Triage, Mon 8:00"), kind: "task" }];
          lists.tasks = [...(lists.tasks ?? []), { id: "run1", title: "Triage, Mon 8:00", made: 1, project: "mail", done: null, todos: { ticked: 0, total: 0 } }];
          return "run1";
        }
        case "chat_ask": {
          // Answered at once, and kept as the Rust side keeps a chat.
          const { chat: asked, agent, task, question } = args as { chat: string; agent: string | null; task: string | null; question: string };
          lists.chats.push({ id: asked, title: "Triage", asked: 9, agent, task });
          return { question, asked: 9, answer: "Done.", steps: [] };
        }
        case "task_finish":
        case "task_reopen": {
          const task = lists.tasks!.find((t) => t.id === (args as { task: string }).task)!;
          const finish = cmd === "task_finish";
          task.done = finish ? 9 : null;
          return null;
        }
        case "set_page_display": {
          const { key, value } = args as { key: string; value: string | null };
          displays.push([id, key, value]);
          return null;
        }
        case "chat_read":
          return [{ question: "Where are my notes?", asked: 1, answer: "In [Notes](../notes/page.md).", steps: [] }];
        case "inbox_list":
          return inbox[workspace] ?? [];
        case "backlinks":
        case "ai_providers":
          return [];
        // One window, which shows what it's asked to.
        case "window_list":
          return windows;
        case "window_show":
          windows = [{ label: "main", workspace: (args as { workspace: string }).workspace }];
          return true;
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
  // jsdom has no layout.
  Element.prototype.scrollIntoView = () => {};
  // Nor what's under the pointer, which the editor asks at a click.
  document.elementFromPoint = () => null;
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
      : main()?.querySelector(".project-page")
        ? "project"
        : main()?.textContent?.includes("Nothing in your Inbox") || main()?.querySelector(".inbox-list")
          ? "inbox"
          : main()?.querySelector(".ProseMirror")
            ? "page"
            : "nothing";
const start = async () => {
  await act(async () => root.render(createElement("div", null, createElement(App), createElement(Dialogs))));
  await showing("page", "Library");
};
/** The project's page, from its row in Work's sidebar: the switch only changes the sidebar while no tab shows Work. */
const projectRow = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(".projects .tree-row:not(.work-row) > button.row-button")].find((b) => b.textContent === name) ?? null;
const openProject = async () => {
  await click(button("Work"));
  await vi.waitFor(() => expect(projectRow("Mail")).not.toBeNull());
  await click(projectRow("Mail"));
};
/** The rows of work that isn't done, in Work's sidebar: the chats with Sawyer, then each project's. */
const ongoing = () => [...document.querySelectorAll<HTMLButtonElement>(".projects .work-row > button.row-button")];
const workRow = (title: string) => ongoing().find((b) => b.textContent === title) ?? null;
const openChat = async (title: string) => {
  await vi.waitFor(() => expect(workRow(title)).not.toBeNull());
  await click(workRow(title));
};
/** A row of "Done", which the row at the bottom of Work's sidebar opens. */
const doneRow = (title: string) => [...document.querySelectorAll<HTMLButtonElement>(".chat-list-open")].find((b) => b.textContent?.includes(title)) ?? null;
const showDone = () => click(document.querySelector<HTMLButtonElement>(".sidebar-done"));
/** The title of the tab that shows. */
const tabTitle = () => document.querySelector(".tab-strip [role='tab'][aria-selected='true']")?.textContent;
const showing = (what: string, inMode: string) =>
  vi.waitFor(() => {
    expect(shows()).toBe(what);
    expect(mode()).toBe(inMode);
  });

it("keeps the other mode's list out of reach while it's slid out of view", async () => {
  await start();
  const lists = () => [...document.querySelectorAll<HTMLElement>(".sidebar-mode")].map((list) => list.hasAttribute("inert"));
  expect(lists()).toEqual([true, false]);
  await click(button("Work"));
  expect(lists()).toEqual([false, true]);
});

it("goes back and forward between the places the main pane showed, each in its mode", async () => {
  await start();
  await openProject();
  await showing("project", "Work");
  await click(document.querySelector<HTMLButtonElement>("button[title='What your agents have for you']"));
  await showing("inbox", "Work");
  await click(button("New chat with Mail"));
  await showing("chat", "Work");

  await click(button("Back"));
  await showing("inbox", "Work");
  await click(button("Back"));
  await showing("project", "Work");
  await click(button("Back"));
  await showing("page", "Library");
  await click(button("Forward"));
  await showing("project", "Work");
});

it("names no workspace on a project's page or by the question: the window shows one", async () => {
  await start();
  await openProject();
  await showing("project", "Work");
  expect(main()?.textContent).not.toContain("Lives in");
  await click(button("New chat with Mail"));
  await showing("chat", "Work");
  // Its AI is known once the question can be written.
  await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>(".chat-main textarea")?.disabled).toBe(false));
  expect(document.querySelector(".chat-main")?.textContent).not.toContain("About:");
});

it("shows who the conversation is with at its top, with their icon", async () => {
  await start();
  await openProject();
  await showing("project", "Work");
  await click(button("New chat with Mail"));
  await showing("chat", "Work");
  const picker = () => document.querySelector(".chat-main .chat-picker");
  await vi.waitFor(() => expect(picker()?.querySelector(".chat-picker-name")?.textContent).toBe("Mail"));
  expect(picker()?.querySelector(".chat-picker-icon :is(svg, img)")).not.toBeNull();
});

it("switches to where the other mode was left, in its tab", async () => {
  await start();
  await click(button("New tab"));
  await showing("new tab", "Library");
  await openProject();
  await showing("project", "Work");

  await click(button("Library"));
  await showing("page", "Library");
  await click(button("Work"));
  await showing("project", "Work");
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
  await openChat("Plan the week");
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

it("opens chats from the sidebar, each a place to go back to", async () => {
  await start();
  await click(button("Work"));
  for (const title of ["Plan the week", "Sort the mail"]) {
    await openChat(title);
    await showing("chat", "Work");
    await vi.waitFor(() => expect(tabTitle()).toBe(title));
  }
  await click(button("Back"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(tabTitle()).toBe("Plan the week"));
  await click(button("Back"));
  await showing("page", "Library");
  // No page was read in a workspace it isn't in, and nothing went wrong.
  expect(missing).toEqual([]);
  expect(document.querySelector(".banner-error")).toBeNull();
});

it("shows one workspace, switches to another with its own tabs, and counts the other's Inbox on the switch", async () => {
  const treeRow = (title: string) => [...document.querySelectorAll(".tree-row")].some((row) => row.textContent?.includes(title));
  const switchTo = async (name: string) => {
    await click(document.querySelector<HTMLButtonElement>(".workspace-switch .section-toggle"));
    await click(button(name));
  };
  inbox[HOME] = [{ id: "1", agent: "mail", title: "Buy seeds?", summary: "", needs: "A yes or no", about: [], blocks: [], decision: null, changed: null, made: 1, updated: 1 }];
  await start();
  // Only Team's pages and conversations; Home's Inbox item counts on the switch.
  expect(treeRow("Notes")).toBe(true);
  expect(treeRow("Garden")).toBe(false);
  await vi.waitFor(() => expect(document.querySelector(".workspace-switch .sidebar-count")?.textContent).toBe("1"));
  await click(button("Work"));
  await vi.waitFor(() => expect(workRow("Plan the week")).not.toBeNull());
  expect(workRow("Seeds to buy")).toBeNull();
  await click(workRow("Plan the week"));
  await showing("chat", "Work");

  // Home opens in Work too, the mode the window was in: on its Inbox, as it has no tab of Work.
  await switchTo("Home, 1 in the Inbox");
  await vi.waitFor(() => expect(document.querySelector(".workspace-switch .section-name")?.textContent).toBe("Home"));
  await showing("inbox", "Work");
  await vi.waitFor(() => expect(workRow("Seeds to buy")).not.toBeNull());
  expect(workRow("Plan the week")).toBeNull();
  expect(document.querySelector(".workspace-switch .sidebar-count")).toBeNull();
  await click(button("Library"));
  await vi.waitFor(() => expect(treeRow("Garden")).toBe(true));
  expect(treeRow("Notes")).toBe(false);

  // Back in Team, in Library, where the window was: on the page open last. Its conversation is in its tab in Work.
  await switchTo("Team");
  await showing("page", "Library");
  await click(button("Work"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(tabTitle()).toBe("Plan the week"));
  expect(windows).toEqual([{ label: "main", workspace: WORKSPACE }]);
  expect(missing).toEqual([]);
  expect(document.querySelector(".banner-error")).toBeNull();
});

it("opens the tabs kept when each place said its workspace, as they were", async () => {
  const tab = (place: object) => ({ places: [place], at: 0 });
  localStorage.setItem(
    `sawmill.tabs.${WORKSPACE}`,
    JSON.stringify({
      at: 2,
      tabs: [
        tab({ kind: "page", space: WORKSPACE, page: "notes" }),
        tab({ kind: "agent", space: WORKSPACE, agent: "mail" }),
        tab({ kind: "chat", space: WORKSPACE, chat: "t1", agent: null }),
      ],
    }),
  );
  await act(async () => root.render(createElement("div", null, createElement(App), createElement(Dialogs))));
  await showing("chat", "Work");
  const tabs = () => [...document.querySelectorAll<HTMLElement>(".tab-strip [role='tab']")];
  await vi.waitFor(() => expect(tabs().map((t) => t.textContent)).toEqual(["Notes", "Mail", "Plan the week"]));
  await click(tabs()[0]);
  await showing("page", "Library");
  await click(tabs()[1]);
  await showing("project", "Work");
  expect(missing).toEqual([]);
  expect(document.querySelector(".banner-error")).toBeNull();
});

describe("moving the page to the Trash", () => {
  const trash = () =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", shiftKey: true, metaKey: isMac, ctrlKey: !isMac, bubbles: true }));
    });
  const tabCount = () => document.querySelectorAll(".tab-strip [role='tab']").length;

  it("closes its tab, and shows the tab beside it", async () => {
    await start();
    await click(button("New tab"));
    await openProject();
    await showing("project", "Work");
    await click(document.querySelectorAll<HTMLElement>(".tab-strip [role='tab']")[0]);
    await showing("page", "Library");
    expect(tabCount()).toBe(2);

    await trash();
    await showing("project", "Work");
    expect(tabCount()).toBe(1);
  });

  it("closes the last tab too, which leaves Library's empty pane", async () => {
    await start();
    await trash();
    await showing("nothing", "Library");
    expect(tabCount()).toBe(0);
  });

  it("leaves a skill's project in its tab", async () => {
    localStorage.setItem(`sawmill.lastPage.${WORKSPACE}`, "triage");
    await act(async () => root.render(createElement("div", null, createElement(App), createElement(Dialogs))));
    await showing("page", "Work");
    await trash();
    await showing("project", "Work");
    expect(tabCount()).toBe(1);
  });
});

it("opens a skill from its project's page, not the sidebar, and lists and makes the pages inside it there", async () => {
  WORKSPACES[WORKSPACE].pages = [...WORKSPACES[WORKSPACE].pages, { ...page("policy", "Policy", "mail"), kind: "page", parent: "triage" }];
  await start();
  await openProject();
  await showing("project", "Work");
  // The sidebar has the project, without its skills.
  expect(document.querySelector(".sidebar .projects")?.textContent).not.toContain("Triage");
  const skills = () => [...document.querySelectorAll<HTMLButtonElement>(".project-skill-open")];
  expect(skills().map((s) => s.textContent)).toEqual(["Triage"]);
  await click(skills()[0]);
  await showing("page", "Work");
  expect(tabTitle()).toBe("Triage");
  const inside = () => [...document.querySelectorAll(".row-pages .backlink")].map((b) => b.textContent);
  await vi.waitFor(() => expect(inside()).toEqual(["Policy"]));

  // From the skill's menu: a page under it, opened to be titled, which leads back by its trail.
  await click(button("More for “Triage”"));
  await click([...document.querySelectorAll<HTMLButtonElement>("[role='menuitem']")].find((b) => b.textContent === "New page inside") ?? null);
  await vi.waitFor(() => expect(tabTitle()).toBe("Untitled"));
  expect(mode()).toBe("Work");
  const trail = () => [...document.querySelectorAll(".breadcrumb .breadcrumb-title")].map((b) => b.textContent);
  await vi.waitFor(() => expect(trail()).toEqual(["Mail", "Triage", "Untitled"]));
});

it("shows a project's page in two tabs: its skills and notes first, its settings in the other", async () => {
  await start();
  await openProject();
  await showing("project", "Work");
  const tab = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(".project-tabs [role='tab']")].find((t) => t.textContent === name) ?? null;
  /** The headings of the tab that shows. */
  const headings = () => [...document.querySelectorAll(".project-tab-panel:not([hidden]) h2")].map((h) => h.textContent);
  expect(tab("Skills and notes")?.getAttribute("aria-selected")).toBe("true");
  expect(headings()).toEqual(["Skills", "Notes"]);

  await click(tab("Settings"));
  expect(tab("Settings")?.getAttribute("aria-selected")).toBe("true");
  expect(headings()).toEqual(["On this device", "Secrets"]);
  // What's typed in the notes stays while the settings show: their editor isn't taken away.
  expect(document.querySelector(".project-tab-panel[hidden] .ProseMirror")).not.toBeNull();

  // The arrows go from one tab to the other.
  await act(async () => void tab("Settings")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(headings()).toEqual(["Skills", "Notes"]);
  expect(document.activeElement).toBe(tab("Skills and notes"));
});

it("opens a project's files beside its page, and the developer panel, in developer mode only", async () => {
  const byText = (selector: string, text: string) =>
    [...document.querySelectorAll<HTMLButtonElement>(selector)].find((b) => b.textContent === text) ?? null;
  const rowNamed = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>(".file-row")].find((r) => r.querySelector(".file-row-name")?.textContent === name) ?? null;
  const pane = () => document.querySelector("aside.files-pane:not(.closing)");
  await start();
  await openProject();
  await showing("project", "Work");
  expect(byText(".project-page .button", " Files")).toBeNull();
  expect(button("Developer panel")).toBeNull();

  await act(async () => developerMode.set("on"));
  expect(button("Developer panel")).not.toBeNull();
  await click(byText(".project-page .button", " Files"));
  // The tree first, its folders closed.
  await vi.waitFor(() => expect(rowNamed("scripts")).not.toBeNull());
  expect(pane()).not.toBeNull();
  expect(rowNamed("fetch.py")).toBeNull();
  await click(button("Expand all folders"));
  expect(rowNamed("fetch.py")).not.toBeNull();
  // Installed packages are listed, not opened.
  expect(rowNamed("node_modules")?.disabled).toBe(true);

  // A search finds files by name, in their folders.
  await click(button("Collapse all folders"));
  const search = document.querySelector<HTMLInputElement>("input[aria-label='Search files']")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "FETCH");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect([...document.querySelectorAll(".file-row-name")].map((n) => n.textContent)).toEqual(["scripts", "fetch.py"]);

  // A file opens in the same pane, under breadcrumbs that lead back.
  await click(rowNamed("fetch.py"));
  await vi.waitFor(() => expect(document.querySelector(".file-text")?.textContent).toBe("# scripts/fetch.py\ndef hi():\n    pass\n"));
  // Highlighted as Python, in the code blocks' colours.
  expect(document.querySelector(".page-editor .file-text.page-highlighted .hljs-keyword")?.textContent).toBe("def");
  expect(document.querySelector(".page-highlighted .hljs-comment")?.textContent).toBe("# scripts/fetch.py");
  const crumbs = () => [...document.querySelectorAll(".files-pane .breadcrumb-item")].map((c) => c.textContent);
  expect(crumbs()).toEqual(["Mail", "scripts", "fetch.py"]);
  // Its bar saves a copy where it's asked to, and shows it in the file manager.
  await click(button("Save a copy"));
  await click(document.querySelector<HTMLButtonElement>(".files-pane button[aria-label^='Show in']"));
  await vi.waitFor(() =>
    expect(fileCalls).toEqual([
      ["project_file_save", "scripts/fetch.py", "/Downloads/copy.py"],
      ["project_file_reveal", "scripts/fetch.py"],
    ]),
  );
  // It fills the window, and goes back beside the page.
  await click(button("Fill the window"));
  expect(pane()?.classList.contains("files-wide")).toBe(true);
  await click(button("Back beside the page"));
  expect(pane()?.classList.contains("files-wide")).toBe(false);
  await click(byText(".files-pane .breadcrumb-item", "scripts"));
  expect(document.querySelector(".file-text")).toBeNull();
  expect(crumbs()).toEqual(["Mail"]);
  // Nothing to save while no file is open.
  expect(button("Save a copy")).toBeNull();

  // Esc in the search empties it, and only it.
  await act(async () => {
    const field = document.querySelector<HTMLInputElement>("input[aria-label='Search files']")!;
    field.focus();
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  expect(pane()).not.toBeNull();

  // Markdown shows as it reads, or as it's written.
  await click(rowNamed("notes.md"));
  await vi.waitFor(() => expect(document.querySelector(".file-markdown h1")?.textContent).toBe("notes.md"));
  await click(byText(".file-view-switch .segment", "Markdown"));
  expect(document.querySelector(".file-markdown")).toBeNull();
  expect(document.querySelector(".file-text")?.textContent).toContain("# notes.md");

  // Turned off, the files and the button go.
  await act(async () => developerMode.set("off"));
  expect(pane()).toBeNull();
  expect(byText(".project-page .button", " Files")).toBeNull();
});

/** A task with three conversations and three to-dos in its page, one ticked; and one without a conversation on this device. */
const addEpisode = () => {
  WORKSPACES[WORKSPACE].pages.push({ ...page("ep42", "Ep. 42"), kind: "task" }, { ...page("ep43", "Ep. 43"), kind: "task" });
  WORKSPACES[WORKSPACE].chats.push(
    { ...chat("c1", "Write the script", 5), agent: "mail", task: "ep42" },
    { ...chat("c2", "Check the hook", 4), agent: "mail", task: "ep42" },
    { ...chat("c3", "Try another hook", 3), agent: "mail", task: "ep42" },
  );
  WORKSPACES[WORKSPACE].tasks = [
    {
      id: "ep42",
      title: "Ep. 42",
      made: 1,
      project: "mail",
      done: null,
      todos: { ticked: 1, total: 3 },
    },
    { id: "ep43", title: "Ep. 43", made: 0, project: "mail", done: null, todos: { ticked: 0, total: 0 } },
  ];
};
const taskTop = (title = "Ep. 42") => document.querySelector(`[aria-label='Task “${title}”']`);
/** The task's tabs over the main pane: its chats, and "Page" while its page isn't beside them. */
const taskTabs = () => [...document.querySelectorAll<HTMLElement>(":is(.chat-main, .main) .task-tabs [role=tab]")];
const taskTab = (name: string) => taskTabs().find((t) => t.textContent?.trim() === name) ?? null;
/** The one of them that shows, as the tabs mark it. */
const marked = () => taskTabs().find((t) => t.getAttribute("aria-selected") === "true")?.textContent?.trim();
/** The name of the page in the side pane: a task's own is in the task's header, and hidden in the page. */
const besideName = () => sidePage()?.querySelector<HTMLInputElement>(".page-title")?.value;
const beside = () => document.querySelector("aside.chat:not([aria-hidden]):not(.chat-main)");
/** The page in the side pane, while it isn't sliding out. */
const sidePage = () => document.querySelector(".side-page:not(.closing)");
const inTop = (text: string) => [...taskTop()!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text) ?? null;

it("lists a task under its project as one row, and the chats with Sawyer over the projects, and opens the task on its newest conversation in the main pane, under its header, with its chats as tabs", async () => {
  addEpisode();
  await start();
  await click(button("Work"));
  await vi.waitFor(() => expect(ongoing().map((r) => r.textContent)).toEqual(["Plan the week", "Sort the mail", "Ep. 42", "Ep. 43"]));
  expect([...document.querySelectorAll(".projects ul[aria-label]")].map((list) => list.getAttribute("aria-label"))).toEqual(["Chats with Sawyer", "Mail's work"]);
  await click(workRow("Ep. 42"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(marked()).toBe("Write the script"));
  expect(tabTitle()).toBe("Ep. 42");
  expect(workRow("Ep. 42")!.getAttribute("aria-current")).toBe("page");
  expect(taskTop()?.querySelector(".task-progress")?.textContent).toBe("1 of 3");
  expect(taskTop()?.querySelector(".task-standing")?.textContent).toContain("Mail · Open");
  // Its chats, the oldest first, and its page: nothing is listed over the conversation.
  expect(taskTabs().map((t) => t.textContent?.trim())).toEqual(["Try another hook", "Check the hook", "Write the script", "Page"]);
  // The header is over the main pane, under the window's tabs. Its line says who the task is with, so the conversation has no bar of its own.
  expect(taskTop()?.parentElement?.className).toBe("main-top");
  expect(document.querySelector(".chat-main .chat-picker")).toBeNull();

  // Another of its conversations, in the same place; the task's header never goes away.
  await click(taskTab("Check the hook"));
  await vi.waitFor(() => expect(marked()).toBe("Check the hook"));
  await showing("chat", "Work");
  expect(taskTop()?.querySelector(".task-progress")?.textContent).toBe("1 of 3");

  // Each conversation is a place to go back to.
  await click(button("Back"));
  await vi.waitFor(() => expect(marked()).toBe("Write the script"));
  await click(button("Back"));
  await showing("page", "Library");
  expect(taskTop()).toBeNull();

  // One without a conversation here opens on its page, to write in, with "New chat" in its tabs.
  await click(workRow("Ep. 43"));
  await vi.waitFor(() => expect(taskTop("Ep. 43")).not.toBeNull());
  await vi.waitFor(() => expect(main()?.querySelector(".ProseMirror")?.getAttribute("contenteditable")).toBe("true"));
  // Its name is in the header, not over its text.
  expect(main()?.querySelector(".page")?.classList.contains("page-bare")).toBe(true);
  expect(marked()).toBe("Page");
  expect(workRow("Ep. 43")!.getAttribute("aria-current")).toBe("page");
  expect(beside()).toBeNull();
  expect(sidePage()).toBeNull();
  expect(button("Ask AI")).toBeNull();
  await click(document.querySelector<HTMLButtonElement>(".main .task-tab-new"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(marked()).toBe("New chat"));
  expect(taskTop("Ep. 43")).not.toBeNull();
});

it("shows a task's page beside its conversation by itself, under the task's header, follows the task in view, and stays away once it is put away", async () => {
  addEpisode();
  WORKSPACES[WORKSPACE].pages.push({ ...page("ep44", "Ep. 44"), kind: "task" });
  WORKSPACES[WORKSPACE].chats.push({ ...chat("c4", "Pick a title", 1), agent: "mail", task: "ep44" });
  WORKSPACES[WORKSPACE].tasks!.push({ id: "ep44", title: "Ep. 44", made: 0, project: "mail", done: null, todos: { ticked: 0, total: 0 } });
  widen(1600);
  await start();
  await click(button("Work"));
  await vi.waitFor(() => expect(workRow("Ep. 42")).not.toBeNull());
  await click(workRow("Ep. 42"));
  await vi.waitFor(() => expect(marked()).toBe("Write the script"));

  // Beside the conversation, which stays, without a click: its text to change, under "Page".
  await vi.waitFor(() => expect(sidePage()?.querySelector(".ProseMirror")?.getAttribute("contenteditable")).toBe("true"));
  expect(besideName()).toBe("Ep. 42");
  expect(sidePage()?.querySelector(".page")?.classList.contains("page-bare")).toBe(true);
  expect(sidePage()?.querySelector(".task-tabs [aria-selected=true]")?.textContent?.trim()).toBe("Page");
  await showing("chat", "Work");
  // The header is over both, and the chats' tabs have no "Page" of their own.
  expect(taskTop()?.parentElement?.className).toBe("main-top spans");
  expect(taskTab("Page")).toBeNull();

  // Another task: its own page is beside its conversation.
  await click(workRow("Ep. 44"));
  await vi.waitFor(() => expect(taskTop("Ep. 44")).not.toBeNull());
  await vi.waitFor(() => expect(besideName()).toBe("Ep. 44"));
  // A conversation of no task has no page: the task's leaves, and is back with a task.
  await click(workRow("Sort the mail"));
  await vi.waitFor(() => expect(tabTitle()).toBe("Sort the mail"));
  await vi.waitFor(() => expect(sidePage()).toBeNull());
  expect(taskTop("Ep. 44")).toBeNull();
  await click(workRow("Ep. 42"));
  await vi.waitFor(() => expect(besideName()).toBe("Ep. 42"));

  // "Fill the window" keeps a task's page in Work: it takes the conversation's place, under the task's header.
  await click(sidePage()!.querySelector<HTMLButtonElement>("button[aria-label='Fill the window']"));
  await vi.waitFor(() => expect(main()?.querySelector<HTMLInputElement>(".page-title")?.value).toBe("Ep. 42"));
  await vi.waitFor(() => expect(sidePage()).toBeNull());
  expect(taskTop()?.querySelector(".task-progress")?.textContent).toBe("1 of 3");
  expect(marked()).toBe("Page");
  // A chat's tab brings the conversation back, and the page is beside it again.
  await click(taskTab("Write the script"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(besideName()).toBe("Ep. 42"));

  // Put away, it stays away, for another task too, until "Page" brings it back.
  await click(sidePage()!.querySelector<HTMLButtonElement>("button[aria-label='Close the page']"));
  await vi.waitFor(() => expect(sidePage()).toBeNull());
  expect(taskTab("Page")).not.toBeNull();
  await click(workRow("Ep. 44"));
  await vi.waitFor(() => expect(taskTop("Ep. 44")).not.toBeNull());
  expect(sidePage()).toBeNull();
  await click(taskTab("Page"));
  await vi.waitFor(() => expect(besideName()).toBe("Ep. 44"));
  await showing("chat", "Work");
  await click(workRow("Ep. 42"));
  await vi.waitFor(() => expect(besideName()).toBe("Ep. 42"));
});

it("shows a started skill's conversation under its task's header, with the task's page beside it to write in", async () => {
  widen(1600);
  await start();
  await openProject();
  await showing("project", "Work");
  await click(button("Run Triage"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(taskTop("Triage, Mon 8:00")).not.toBeNull());
  // Its chat is the task's one tab.
  await vi.waitFor(() => expect(marked()).toBe("Triage"));
  await vi.waitFor(() => expect(besideName()).toBe("Triage, Mon 8:00"));
  await vi.waitFor(() => expect(sidePage()?.querySelector(".ProseMirror")?.getAttribute("contenteditable")).toBe("true"));
});

it("shows a task's page in its conversation's place where the window is too narrow for both", async () => {
  addEpisode();
  await start();
  await click(button("Work"));
  await openChat("Ep. 42");
  await vi.waitFor(() => expect(marked()).toBe("Write the script"));
  // No page slides over the conversation by itself.
  expect(sidePage()).toBeNull();
  await click(taskTab("Page"));
  await vi.waitFor(() => expect(main()?.querySelector<HTMLInputElement>(".page-title")?.value).toBe("Ep. 42"));
  expect(sidePage()).toBeNull();
  expect(marked()).toBe("Page");
  await click(taskTab("Check the hook"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(marked()).toBe("Check the hook"));
  expect(sidePage()).toBeNull();

  // Wide enough again, the page is beside the conversation; narrowed, it leaves.
  await act(async () => widen(1600));
  await vi.waitFor(() => expect(besideName()).toBe("Ep. 42"));
  await act(async () => widen(1024));
  await vi.waitFor(() => expect(sidePage()).toBeNull());
  expect(taskTab("Page")).not.toBeNull();
});

it("opens a chat of no task from under who it's with, in the main pane, with its row marked, and looking at it leaves it there", async () => {
  await start();
  await click(button("Work"));
  await vi.waitFor(() => expect(ongoing().map((r) => r.textContent)).toEqual(["Plan the week", "Sort the mail"]));
  await click(ongoing()[1]);
  await showing("chat", "Work");
  await vi.waitFor(() => expect(tabTitle()).toBe("Sort the mail"));
  expect(ongoing().map((r) => r.getAttribute("aria-current"))).toEqual([null, "page"]);
  expect(document.querySelector(".chat-task")).toBeNull();
  // Another one, and back in Library and Work again: both are where they were.
  await click(ongoing()[0]);
  await vi.waitFor(() => expect(tabTitle()).toBe("Plan the week"));
  expect(ongoing().map((r) => r.textContent)).toEqual(["Plan the week", "Sort the mail"]);
});

it("marks a chat as done from its title bar, which moves it to Done, until it's reopened", async () => {
  await start();
  await click(button("Work"));
  await openChat("Sort the mail");
  await showing("chat", "Work");
  const inBar = (text: string) => [...document.querySelectorAll<HTMLButtonElement>(".chat-main .titlebar button")].find((b) => b.textContent === text) ?? null;
  await vi.waitFor(() => expect(inBar("Mark as done")).not.toBeNull());
  await click(inBar("Mark as done"));
  // It leaves the sidebar's list, and stays open.
  await vi.waitFor(() => expect(ongoing().map((r) => r.textContent)).toEqual(["Plan the week"]));
  await showing("chat", "Work");
  expect(inBar("Reopen")).not.toBeNull();

  // It's under "Done", from which it opens and is reopened.
  await showDone();
  await vi.waitFor(() => expect(doneRow("Sort the mail")?.textContent).toContain("Sawyer · Done"));
  expect(doneRow("Plan the week")).toBeNull();
  expect(tabTitle()).toBe("Done");
  await click(button("Reopen “Sort the mail”"));
  await vi.waitFor(() => expect(ongoing().map((r) => r.textContent)).toEqual(["Plan the week", "Sort the mail"]));
  expect(document.querySelector(".main-scroll .empty")?.textContent).toContain("Nothing done yet");
});

it("finds a done task's chat in Done under its task's name, and opens that chat there", async () => {
  addEpisode();
  Object.assign(WORKSPACES[WORKSPACE].tasks![0], { done: 9 });
  WORKSPACES[WORKSPACE].chats[0].done = 7000;
  await start();
  await click(button("Work"));
  // What's done isn't under its project.
  await vi.waitFor(() => expect(ongoing().map((r) => r.textContent)).toEqual(["Sort the mail", "Ep. 43"]));
  await showDone();
  const titles = () => [...document.querySelectorAll(".chat-list-title")].map((t) => t.textContent);
  await vi.waitFor(() => expect(titles()).toEqual(["Ep. 42", "Plan the week"]));
  const search = document.querySelector<HTMLInputElement>(".all-work-search input")!;
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, text);
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await type("another");
  expect(titles()).toEqual(["Ep. 42 › Try another hook"]);
  // Not the task's newest chat, but the one that was found.
  await click(doneRow("Try another hook"));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(marked()).toBe("Try another hook"));
});

it("opens a task on its conversation as the app starts on it, also from a place kept when tasks had steps, with nothing in between to go back to", async () => {
  addEpisode();
  localStorage.setItem(`sawmill.tabs.${WORKSPACE}`, JSON.stringify({ at: 0, tabs: [{ places: [{ kind: "page", page: "notes" }, { kind: "page", page: "ep42", task: true, step: "hook" }], at: 1 }] }));
  await act(async () => root.render(createElement("div", null, createElement(App), createElement(Dialogs))));
  await showing("chat", "Work");
  await vi.waitFor(() => expect(marked()).toBe("Write the script"));
  await click(button("Back"));
  await showing("page", "Library");
});

it("marks a task as done, whatever is ticked in its page, which moves it from its project to Done, until it's reopened", async () => {
  addEpisode();
  await start();
  await click(button("Work"));
  await openChat("Ep. 42");
  await vi.waitFor(() => expect(taskTop()).not.toBeNull());

  // Nothing open in it: no question.
  await click(inTop("Mark as done"));
  await vi.waitFor(() => expect(inTop("Reopen")).not.toBeNull());
  await vi.waitFor(() => expect(workRow("Ep. 42")).toBeNull());
  // Done ticks nothing: its page is as it was.
  expect(taskTop()?.querySelector(".task-standing")?.textContent).toContain("Mail · Done");
  expect(taskTop()?.querySelector(".task-progress")?.textContent).toBe("1 of 3");

  // It's under "Done", from which it opens where it was.
  await showDone();
  await vi.waitFor(() => expect(doneRow("Ep. 42")?.textContent).toContain("Mail · Done"));
  await click(doneRow("Ep. 42"));
  await showing("chat", "Work");

  await vi.waitFor(() => expect(inTop("Reopen")).not.toBeNull());
  await click(inTop("Reopen"));
  await vi.waitFor(() => expect(inTop("Mark as done")).not.toBeNull());
  expect(workRow("Ep. 42")).not.toBeNull();
});

it("locks a page from its menu, so it's shown and not edited, until it's unlocked", async () => {
  await start();
  const title = () => main()!.querySelector<HTMLInputElement>("input[aria-label='Page title']")!;
  const editable = () => main()!.querySelector(".ProseMirror")!.getAttribute("contenteditable");
  await vi.waitFor(() => expect(editable()).toBe("true"));
  expect(title().readOnly).toBe(false);

  await click(document.querySelector<HTMLButtonElement>(".titlebar button[aria-label='More for “Notes”']"));
  const menuItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((b) => b.textContent === label) ?? null;
  await click(menuItem("Lock page"));
  await vi.waitFor(() => expect(editable()).toBe("false"));
  expect(title().readOnly).toBe(true);
  expect(displays).toEqual([["notes", "locked", "on"]]);
  // Its menu offers to unlock it, and no renaming meanwhile.
  await click(document.querySelector<HTMLButtonElement>(".titlebar button[aria-label='More for “Notes”']"));
  expect(menuItem("Rename")).toBeNull();
  expect(menuItem("Unlock page")).not.toBeNull();
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

  // "Locked" in the title bar unlocks it.
  await click(document.querySelector<HTMLButtonElement>(".titlebar-locked"));
  await vi.waitFor(() => expect(editable()).toBe("true"));
  expect(title().readOnly).toBe(false);
  expect(displays).toEqual([["notes", "locked", "on"], ["notes", "locked", null]]);
  expect(document.querySelector(".titlebar-locked")).toBeNull();
});

it("counts a task's to-dos again when one is ticked in its page, and leaves the task open with all of them ticked", async () => {
  bodies.ep44 = "- [x] Script\n- [ ] Record\n  - [ ] Set up the light\n\nThe hook comes first.\n";
  WORKSPACES[WORKSPACE].pages.push({ ...page("ep44", "Ep. 44"), kind: "task" });
  WORKSPACES[WORKSPACE].chats.push({ ...chat("c4", "Pick a title", 1), agent: "mail", task: "ep44" });
  WORKSPACES[WORKSPACE].tasks = [{ id: "ep44", title: "Ep. 44", made: 0, project: "mail", done: null, todos: todos(bodies.ep44) }];
  widen(1600);
  await start();
  await click(button("Work"));
  await vi.waitFor(() => expect(workRow("Ep. 44")).not.toBeNull());
  await click(workRow("Ep. 44"));
  const progress = () => taskTop("Ep. 44")?.querySelector(".task-progress")?.textContent;
  await vi.waitFor(() => expect(progress()).toBe("1 of 3"));

  // Its page beside the conversation: a click left of an item ticks it, as in any page.
  const items = () => [...(sidePage()?.querySelectorAll<HTMLElement>("li[data-item-type='task']") ?? [])];
  await vi.waitFor(() => expect(items().map((item) => item.dataset.checked)).toEqual(["true", "false", "false"]));
  // Once the page has saved, the backend says files changed (its watcher sees the write), and the tasks are listed again.
  const tick = async (item: HTMLElement, text: string) => {
    await act(async () => void item.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: -5 })));
    await vi.waitFor(() => expect(bodies.ep44).toContain(text), { timeout: 3000 });
    await act(() => emit("workspace-changed", WORKSPACE));
  };
  await tick(items()[2], "- [x] Set up the light");
  // Without anyone setting it.
  await vi.waitFor(() => expect(progress()).toBe("2 of 3"));

  // The last tick ends nothing: the task is as open as it was.
  await tick(items()[1], "- [x] Record");
  await vi.waitFor(() => expect(progress()).toBe("3 of 3"));
  expect(taskTop("Ep. 44")?.textContent).toContain("Mark as done");
  expect(WORKSPACES[WORKSPACE].tasks![0].done).toBeNull();
});
