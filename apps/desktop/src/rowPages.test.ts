// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { PageSummary } from "./api.ts";
import { RowPages } from "./RowPages.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page = (id: string, title: string, parent: string | null, kind: PageSummary["kind"] = "page"): PageSummary => ({
  id,
  title,
  parent,
  kind,
  database: null,
  position: null,
  icon: null,
});

it("lists the pages under a row, and opens one when clicked", () => {
  const pages = [page("db", "Contacts", null, "database"), page("ada", "Ada", "db", "row"), page("call", "Call notes", "ada"), page("more", "", "ada"), page("deep", "Deep", "call")];
  const opened: string[] = [];
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(createElement(RowPages, { row: "ada", pages, onOpenLink: (href) => opened.push(href) })));
  const buttons = [...host.querySelectorAll<HTMLButtonElement>(".backlink")];
  expect(buttons.map((b) => b.textContent)).toEqual(["Call notes", "Untitled"]);
  act(() => buttons[0].click());
  expect(opened).toEqual(["../call/page.md"]);
  // A row without pages shows nothing.
  act(() => root.render(createElement(RowPages, { row: "db", pages: [], onOpenLink: () => {} })));
  expect(host.innerHTML).toBe("");
  act(() => root.unmount());
});
