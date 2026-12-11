// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { writeOnBelow } from "./writeOnBelow.ts";

/** A page with a title, the editor's text ending at `bottom`, and a button under it. */
function page(bottom: number) {
  const el = document.createElement("article");
  el.className = "page";
  el.innerHTML = `<h1>Title</h1><div class="page-editor"><div><div class="ProseMirror"><p>Text</p></div></div></div><button>More</button>`;
  document.body.append(el);
  const text = el.querySelector(".ProseMirror")!;
  text.getBoundingClientRect = () => ({ bottom }) as DOMRect;
  const continueAtEnd = vi.fn();
  const stop = writeOnBelow({ view: { dom: text }, commands: { continueAtEnd } as never });
  const click = (on: Element, y: number, button = 0) =>
    on.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientY: y, button }));
  return { el, text, continueAtEnd, stop, click };
}

it("writes on at the end for a click on the page below its text", () => {
  const { el, continueAtEnd, click } = page(300);
  expect(click(el, 400)).toBe(false); // handled: the text keeps the keyboard
  expect(continueAtEnd).toHaveBeenCalledTimes(1);
  // The editor's own empty space counts as the page's.
  click(el.querySelector(".page-editor")!, 400);
  click(el.querySelector(".page-editor > div")!, 400);
  expect(continueAtEnd).toHaveBeenCalledTimes(3);
  el.remove();
});

it("leaves other clicks alone: beside or above the text, on something in the page, with another button", () => {
  const { el, text, continueAtEnd, click } = page(300);
  click(el, 200);
  click(text.querySelector("p")!, 400);
  click(el.querySelector("button")!, 400);
  click(el.querySelector("h1")!, 400);
  click(el, 400, 2);
  expect(continueAtEnd).not.toHaveBeenCalled();
  el.remove();
});

it("stops when the editor goes, and does nothing outside a page", () => {
  const { el, continueAtEnd, stop, click } = page(300);
  stop();
  click(el, 400);
  expect(continueAtEnd).not.toHaveBeenCalled();
  el.remove();
  const alone = document.createElement("div");
  expect(() => writeOnBelow({ view: { dom: alone }, commands: {} as never })()).not.toThrow();
});
