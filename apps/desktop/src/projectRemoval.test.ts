import { beforeEach, expect, test, vi } from "vitest";

const calls: string[] = [];
vi.mock("./api.ts", () => ({
  workspaceApi: () => ({
    projects: {
      remove: async (id: string) => void calls.push(`remove ${id}`),
      set: async (id: string, field: string, value: string) => void calls.push(`set ${id} ${field} ${value}`),
    },
  }),
  failed: (what: string) => `Couldn't ${what}`,
}));
vi.mock("./Dialogs.tsx", () => ({ ask: async () => (calls.push("ask"), true) }));

const { projectActions } = await import("./projectRemoval.ts");

const project = (id: string) => ({ id, name: id, description: "", icon: null, schedules: [] });
const actions = () =>
  projectActions({
    workspace: "/s",
    projects: [project("open"), project("other")],
    selectProject: async (id) => void calls.push(`select ${id}`),
    openInbox: async () => void calls.push("inbox"),
    reload: async () => void calls.push("reload"),
    setError: (message) => void (message && calls.push(message)),
    open: "open",
    chat: () => {},
    newSkill: async () => {},
    projectChanged: () => void calls.push("changed"),
  });

beforeEach(() => {
  calls.length = 0;
});

test("a project that isn't open goes to the Trash after asking, and what's shown stays", async () => {
  actions().remove("other");
  await vi.waitFor(() => expect(calls).toEqual(["ask", "remove other", "reload"]));
});

test("the open project's page gives way to another project first", async () => {
  actions().remove("open");
  await vi.waitFor(() => expect(calls).toEqual(["ask", "select other", "remove open", "reload"]));
});

test("renaming the open project shows the name on its page too", async () => {
  actions().rename("open", "Postman");
  await vi.waitFor(() => expect(calls).toEqual(["set open name Postman", "changed"]));
});
