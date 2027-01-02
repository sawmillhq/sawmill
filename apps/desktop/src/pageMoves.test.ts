import { expect, test } from "vitest";
import type { PageSummary } from "./api.ts";
import { projectPlaces, canMoveInto, folderPlaces, libraryPlaces, type MovePlace, moveTo, planMove, planSkillOrder } from "./pageMoves.ts";

const page = (id: string, parent: string | null = null, position: number | null = null): PageSummary => ({
  id,
  title: id,
  parent,
  kind: "page",
  database: null,
  position,
  icon: null,
});

// In sidebar order: a (with a1, a2 inside), b, c.
const pages = [page("a"), page("a1", "a"), page("a2", "a"), page("b"), page("c")];

test("dropping onto a page puts it inside, after the pages arranged by hand", () => {
  expect(planMove(pages, "c", { inside: "a" })).toEqual({ parent: "a", positions: { c: null } });
  // Already inside: nothing to do.
  expect(planMove(pages, "a1", { inside: "a" })).toBeNull();
});

test("a page can't go inside itself or a page inside it", () => {
  expect(canMoveInto(pages, "a", "a1")).toBe(false);
  expect(canMoveInto(pages, "a", "a")).toBe(false);
  expect(canMoveInto(pages, "a1", "b")).toBe(true);
  expect(planMove(pages, "a", { inside: "a1" })).toBeNull();
  expect(planMove(pages, "a", { parent: "a1", index: 0 })).toBeNull();
});

test("dropping between pages numbers a level nobody arranged yet", () => {
  // c between a and b: top level is a, b without positions.
  expect(planMove(pages, "c", { parent: null, index: 1 })).toEqual({
    parent: null,
    positions: { a: 0, c: 1, b: 2 },
  });
  // a1 out to the top level, last.
  expect(planMove(pages, "a1", { parent: null, index: 3 })).toEqual({
    parent: null,
    positions: { a: 0, b: 1, c: 2, a1: 3 },
  });
});

test("in an arranged level a move changes one position", () => {
  const arranged = [page("a", null, 1), page("b", null, 2), page("c", null, 3)];
  expect(planMove(arranged, "c", { parent: null, index: 0 })).toEqual({ parent: null, positions: { c: 0 } });
  expect(planMove(arranged, "a", { parent: null, index: 2 })).toEqual({ parent: null, positions: { a: 4 } });
  expect(planMove(arranged, "c", { parent: null, index: 1 })).toEqual({ parent: null, positions: { c: 1.5 } });
});

test("dropping a page where it already is changes nothing", () => {
  expect(planMove(pages, "b", { parent: null, index: 1 })).toBeNull();
  expect(planMove(pages, "a2", { parent: "a", index: 1 })).toBeNull();
});

test("a page moved into an empty level keeps its position", () => {
  expect(planMove(pages, "c", { parent: "b", index: 0 })).toEqual({ parent: "b", positions: {} });
});

// Two projects' skills: Email's reply (with tone under it) and sort, Video's cut; plans is in Library.
const skill = (id: string, project: string, position: number | null = null): PageSummary => ({
  ...page(id, null, position),
  kind: "skill",
  project,
});
const work = [
  skill("reply", "email"),
  { ...page("tone", "reply"), project: "email" },
  skill("sort", "email"),
  skill("cut", "video"),
  page("plans"),
];

test("a skill is put in order among its project's skills", () => {
  expect(planSkillOrder(work, "sort", 0)).toEqual({ parent: null, project: "email", positions: { sort: 0, reply: 1 } });
  // Where it is already: nothing to do.
  expect(planSkillOrder(work, "reply", 0)).toBeNull();
  expect(planSkillOrder(work, "sort", 1)).toBeNull();
});

test("only a skill is put in order: not a page under one, nor a page of Library", () => {
  expect(planSkillOrder(work, "tone", 0)).toBeNull();
  expect(planSkillOrder(work, "plans", 0)).toBeNull();
});

const reply = { ...page("reply"), kind: "skill" as const, project: "email" };
const tone = { ...page("tone", "reply"), project: "email" };
const formal = { ...page("formal", "tone"), project: "email" };
const r1 = { ...page("r1", "a"), kind: "row" as const };
const projectNamed = (id: string) => ({ id, name: id, description: "", icon: null, schedules: [] });
const names = (places: MovePlace[]) =>
  places.map((p) => [
    p.kind === "top" ? "top" : p.kind === "folder" ? `folder ${p.folder.id}` : p.kind === "project" ? `project ${p.project.id}` : p.page.id,
    p.depth,
  ]);

