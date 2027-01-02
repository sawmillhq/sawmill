import { expect, test } from "vitest";
import pictures from "virtual:file-icons";
import { allFileIcons, fileIcon, folderIcon } from "./fileIcons.ts";

test("a file's picture comes from its name, or else its extension", () => {
  expect(["main.py", "index.TS", "App.tsx", "run.sh", "style.css"].map(fileIcon)).toEqual([
    "file-type-python",
    "file-type-typescript",
    "file-type-reactts",
    "file-type-shell",
    "file-type-css",
  ]);
  expect(["package.json", "agent.json", ".gitignore", "README.md", "logo.png", "data.csv", ".env.local"].map(fileIcon)).toEqual([
    "file-type-npm",
    "file-type-json",
    "file-type-git",
    "file-type-markdown",
    "file-type-image",
    "file-type-csv",
    "file-type-dotenv",
  ]);
  expect(["LICENSE", "notes", ".hidden", "weird.xyz"].map(fileIcon)).toEqual(["file-type-license", "default-file", "default-file", "default-file"]);
});

test("a folder's picture shows whether it's open, and what it holds for the folders a project has", () => {
  expect(folderIcon("scripts", false)).toBe("folder-type-script");
  expect(folderIcon("Scripts", true)).toBe("folder-type-script-opened");
  expect(folderIcon("runs", true)).toBe("default-folder-opened");
});

test("every picture it can give is in the app", () => {
  const given = new Set(allFileIcons());
  for (const name of ["x.pdf", "x.mov", "x.zip", "x.pem", ".env", "Cargo.toml"]) expect(given.has(fileIcon(name))).toBe(true);
  for (const name of allFileIcons()) expect(pictures[name], name).toMatch(/^data:image\/svg\+xml;utf8,/);
});
