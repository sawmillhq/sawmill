import { expect, test } from "vitest";
import type { ProjectSummary } from "./api.ts";
import { projectInstead } from "./navigation.ts";

const project = (id: string): ProjectSummary => ({ id, name: id, description: "", icon: null, schedules: [] });

test("after a project is deleted, its neighbour shows, else nothing", () => {
  const projects = [project("x"), project("y"), project("z")];
  expect(projectInstead(projects, "y")).toBe("z");
  expect(projectInstead(projects, "z")).toBe("y");
  expect(projectInstead(projects, "gone")).toBe(null);
  expect(projectInstead([project("x")], "x")).toBe(null);
});
