import { beforeEach, expect, test, vi } from "vitest";

const calls: string[] = [];
vi.mock("./api.ts", () => ({
  spaceApi: () => ({
    agents: {
      remove: async (id: string) => void calls.push(`remove ${id}`),
      set: async (id: string, field: string, value: string) => void calls.push(`set ${id} ${field} ${value}`),
    },
  }),
  failed: (what: string) => `Couldn't ${what}`,
}));
vi.mock("./Dialogs.tsx", () => ({ ask: async () => (calls.push("ask"), true) }));

const { agentActions } = await import("./agentRemoval.ts");

const agent = (id: string) => ({ id, name: id, description: "", icon: null, schedules: [] });
const actions = () =>
  agentActions({
    agents: { "/s": [agent("open"), agent("other")] },
    spaces: ["/s"],
    selectAgent: async (_, id) => void calls.push(`select ${id}`),
    openInbox: async () => void calls.push("inbox"),
    reload: async (space) => void calls.push(`reload ${space}`),
    setError: (message) => void (message && calls.push(message)),
    open: { space: "/s", agent: "open" },
    chat: () => {},
    newSkill: async () => {},
    agentChanged: () => void calls.push("changed"),
  });

beforeEach(() => {
  calls.length = 0;
});

test("an agent that isn't open goes to the Trash after asking, and what's shown stays", async () => {
  actions().remove("/s", "other");
  await vi.waitFor(() => expect(calls).toEqual(["ask", "remove other", "reload /s"]));
});

test("the open agent's page gives way to another agent first", async () => {
  actions().remove("/s", "open");
  await vi.waitFor(() => expect(calls).toEqual(["ask", "select other", "remove open", "reload /s"]));
});

test("renaming the open agent shows the name on its page too", async () => {
  actions().rename("/s", "open", "Postman");
  await vi.waitFor(() => expect(calls).toEqual(["set open name Postman", "changed"]));
});
