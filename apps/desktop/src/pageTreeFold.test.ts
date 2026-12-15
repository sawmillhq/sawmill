// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { PageSummary } from "./api.ts";
import { PageTree } from "./PageTree.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page = (id: string, parent: string | null = null, folder?: string): PageSummary =>
  ({ id, title: id, parent, kind: "page", folder }) as PageSummary;

const noop = () => {};
const props = {
  folders: [],
  selected: null,
  closedFolders: new Set<string>(),
  naming: false,
  onSelect: noop,
  onCreate: noop,
  onNewPage: noop,
  onMove: noop,
  onToggleFolder: noop,
  onNamed: noop,
  folderActions: { add: noop, changed: noop, reorder: noop, onError: noop },
};

it("offers a chevron only on a page with pages under it, and folds them", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const pages = [page("Parent"), page("Child", "Parent"), page("Alone")];
  act(() => root.render(createElement(PageTree, { ...props, pages })));

  const row = (id: string) => host.querySelector(`[data-page="${id}"]`)!;
  expect(row("Parent").querySelector(".disclosure")).not.toBeNull();
  expect(row("Child").querySelector(".disclosure")).toBeNull();
  expect(row("Alone").querySelector(".disclosure")).toBeNull();

  act(() => (row("Parent").querySelector(".disclosure") as HTMLButtonElement).click());
  expect(host.querySelector('[data-page="Child"]')).toBeNull();
  act(() => root.unmount());
});

it("shows a space's one folder as no folder, and two or more each with their own pages", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const pages = [page("Plans", null, "a"), page("Trip", "Plans", "a"), page("Deals", null, "b")];
  const one = [{ id: "a", name: "Acme", icon: null }];
  act(() => root.render(createElement(PageTree, { ...props, pages, folders: one })));
  expect(host.querySelector(".folder-header")).toBeNull();
  expect(host.querySelectorAll("[data-page]").length).toBe(3);
  // Naming a second folder shows only its field, not the first's row, whose
  // buttons would just end the naming.
  act(() => root.render(createElement(PageTree, { ...props, pages, folders: one, naming: true })));
  expect(host.querySelectorAll(".folder-header").length).toBe(1);
  expect(host.querySelector(".folder-header input")).not.toBeNull();

  const toggled: string[] = [];
  const two = [...one, { id: "b", name: "Sales", icon: null }];
  const render = (closed: string[]) =>
    act(() =>
      root.render(
        createElement(PageTree, { ...props, pages, folders: two, closedFolders: new Set(closed), onToggleFolder: (f: string) => toggled.push(f) }),
      ),
    );
  render([]);
  const section = (id: string) => host.querySelector(`.folder[data-folder="${id}"]`)!;
  expect(section("a").querySelector(".folder-header")!.textContent).toContain("Acme");
  expect([...section("a").querySelectorAll("[data-page]")].map((r) => r.getAttribute("data-page"))).toEqual(["Plans", "Trip"]);
  expect([...section("b").querySelectorAll("[data-page]")].map((r) => r.getAttribute("data-page"))).toEqual(["Deals"]);

  act(() => (section("b").querySelector(".folder-toggle") as HTMLButtonElement).click());
  expect(toggled).toEqual(["b"]);
  render(["b"]);
  expect(section("b").querySelector("[data-page]")).toBeNull();
  // An empty folder offers a new page in it.
  render([]);
  act(() => root.render(createElement(PageTree, { ...props, pages: pages.slice(0, 2), folders: two })));
  expect(section("b").querySelector(".tree-new")).not.toBeNull();
  act(() => root.unmount());
});
