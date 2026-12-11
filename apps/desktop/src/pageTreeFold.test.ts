// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { PageSummary } from "./api.ts";
import { PageTree } from "./PageTree.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page = (id: string, parent: string | null = null): PageSummary =>
  ({ id, title: id, parent, kind: "page" }) as PageSummary;

it("offers a chevron only on a page with pages under it, and folds them", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const pages = [page("Parent"), page("Child", "Parent"), page("Alone")];
  const noop = () => {};
  act(() => root.render(createElement(PageTree, { pages, selected: null, onSelect: noop, onCreate: noop, onMove: noop })));

  const row = (id: string) => host.querySelector(`[data-page="${id}"]`)!;
  expect(row("Parent").querySelector(".disclosure")).not.toBeNull();
  expect(row("Child").querySelector(".disclosure")).toBeNull();
  expect(row("Alone").querySelector(".disclosure")).toBeNull();

  act(() => (row("Parent").querySelector(".disclosure") as HTMLButtonElement).click());
  expect(host.querySelector('[data-page="Child"]')).toBeNull();
  act(() => root.unmount());
});
