// @vitest-environment jsdom
// How long finished work is kept is one setting of the workspace, in its
// settings, not one of each project.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WorkspaceInfo } from "./api.ts";
import { Settings } from "./Settings.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const team: WorkspaceInfo = {
  path: "/workspaces/team",
  name: "Team",
  icon: null,
  keep: "90d",
  device: "Mac",
  deviceId: "mac",
  person: null,
  personId: null,
  favorites: [],
  remote: null,
  keptIn: null,
  insideCloud: null,
  movedTo: null,
};

let root: Root;
let calls: [string, unknown][];
beforeEach(() => {
  calls = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  clearMocks();
});

const show = (workspace: WorkspaceInfo, onWorkspaceChange: (w: WorkspaceInfo) => void) =>
  act(async () =>
    root.render(
      createElement(Settings, { section: "workspace", workspace, onWorkspaceChange, onWorkspacesChange: async () => {}, onShowShortcuts: () => {}, onClose: () => {} }),
    ),
  );
const keep = () => document.querySelector<HTMLSelectElement>("select[aria-label='Keep finished work']")!;
const choose = (value: string) =>
  act(async () => {
    keep().value = value;
    keep().dispatchEvent(new Event("change", { bubbles: true }));
  });

it("sets how long the workspace keeps finished work, and shows what it is now", async () => {
  mockIPC((cmd, args) => {
    calls.push([cmd, args]);
    return cmd === "set_workspace_keep" ? { ...team, keep: "1y" } : cmd === "list_people" ? [] : null;
  });
  const changed = vi.fn();
  await show(team, changed);
  expect(keep().value).toBe("90d");
  expect([...keep().options].map((o) => o.textContent)).toEqual(["For 7 days", "For 30 days", "For 90 days", "For a year", "Always"]);

  await choose("1y");
  expect(calls).toContainEqual(["set_workspace_keep", { workspace: team.path, keep: "1y" }]);
  expect(changed).toHaveBeenCalledWith({ ...team, keep: "1y" });
  await show({ ...team, keep: "1y" }, changed);
  expect(keep().value).toBe("1y");
});

it("says so when the time can't be changed, and keeps the one it had", async () => {
  mockIPC((cmd) => {
    if (cmd === "set_workspace_keep") throw "The workspace is closed.";
    return cmd === "list_people" ? [] : null;
  });
  const changed = vi.fn();
  await show(team, changed);
  await choose("7d");
  expect(changed).not.toHaveBeenCalled();
  expect(document.querySelector(".error")?.textContent).toContain("The workspace is closed.");
  expect(keep().value).toBe("90d");
});
