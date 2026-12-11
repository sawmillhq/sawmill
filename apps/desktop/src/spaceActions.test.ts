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
  spaceApi: () => page,
  failed: (what: string) => `Couldn't ${what}`,
}));
vi.mock("./Dialogs.tsx", () => ({ message: vi.fn() }));

const { spaceActions } = await import("./spaceActions.ts");

/** The page actions, with the open page being "open" of space "/s". */
const actions = () =>
  spaceActions({
    flush: async () => void calls.push("flush"),
    reload: async (space) => (calls.push(`reload ${space}`), []),
    refresh: async () => [],
    setSpaces: () => {},
    updateInfo: () => {},
    setError: (message) => void (message && calls.push(message)),
    show: (space, id) => void calls.push(`show ${space} ${id}`),
    expand: () => {},
    reread: (space) => void calls.push(`reread ${space}`),
    removeOpen: (space, id) => space === "/s" && id === "open" && (calls.push("remove the open page"), true),
  }).pageActions;

beforeEach(() => {
  calls.length = 0;
});

test("the open page goes to the Trash through its view, another page straight away, after saving", async () => {
  actions().remove("/s", "open");
  expect(calls).toEqual(["remove the open page"]);
  calls.length = 0;
  actions().remove("/s", "other");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "delete other", "reload /s"]));
});

test("a copy is made of what was typed last, and opens", async () => {
  actions().duplicate("/s", "plan");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "duplicate plan", "reload /s", "show /s copy"]));
});

test("a page renamed from its row shows the new title where it's open", async () => {
  actions().rename("/s", "plan", "Plan B");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "rename plan Plan B", "reread /s", "reload /s"]));
});

test("a page is saved before it moves", async () => {
  actions().move("/s", "plan", { parent: null, positions: {} });
  await vi.waitFor(() => expect(calls).toEqual(["flush", "move plan", "reload /s"]));
});

test("what couldn't be done is said", async () => {
  page.duplicatePage.mockRejectedValueOnce(new Error("disk full"));
  actions().duplicate("/s", "plan");
  await vi.waitFor(() => expect(calls).toEqual(["flush", "Couldn't duplicate the page"]));
});
