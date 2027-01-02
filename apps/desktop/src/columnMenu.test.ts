// @vitest-environment jsdom
// A select column's menu in a project's own table says which choices finish a
// row (cleared after the workspace's Keep time), and a person can change them.
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Column, ColumnChange } from "./api.ts";
import { ColumnMenu } from "./ColumnMenu.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const status: Column = {
  id: "status",
  name: "Status",
  type: "select",
  position: null,
  options: ["Draft", "Sent", "Skipped"],
  colors: {},
  database: null,
  finished: ["Skipped"],
  backlink: false,
};

let root: Root;
let changes: ColumnChange[];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  changes = [];
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function menu(finishing: boolean, column = status) {
  const noop = () => {};
  act(() =>
    root.render(
      createElement(ColumnMenu, {
        column,
        what: "column",
        finishing,
        onChange: (change) => changes.push(change),
        onClose: noop,
        onDelete: noop,
      }),
    ),
  );
}

const finishedRows = () =>
  [...document.querySelectorAll<HTMLButtonElement>("[role=menuitemcheckbox]")].map((b) => [
    b.textContent,
    b.getAttribute("aria-checked"),
  ]);
const click = (el: Element) => act(() => (el as HTMLElement).click());

it("shows which choices finish a row in a project's table, and sets them in the choices' order", () => {
  menu(true);
  expect(finishedRows()).toEqual([
    ["Draft", "false"],
    ["Sent", "false"],
    ["Skipped", "true"],
  ]);
  const [, sent, skipped] = document.querySelectorAll("[role=menuitemcheckbox]");
  click(sent);
  click(skipped);
  expect(changes).toEqual([{ finished: ["Sent", "Skipped"] }, { finished: [] }]);
});

it("has no finished choices outside a project's table, or for a column that isn't a select", () => {
  menu(false);
  expect(finishedRows()).toEqual([]);
  menu(true, { ...status, type: "multi_select" });
  expect(finishedRows()).toEqual([]);
});

it("a removed choice no longer finishes a row", () => {
  menu(true);
  click(document.querySelector("[aria-label='Remove Skipped']")!);
  click(document.querySelector("[aria-label='Remove Draft']")!);
  expect(changes).toEqual([
    { options: ["Draft", "Sent"], finished: [] },
    { options: ["Sent", "Skipped"] },
  ]);
});
