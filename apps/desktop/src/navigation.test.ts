import { expect, test } from "vitest";
import type { ProjectSummary } from "./api.ts";
import { projectInstead } from "./navigation.ts";

const agent = (id: string): ProjectSummary => ({ id, name: id, description: "", icon: null, schedules: [] });

test("after an agent is deleted, its neighbour shows, else nothing", () => {
  const projects = [agent("x"), agent("y"), agent("z")];
  expect(projectInstead(projects, "y")).toBe("z");
  expect(projectInstead(projects, "z")).toBe("y");
  expect(projectInstead(projects, "gone")).toBe(null);
  expect(projectInstead([agent("x")], "x")).toBe(null);
});
