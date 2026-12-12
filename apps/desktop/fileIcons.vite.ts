// The pictures of files and folders in an agent's files, from Iconify's
// package of vscode-icons (MIT, https://github.com/vscode-icons/vscode-icons).
// Served as `virtual:file-icons`, trimmed at build time to the ones
// src/fileIcons.ts names: each as an address for an `<img>`, by its name.
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Plugin } from "vite";
import { allFileIcons } from "./src/fileIcons.ts";

const ID = "virtual:file-icons";

interface IconSet {
  icons: Record<string, { body: string; width?: number; height?: number }>;
  aliases?: Record<string, { parent: string }>;
  width?: number;
  height?: number;
}

/** Each picture `allFileIcons` names, as a `data:` address; fails the build for a name the set doesn't have. */
export function fileIconPictures(): Record<string, string> {
  const require = createRequire(import.meta.url);
  const set: IconSet = JSON.parse(readFileSync(require.resolve("@iconify-json/vscode-icons/icons.json"), "utf8"));
  const pictures: Record<string, string> = {};
  for (const name of allFileIcons()) {
    const icon = set.icons[name] ?? set.icons[set.aliases?.[name]?.parent ?? ""];
    if (!icon) throw new Error(`vscode-icons has no icon "${name}" (src/fileIcons.ts)`);
    const width = icon.width ?? set.width ?? 16;
    const height = icon.height ?? set.height ?? 16;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${icon.body}</svg>`;
    pictures[name] = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }
  return pictures;
}

export function fileIcons(): Plugin {
  return {
    name: "file-icons",
    resolveId: (source) => (source === ID ? `\0${ID}` : undefined),
    load: (id) => (id === `\0${ID}` ? `export default ${JSON.stringify(fileIconPictures())};` : undefined),
  };
}
