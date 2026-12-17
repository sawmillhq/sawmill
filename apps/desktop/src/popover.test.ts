// @vitest-environment jsdom
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Popover } from "./Popover.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no layout: a window of 1000 × 600, a menu of 240 × 300, and the
// trigger where each test puts it.
const WINDOW = { width: 1000, height: 600 };
const MENU = { width: 240, height: 300 };
let triggerTop = 0;

let root: Root;
let style: HTMLStyleElement;
beforeEach(() => {
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: WINDOW.width });
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: WINDOW.height });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("menu") ? MENU.width : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("menu") ? MENU.height : 0;
    },
  });
  // As in databases.css: the menu is fixed to the window.
  style = document.head.appendChild(document.createElement("style"));
  style.textContent = ".db-column-menu { position: fixed; }";
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  style.remove();
  for (const p of ["offsetWidth", "offsetHeight"]) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[p];
});

/** Opens a popover whose trigger is at `top`, and gives its menu's place. */
function openAt(top: number) {
  triggerTop = top;
  act(() =>
    root.render(
      createElement(Popover, {
        label: "Status",
        open: true,
        trigger: () =>
          createElement("button", {
            ref: (b: HTMLButtonElement | null) => {
              if (b) b.getBoundingClientRect = () => new DOMRect(100, triggerTop, 120, 30);
            },
          }),
        children: () => createElement("button", { role: "menuitem" }, "Done"),
      }),
    ),
  );
  const menu = document.querySelector<HTMLElement>("[role=menu]")!;
  return { top: parseFloat(menu.style.top), left: parseFloat(menu.style.left) };
}

it("opens under its trigger when there's room", () => {
  expect(openAt(100).top).toBeGreaterThanOrEqual(130);
});

it("opens upward near the bottom of the window, fully visible", () => {
  const { top } = openAt(500);
  expect(top + MENU.height).toBeLessThanOrEqual(500);
  expect(top).toBeGreaterThanOrEqual(0);
});
