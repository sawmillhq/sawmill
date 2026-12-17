import { beforeEach, expect, test, vi } from "vitest";

const calls: string[] = [];
const page = {
  renamePage: vi.fn(async (id: string, title: string) => void calls.push(`rename ${id} ${title}`)),
  duplicatePage: vi.fn(async (id: string) => (calls.push(`duplicate ${id}`), "copy")),
  deletePage: vi.fn(async (id: string) => void calls.push(`delete ${id}`)),
  movePage: vi.fn(async (id: string) => void calls.push(`move ${id}`)),
};
vi.mock("./api.ts", () => ({
  api: {},
  workspaceApi: () => page,
  failed: (what: string) => `Couldn't ${what}`,
}));
vi.mock("./Dialogs.tsx", () => ({ message: vi.fn() }));

const { workspaceActions } = await import("./workspaceActions.ts");

/** The page actions of workspace "/s", with the open page being "open". */
const actions = () =>
  workspaceActions("/s", {
    flush: async () => void calls.push("flush"),
    reload: async () => (calls.push("reload"), []),
    refresh: async () => [],
    updateInfo: () => {},
    setError: (message) => void (message && calls.push(message)),
    show: (id) => void calls.push(`show ${id}`),
    reread: () => void calls.push("reread"),
    removeOpen: (id) => id === "open" && (calls.push("remove the open page"), true),
  }).pageActions;

beforeEach(() => {
  calls.length = 0;
});

test("the open page goes to the Trash through its view, another page straight away, after saving", async () => {
  actions().remove("open");
  expect(calls).toEqual(["remove the open page"]);
  calls.length = 0;
  actions().remove("other");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "delete other", "reload"]));
});

test("a copy is made of what was typed last, and opens", async () => {
  actions().duplicate("plan");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "duplicate plan", "reload", "show copy"]));
});

test("a page renamed from its row shows the new title where it's open", async () => {
  actions().rename("plan", "Plan B");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "rename plan Plan B", "reread", "reload"]));
});

test("a page is saved before it moves", async () => {
  actions().move("plan", { parent: null, positions: {} });
  await vi.waitFor(() => expect(calls).toEqual(["flush", "move plan", "reload"]));
});

test("what couldn't be done is said", async () => {
  page.duplicatePage.mockRejectedValueOnce(new Error("disk full"));
  actions().duplicate("plan");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "Couldn't duplicate the page"]));
});
