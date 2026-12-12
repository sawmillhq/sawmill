import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileIcons } from "./fileIcons.vite.ts";
import { pageIcons } from "./icons.vite.ts";

// Run by `tauri dev` and `tauri build` (see src-tauri/tauri.conf.json).
export default defineConfig({
  plugins: [react(), pageIcons(), fileIcons()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // The editor package is linked from ../../packages/editor; the release
    // notes are the repo's CHANGELOG.md.
    fs: { allow: ["..", "../../packages/editor", "../../CHANGELOG.md"] },
    watch: { ignored: ["**/src-tauri/**"] },
  },
  // The linked editor package has its own React for its tests; use one copy.
  resolve: { dedupe: ["react", "react-dom"] },
  // One bundle loaded from disk; splitting it would only add requests. The
  // pictures for page icons (icons.vite.ts, about 3.5 MB) are a chunk apart,
  // loaded when an icon is first shown, and so are those of an agent's files
  // (fileIcons.vite.ts, about 220 KB), loaded when its files first open.
  build: { target: "es2022", chunkSizeWarningLimit: 4000 },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
