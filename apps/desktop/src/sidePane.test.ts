// @vitest-environment jsdom
import { expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { type Left, type Mode, useLeft } from "./modes.ts";
import type { ChatPlace } from "./panes.ts";
import { useSidePage } from "./sidePane.ts";

/** A hook in a component of its own: `show` renders it again, `now` is what it gave last. */
function mount<P extends object, R>(hook: (props: P) => R) {
  const root = createRoot(document.createElement("div"));
  const got: { now: R } = { now: undefined as R };
  const View = (props: P) => ((got.now = hook(props)), null);
  return {
    got,
    show: (props: P) => act(() => root.render(createElement(View, props))),
    unmount: () => act(() => root.unmount()),
  };
}

it("keeps a page beside for each mode, Work's whatever its main pane holds", () => {
  const { got, show, unmount } = mount(({ mode, page }: { mode: Mode; page: string | null }) => useSidePage(mode, page));

  // Work: a document opens beside the Inbox, and stays beside a conversation.
  show({ mode: "work", page: null });
  act(() => got.now.open("script", "hook"));
  expect(got.now.shown).toBe("script");
  expect(got.now.find).toBe("hook");
  show({ mode: "work", page: null });
  expect(got.now.shown).toBe("script");

  // Library has its own: none yet, then a row beside its database.
  show({ mode: "library", page: "videos" });
  expect(got.now.shown).toBeNull();
  act(() => got.now.open("ep42"));
  expect(got.now.shown).toBe("ep42");
  // Another page in the main pane: the row isn't beside that one.
  show({ mode: "library", page: "news" });
  expect(got.now.shown).toBeNull();

  // Back in Work, the document is there still; closing it leaves Library's alone.
  show({ mode: "work", page: null });
  expect(got.now.shown).toBe("script");
  act(() => got.now.close());
  expect(got.now.shown).toBeNull();
  show({ mode: "library", page: "videos" });
  expect(got.now.shown).toBe("ep42");
  unmount();
});

it("never shows beside the page the main pane holds: a task's page that fills the window is kept for when its conversation is back", () => {
  const { got, show, unmount } = mount(({ page }: { page: string | null }) => useSidePage("work", page));
  show({ page: null });
  act(() => got.now.put("work", { host: "work", page: "ep42" }));
  expect(got.now.shown).toBe("ep42");
  show({ page: "ep42" });
  expect(got.now.shown).toBeNull();
  expect(got.now.held).toBe("ep42");
  show({ page: null });
  expect(got.now.shown).toBe("ep42");
  unmount();
});

it("opens nothing beside an empty main pane in Library", () => {
  const { got, show, unmount } = mount(({ mode }: { mode: Mode }) => useSidePage(mode, null));
  show({ mode: "library" });
  act(() => got.now.open("ep42"));
  expect(got.now.shown).toBeNull();
  unmount();
});

it("notes what a mode had beside as the window leaves it", () => {
  type Props = { mode: Mode; chat: ChatPlace; showing: Left["showing"] };
  const { got, show, unmount } = mount(({ mode, chat, showing }: Props) => useLeft(mode, chat, showing));
  const c1 = "c1";
  const c2 = "c2";

  show({ mode: "library", chat: "side", showing: c1 });
  show({ mode: "work", chat: "off", showing: c1 });
  expect(got.now.library).toEqual({ chat: "side", showing: c1 });
  // Work goes on: only how it is when it's left counts.
  show({ mode: "work", chat: "main", showing: c2 });
  show({ mode: "library", chat: "side", showing: c1 });
  expect(got.now.work).toEqual({ chat: "main", showing: c2 });
  expect(got.now.library).toEqual({ chat: "side", showing: c1 });
  unmount();
});
