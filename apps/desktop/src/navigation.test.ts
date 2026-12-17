import { expect, test } from "vitest";
import type { AgentSummary } from "./api.ts";
import { agentInstead } from "./navigation.ts";

const agent = (id: string): AgentSummary => ({ id, name: id, description: "", icon: null, schedules: [], keep: "90d" });

test("after an agent is deleted, its neighbour shows, else nothing", () => {
  const agents = [agent("x"), agent("y"), agent("z")];
  expect(agentInstead(agents, "y")).toBe("z");
  expect(agentInstead(agents, "z")).toBe("y");
  expect(agentInstead(agents, "gone")).toBe(null);
  expect(agentInstead([agent("x")], "x")).toBe(null);
});
