import { expect, test } from "vitest";
import type { ProjectFileEntry } from "./projectApi.ts";
import { foldersOf, openableFolders, visibleEntries } from "./projectFiles.ts";

const folder = (path: string, runtime = false): ProjectFileEntry => ({ path, folder: true, runtime, size: 0 });
const file = (path: string): ProjectFileEntry => ({ path, folder: false, runtime: false, size: 1 });
const ENTRIES = [
  folder("scripts"),
  folder("scripts/fetch"),
  folder("scripts/fetch/node_modules", true),
  file("scripts/fetch/main.py"),
  file("scripts/README.md"),
  folder("views"),
  file("views/board.html"),
  file("project.json"),
];
const paths = (entries: ProjectFileEntry[]) => entries.map((e) => e.path);

test("shows what's in the open folders only", () => {
  expect(paths(visibleEntries(ENTRIES, new Set(), ""))).toEqual(["scripts", "views", "project.json"]);
  expect(paths(visibleEntries(ENTRIES, new Set(["scripts"]), ""))).toEqual(["scripts", "scripts/fetch", "scripts/README.md", "views", "project.json"]);
  // A folder open inside a closed one stays hidden with it.
  expect(paths(visibleEntries(ENTRIES, new Set(["scripts/fetch"]), ""))).toEqual(["scripts", "views", "project.json"]);
  expect(paths(visibleEntries(ENTRIES, new Set(openableFolders(ENTRIES)), ""))).toEqual(paths(ENTRIES));
  expect(openableFolders(ENTRIES)).toEqual(["scripts", "scripts/fetch", "views"]);
});

test("a search shows the names that have it, in their folders, open or not", () => {
  expect(paths(visibleEntries(ENTRIES, new Set(), "MAIN"))).toEqual(["scripts", "scripts/fetch", "scripts/fetch/main.py"]);
  // By name, not by the folders it's in.
  expect(paths(visibleEntries(ENTRIES, new Set(), "fetch"))).toEqual(["scripts", "scripts/fetch"]);
  expect(visibleEntries(ENTRIES, new Set(), "nothing")).toEqual([]);
});

test("the folders a path is in", () => {
  expect(foldersOf("a/b/c.txt")).toEqual(["a", "a/b"]);
  expect(foldersOf("c.txt")).toEqual([]);
});