test("Library's places are its top and its pages in tree order, without the projects' pages or rows", () => {
  expect(names(libraryPlaces([...pages, reply, tone, r1]))).toEqual([
    ["top", 0],
    ["a", 1],
    ["a1", 2],
    ["a2", 2],
    ["b", 1],
    ["c", 1],
  ]);
});

test("Work's places are each project, with its skills and the pages under them", () => {
  const all = [...pages, reply, tone, formal, r1];
  expect(names(projectPlaces(all, [projectNamed("email"), projectNamed("video")]))).toEqual([
    ["project email", 0],
    ["reply", 1],
    ["tone", 2],
    ["formal", 3],
    ["project video", 0],
  ]);
});

test("a page that is a project's already can go to another project, or under another page of one", () => {
  const cut = { ...page("cut"), kind: "skill" as const, project: "video" };
  const all = [...pages, reply, tone, formal, cut];
  const projects = [projectNamed("email"), projectNamed("video")];
  // A skill: not to its own project, itself or a page inside it.
  expect(names(projectPlaces(all, projects, reply))).toEqual([
    ["project video", 0],
    ["cut", 1],
  ]);
  // A page under a skill: to its own project to become a skill, but not where it is or inside itself.
  expect(names(projectPlaces(all, projects, tone))).toEqual([
    ["project email", 0],
    ["project video", 0],
    ["cut", 1],
  ]);
});

test("a move to a place makes a skill, a page under one, or a page of Library", () => {
  expect(moveTo("b", { kind: "project", project: projectNamed("email"), depth: 0 })).toEqual({ parent: null, project: "email", positions: { b: null } });
  // Under a skill or a page under one: it belongs to the project through it.
  expect(moveTo("b", { kind: "page", page: tone, depth: 2 })).toEqual({ parent: "tone", positions: { b: null } });
  // Into Library: a skill or a page under one stops being the project's.
  expect(moveTo("tone", { kind: "page", page: pages[0], depth: 1 })).toEqual({ parent: "a", library: true, positions: { tone: null } });
  expect(moveTo("reply", { kind: "top", depth: 0 })).toEqual({ parent: null, library: true, positions: { reply: null } });
});

// Two folders: x holds a (with a1 inside) and b, y holds c.
const inFolders = [
  { ...page("a"), folder: "x" },
  { ...page("a1", "a"), folder: "x" },
  { ...page("b"), folder: "x" },
  { ...page("c"), folder: "y" },
];
const folders = [
  { id: "x", name: "Acme", icon: null },
  { id: "y", name: "Sales", icon: null },
];

test("a page dropped onto a folder goes to its top, last among the pages nobody arranged", () => {
  expect(planMove(inFolders, "a1", { folder: "y" })).toEqual({ parent: null, folder: "y", positions: { a1: null } });
  expect(planMove(inFolders, "a", { folder: "y" })).toEqual({ parent: null, folder: "y", positions: { a: null } });
  // At the top of that folder already: nothing to do.
  expect(planMove(inFolders, "c", { folder: "y" })).toBeNull();
});

test("a page dropped between pages of another folder goes there, among that folder's pages only", () => {
  // Before c, the first of y's: a's own place in x doesn't count.
  expect(planMove(inFolders, "a", { parent: null, index: 0, folder: "y" })).toEqual({
    parent: null,
    folder: "y",
    positions: { a: 0, c: 1 },
  });
  // Its own place in its own folder: nothing to do.
  expect(planMove(inFolders, "b", { parent: null, index: 1, folder: "x" })).toBeNull();
  // Moved up within its folder, it keeps the folder.
  expect(planMove(inFolders, "b", { parent: null, index: 0, folder: "x" })).toEqual({
    parent: null,
    folder: "x",
    positions: { b: 0, a: 1 },
  });
});

test("with folders, Library's places are each folder and its pages, and a page can go to any folder but its own", () => {
  expect(names(libraryPlaces(inFolders, folders))).toEqual([
    ["folder x", 0],
    ["a", 1],
    ["a1", 2],
    ["b", 1],
    ["folder y", 0],
    ["c", 1],
  ]);
  // One folder: it, too, then its pages.
  expect(names(libraryPlaces(inFolders, folders.slice(0, 1)))[0]).toEqual(["folder x", 0]);
  expect(names(folderPlaces(inFolders[0], folders))).toEqual([["folder y", 0]]);
  // A page under another may go to the top of either.
  expect(names(folderPlaces(inFolders[1], folders))).toEqual([
    ["folder x", 0],
    ["folder y", 0],
  ]);
  expect(moveTo("reply", { kind: "folder", folder: folders[1], depth: 0 })).toEqual({
    parent: null,
    library: true,
    folder: "y",
    positions: { reply: null },
  });
});
