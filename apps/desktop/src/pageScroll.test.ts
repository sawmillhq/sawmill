// @vitest-environment jsdom
import { expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { keepPlace, useKeptPlace } from "./pageScroll.ts";

const scroller = (top: number) => {
  const el = document.createElement("div");
  el.scrollTop = top;
  return el;
};
const scrollTo = (el: HTMLElement, top: number) => {
  el.scrollTop = top;
  el.dispatchEvent(new Event("scroll"));
};

it("opens a page it hasn't seen at the top, and one it has where it was left", () => {
  const el = scroller(500); // where the page before was
  const stop = keepPlace(el, "a");
  expect(el.scrollTop).toBe(0);
  scrollTo(el, 300);
  stop();
  // The next page replaces it: what the scroller does now isn't this page's.
  scrollTo(el, 0);
  keepPlace(el, "b")();
  keepPlace(el, "a");
  expect(el.scrollTop).toBe(300);
});

it("leaves the scroller alone when told to (opened at a search result)", () => {
  const el = scroller(120);
  keepPlace(el, "c", false);
  expect(el.scrollTop).toBe(120);
});

it("opens Activity at its top after a page that was scrolled down, and back on it where it was left", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const main = document.createElement("div");
  main.className = "main-scroll";
  document.body.append(main);
  const root = createRoot(main);
  const View = ({ name, ready = true }: { name: string; ready?: boolean }) => (useKeptPlace(name, ready), null);
  const show = (name: string, ready?: boolean) => act(() => root.render(createElement(View, { key: name, name, ready })));

  main.scrollTop = 500; // where a page was scrolled to
  show("activity");
  expect(main.scrollTop).toBe(0);
  scrollTo(main, 200);
  show("agent", false);
  expect(main.scrollTop).toBe(0); // still reading: at the top
  show("activity");
  expect(main.scrollTop).toBe(200);
  act(() => root.unmount());
  main.remove();
});
