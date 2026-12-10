import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, test, vi } from "vitest";
import { AllSelection, TextSelection } from "@milkdown/kit/prose/state";
import { CellSelection } from "@milkdown/kit/prose/tables";
import { undo } from "@milkdown/kit/prose/history";
import type { PageEditor, Writer } from "../src/index.ts";
import { PageEditorView } from "../src/react/index.ts";
import { container, mount, newContainer, press } from "./reactMount.tsx";

describe("writing commands", () => {
  /** An AI that answers when the test says so. */
  function ai() {
    const asked: string[] = [];
    let answer!: (text: string) => void;
    let fail!: (problem: Error) => void;
    const writer: Writer = {
      rewrite(instruction, markdown) {
        asked.push(`${instruction} | ${markdown}`);
        return new Promise((resolve, reject) => {
          answer = resolve;
          fail = reject;
        });
      },
      stop: () => {},
    };
    return { writer, asked, answers: (text: string) => act(async () => answer(text)), fails: (problem: string) => act(async () => fail(new Error(problem))) };
  }

  const select = (editor: PageEditor, from: number, to: number) =>
    act(() => {
      editor.view.focus();
      editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, from, to)));
    });
  const button = (name: string, within = ".page-toolbar") =>
    [...container.querySelectorAll<HTMLButtonElement>(`${within} button`)].find((b) => b.textContent?.trim() === name);
  const click = (name: string) => act(() => button(name)!.click());

  test("without an AI the toolbar has none", async () => {
    const editor = await mount("Some words here.\n");
    await select(editor, 6, 11);
    expect(container.querySelector(".page-toolbar")).not.toBeNull();
    expect(container.querySelector(".page-toolbar-ai")).toBeNull();
  });

  test("in code there's no toolbar, and on a selected table cell it has only the AI", async () => {
    const { writer } = ai();
    const editor = await mount("```js\nconst a = 1;\nconst b = 2;\n```\n\n| Name |\n| - |\n| Milk |\n", undefined, undefined, writer);
    await select(editor, 7, 8);
    expect(container.querySelector(".page-toolbar")).toBeNull();

    const { doc } = editor.view.state;
    let cell = 0;
    doc.descendants((node, pos) => void (node.type.name === "table_cell" && (cell = pos)));
    await act(() => {
      editor.view.focus();
      editor.view.dispatch(editor.view.state.tr.setSelection(CellSelection.create(editor.view.state.doc, cell)));
    });
    expect(container.querySelector(".page-toolbar-ai")).not.toBeNull();
    expect(container.querySelector('.page-toolbar button[aria-label="Bold"]')).toBeNull();
  });

  test("⌘A on the page shows no toolbar: the whole page is for the chat", async () => {
    const { writer } = ai();
    const editor = await mount("First.\n\nSecond.\n", undefined, undefined, writer);
    await act(() => {
      editor.view.focus();
      editor.view.dispatch(editor.view.state.tr.setSelection(new AllSelection(editor.view.state.doc)));
    });
    expect(container.querySelector(".page-toolbar")).toBeNull();
  });

  test("in code without an AI there's no toolbar, as before", async () => {
    const editor = await mount("```js\nconst a = 1;\n```\n");
    await select(editor, 7, 8);
    expect(container.querySelector(".page-toolbar")).toBeNull();
  });

  test("a command's suggestion shows under its own bar, and Accept puts it in the page", async () => {
    const { writer, asked, answers } = ai();
    const editor = await mount("Some wrods here.\n", undefined, undefined, writer);
    await select(editor, 6, 11);
    await act(() => container.querySelector<HTMLButtonElement>(".page-toolbar-ai")!.click());
    expect([...container.querySelectorAll('[aria-label="Writing commands"] button')].map((b) => b.textContent)).toEqual([
      "Improve writing",
      "Fix spelling and grammar",
      "Shorten",
      "Make longer",
      "Change tone",
      "Ask AI…",
    ]);
    await click("Fix spelling and grammar");
    expect(asked).toEqual(["Fix the spelling, grammar and punctuation mistakes. Change nothing else: keep the wording as it is. | wrods"]);

    // The formatting toolbar gave way to the suggestion's bar.
    expect(container.querySelector('[aria-label="Formatting"]')).toBeNull();
    const bar = container.querySelector(".page-suggestion-bar")!;
    expect(bar.textContent).toContain("Fix spelling and grammar…");
    expect(button("Stop")).toBeDefined();
    expect(button("Accept")).toBeUndefined();

    await answers("words");
    expect(container.querySelector(".page-suggestion-new")?.textContent).toBe("words");
    await click("Accept");
    expect(editor.save()).toBe("Some words here.\n");
    expect(container.querySelector(".page-suggestion-bar")).toBeNull();
  });

  test("Discard brings the selection and its toolbar back", async () => {
    const { writer, answers } = ai();
    const editor = await mount("Some wrods here.\n", undefined, undefined, writer);
    await select(editor, 6, 11);
    await act(() => container.querySelector<HTMLButtonElement>(".page-toolbar-ai")!.click());
    await click("Shorten");
    await answers("w");
    await click("Discard");
    expect(editor.save()).toBeNull();
    expect(container.querySelector(".page-suggestion-bar")).toBeNull();
    expect(container.querySelector('[aria-label="Formatting"]')).not.toBeNull();
    expect(editor.view.state.selection).toMatchObject({ from: 6, to: 11 });
  });

  test("Change tone offers the tones, and Ask AI takes an instruction of your own", async () => {
    const { writer, asked, answers } = ai();
    const editor = await mount("Some words here.\n", undefined, undefined, writer);
    await select(editor, 1, 17);
    await act(() => container.querySelector<HTMLButtonElement>(".page-toolbar-ai")!.click());
    // Pointing at "Change tone" shows the tones beside it; pointing at another row hides them.
    const hover = (name: string) => act(() => void button(name)!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    expect(container.querySelector('[aria-label="Tones"]')).toBeNull();
    await hover("Change tone");
    expect([...container.querySelectorAll('[aria-label="Tones"] button')].map((b) => b.textContent)).toEqual([
      "Professional",
      "Casual",
      "Friendly",
      "Confident",
      "Straightforward",
    ]);
    // The writing commands stay where they are.
    expect(button("Shorten")).toBeDefined();
    await hover("Shorten");
    expect(container.querySelector('[aria-label="Tones"]')).toBeNull();
    await hover("Change tone");
    expect(container.querySelectorAll('[aria-label="Writing commands"] svg').length).toBeGreaterThanOrEqual(11);
    await click("Friendly");
    expect(asked[0]).toBe("Rewrite it in a friendly tone. Keep its meaning and about its length. | Some words here.");
    expect(container.querySelector(".page-suggestion-bar")!.textContent).toContain("Change tone…");
    await answers("A few words here!");
    await click("Discard");

    await act(() => container.querySelector<HTMLButtonElement>(".page-toolbar-ai")!.click());
    await click("Ask AI…");
    const input = container.querySelector<HTMLInputElement>(".page-toolbar input")!;
    expect(document.activeElement).toBe(input);
    // Nothing to ask yet.
    expect(button("Ask")!.disabled).toBe(true);
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Translate to Dutch");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(() => input.form!.requestSubmit());
    expect(asked[1]).toBe("Translate to Dutch | Some words here.");
    await answers("Een paar woorden hier.");
    await click("Accept");
    expect(editor.save()).toBe("Een paar woorden hier.\n");
  });

  test("a failure says why, and Close takes it away", async () => {
    const { writer, fails } = ai();
    const editor = await mount("Some words here.\n", undefined, undefined, writer);
    await select(editor, 6, 11);
    await act(() => container.querySelector<HTMLButtonElement>(".page-toolbar-ai")!.click());
    await click("Shorten");
    await fails("No AI is connected yet. Connect one in Settings › AI.");
    expect(container.querySelector(".page-suggestion-problem")?.textContent).toBe("No AI is connected yet. Connect one in Settings › AI.");
    expect(button("Accept")).toBeUndefined();
    await click("Close");
    expect(container.querySelector(".page-suggestion-bar")).toBeNull();
    expect(editor.save()).toBeNull();
  });
});

test("the slash menu filters, navigates and inserts", async () => {
  const editor = await mount("Intro.\n\nx\n");
  const { view } = editor;
  const end = view.state.doc.content.size - 1;
  await act(() => {
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    view.dispatch(view.state.tr.insertText("/head", end - 1, end));
  });
  const options = () => [...container.querySelectorAll(".page-slash-menu [role=option]")].map((o) => o.textContent);
  expect(options()).toEqual([
    "H1Heading 1#", "H2Heading 2##", "H3Heading 3###",
    "▸H1Toggle heading 1", "▸H2Toggle heading 2", "▸H3Toggle heading 3",
  ]);

  await press(editor, "ArrowDown");
  expect(container.querySelector(".page-slash-menu .active")?.textContent).toContain("Heading 2");
  await press(editor, "Enter");
  expect(container.querySelector(".page-slash-menu")).toBeNull();
  await act(() => view.dispatch(view.state.tr.insertText("New section")));
  expect(editor.save()).toBe("Intro.\n\n## New section\n");
});

test("/toggle offers the toggle list first, and /h2 the plain heading", async () => {
  const editor = await mount("Intro.\n\nx\n");
  const { view } = editor;
  const end = view.state.doc.content.size - 1;
  const options = () => [...container.querySelectorAll(".page-slash-menu [role=option] .page-menu-label")].map((o) => o.textContent);
  await act(() => {
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    view.dispatch(view.state.tr.insertText("/h2", end - 1, end));
  });
  expect(options()).toEqual(["Heading 2", "Toggle heading 2"]);
  await act(() => view.dispatch(view.state.tr.insertText("/toggle", view.state.selection.$from.start(), view.state.selection.from)));
  expect(options()).toEqual(["Toggle list", "Toggle heading 1", "Toggle heading 2", "Toggle heading 3"]);
  await press(editor, "Enter");
  await act(() => view.dispatch(view.state.tr.insertText("Steps")));
  expect(editor.save()).toBe("Intro.\n\n<details>\n<summary>Steps</summary>\n\n</details>\n");
});

test("Escape closes the slash menu", async () => {
  const editor = await mount("Intro.\n\nx\n");
  const { view } = editor;
  const end = view.state.doc.content.size - 1;
  await act(() => {
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    view.dispatch(view.state.tr.insertText("/", end - 1, end));
  });
  expect(container.querySelector(".page-slash-menu")).not.toBeNull();
  await press(editor, "Escape");
  expect(container.querySelector(".page-slash-menu")).toBeNull();
});

test("/image asks for image files and puts them in place of the line", async () => {
  const chooser = { input: null as HTMLInputElement | null };
  const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
    chooser.input = this;
  });
  const names: string[] = [];
  const editor = await mount("Intro.\n\nx\n", undefined, async (f) => (names.push(f.name), `assets/${f.name}`));
  const { view } = editor;
  const end = view.state.doc.content.size - 1;
  await act(() => {
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    view.dispatch(view.state.tr.insertText("/ima", end - 1, end));
  });
  const options = () => [...container.querySelectorAll(".page-slash-menu [role=option] .page-menu-label")].map((o) => o.textContent);
  expect(options()).toEqual(["Image"]);
  await press(editor, "Enter");
  const input = chooser.input!;
  expect(input.type).toBe("file");
  expect(input.accept).toBe("image/*");
  const files = [new File(["x"], "photo.png", { type: "image/png" }), new File(["x"], "notes.txt", { type: "text/plain" })];
  Object.defineProperty(input, "files", { value: files });
  await act(async () => {
    input.dispatchEvent(new Event("change"));
  });
  expect(names).toEqual(["photo.png"]);
  expect(editor.save()).toBe("Intro.\n\n![](assets/photo.png)\n");
  click.mockRestore();
});

test("the slash menu has no Image where images can't be added", async () => {
  const editor = await mount("Intro.\n\nx\n");
  const { view } = editor;
  const end = view.state.doc.content.size - 1;
  await act(() => {
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    view.dispatch(view.state.tr.insertText("/ima", end - 1, end));
  });
  expect(container.querySelector(".page-slash-menu")).toBeNull();
  expect(editor.commands.setBlock("image")).toBe(false);
});

describe("the emoji menu", () => {
  const EMOJI = [
    { emoji: "🎉", name: "party popper" },
    { emoji: "🥳", name: "partying face" },
    { emoji: "👍", name: "thumbs up" },
    { emoji: "🐶", name: "dog face" },
  ];
  const findEmoji = (query: string) => EMOJI.filter((e) => e.name.split(" ").some((w) => w.startsWith(query)));
  const options = () => [...container.querySelectorAll(".page-emoji-menu [role=option]")].map((o) => o.textContent);
  const active = () => container.querySelector(".page-emoji-menu .active")?.getAttribute("aria-label");

  async function mountWithEmoji(markdown: string): Promise<PageEditor> {
    newContainer();
    let editor!: PageEditor;
    await act(async () => {
      createRoot(container).render(<PageEditorView markdown={markdown} findEmoji={findEmoji} onReady={(ed) => (editor = ed)} />);
    });
    await act(async () => {});
    const { view } = editor;
    await act(() => {
      view.focus();
      view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    });
    return editor;
  }
  const type = (editor: PageEditor, text: string) => act(() => editor.view.dispatch(editor.view.state.tr.insertText(text)));

  test("offers only the emoji from one letter on, a grid to move through, and puts the chosen one in", async () => {
    const editor = await mountWithEmoji("Done\n");
    await type(editor, " :p");
    expect(options()).toEqual(["😛", "🎉", "🥳"]); // ":P" first
    await type(editor, "art");
    expect(options()).toEqual(["🎉", "🥳"]);
    expect(container.querySelector(".page-emoji-menu [role=option]")?.getAttribute("title")).toBe("party popper");
    await press(editor, "ArrowRight");
    expect(active()).toBe("partying face");
    await press(editor, "ArrowDown"); // no row below: stays
    expect(active()).toBe("partying face");
    await press(editor, "Enter");
    expect(container.querySelector(".page-emoji-menu")).toBeNull();
    expect(editor.save()).toBe("Done 🥳\n");
  });

  test("an emoticon offers its emoji; a space leaves it as text, ⌘Z after choosing gives it back", async () => {
    const editor = await mountWithEmoji("Done\n");
    await type(editor, " :)");
    expect(options()).toEqual(["🙂"]);
    await type(editor, " ok ;)");
    expect(options()).toEqual(["😉"]);
    await press(editor, "Enter");
    expect(editor.save()).toBe("Done :) ok 😉\n");
    await act(() => undo(editor.view.state, editor.view.dispatch));
    expect(editor.save()).toBe("Done :) ok ;)\n");
  });

  test("Escape closes it until the ':' is gone; no match, no menu", async () => {
    const editor = await mountWithEmoji("Done\n");
    await type(editor, " :thu");
    expect(options()).toEqual(["👍"]);
    await press(editor, "Escape");
    expect(container.querySelector(".page-emoji-menu")).toBeNull();
    await type(editor, " :zzz");
    expect(container.querySelector(".page-emoji-menu")).toBeNull();
  });

  test("the slash menu's Emoji opens it with every emoji", async () => {
    const editor = await mountWithEmoji("Intro.\n\nx\n");
    const { view } = editor;
    await act(() => view.dispatch(view.state.tr.insertText("/emo", view.state.selection.from - 1, view.state.selection.from)));
    expect([...container.querySelectorAll(".page-slash-menu .page-menu-label")].map((o) => o.textContent)).toEqual(["Emoji"]);
    await press(editor, "Enter");
    expect(options()).toEqual(["🎉", "🥳", "👍", "🐶"]);
    await type(editor, "d");
    expect(options()).toEqual(["😄", "🐶"]); // ":D" first
    await press(editor, "ArrowRight");
    await press(editor, "Enter");
    expect(editor.save()).toBe("Intro.\n\n🐶\n");
  });
});

test("clicking a link opens it; with a selection it doesn't", async () => {
  const opened: string[] = [];
  const editor = await mount("See [the docs](https://example.com/docs) here.\n", (href) => opened.push(href));
  const link = container.querySelector<HTMLAnchorElement>(".ProseMirror a")!;
  window.getSelection()!.collapse(link.firstChild, 2);
  await act(() => link.click());
  expect(opened).toEqual(["https://example.com/docs"]);

  // Dragging across the link selects it, to edit it.
  window.getSelection()!.setBaseAndExtent(link.firstChild!, 0, link.firstChild!, 3);
  await act(() => link.click());
  expect(opened).toHaveLength(1);
  expect(editor.save()).toBeNull();
});

test("resting on a link shows a box to copy or edit it; editing can change the text or remove the link", async () => {
  const opened: string[] = [];
  const editor = await mount("See [docs](https://x.org) here.\n", (href) => opened.push(href));
  const hover = async () => {
    const link = container.querySelector<HTMLAnchorElement>(".ProseMirror a")!;
    await act(async () => {
      link.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 400));
    });
    return container.querySelector<HTMLElement>(".page-link-popover")!;
  };
  const button = (box: HTMLElement, label: string) =>
    [...box.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent === label)!;
  const type = (input: HTMLInputElement, value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  let box = await hover();
  expect(box.querySelector(".page-link-address")?.textContent).toBe("https://x.org");
  expect([...box.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Copy link", "Edit link"]);
  await act(() => box.querySelector<HTMLAnchorElement>(".page-link-address")!.click());
  expect(opened).toEqual(["https://x.org"]);

  box = await hover();
  await act(() => button(box, "Edit link").click());
  const text = box.querySelector<HTMLInputElement>('input[aria-label="Link text"]')!;
  const href = box.querySelector<HTMLInputElement>('input[aria-label="Link address"]')!;
  expect([text.value, href.value]).toEqual(["docs", "https://x.org"]);
  await type(text, "the docs");
  await type(href, "https://y.org");
  await act(() => href.form!.requestSubmit());
  expect(editor.save()).toBe("See [the docs](https://y.org) here.\n");

  box = await hover();
  await act(() => button(box, "Edit link").click());
  await act(() => button(box, "Remove link").click());
  expect(editor.save()).toBe("See the docs here.\n");
  expect(container.querySelector(".page-link-popover")).toBeNull();
});

test("a link the app previews shows its preview instead of the address, and opens on a click", async () => {
  newContainer();
  const opened: string[] = [];
  const preview = (href: string) => (href.endsWith("page.md") ? <span className="card">The plan</span> : null);
  await act(async () => {
    createRoot(container).render(
      <PageEditorView markdown={"See [Plan](../p1/page.md) and [docs](https://x.org).\n"} renderLinkPreview={preview} onOpenLink={(h) => opened.push(h)} />,
    );
  });
  await act(async () => {});
  const hover = async (index: number) => {
    await act(async () => {
      container.querySelectorAll(".ProseMirror a")[index].dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 400));
    });
    return container.querySelector<HTMLElement>(".page-link-popover")!;
  };

  let box = await hover(0);
  expect(box.querySelector(".card")?.textContent).toBe("The plan");
  expect(box.querySelector(".page-link-address")).toBeNull();
  expect(box.querySelector('[aria-label="Edit link"]')).toBeNull();
  await act(() => box.querySelector("button")!.click());
  expect(opened).toEqual(["../p1/page.md"]);

  box = await hover(1);
  expect(box.querySelector(".page-link-address")?.textContent).toBe("https://x.org");
});

test("the link box saves addresses that aren't full URLs", async () => {
  const editor = await mount("See [docs](www.example.com) here.\n");
  const link = container.querySelector<HTMLAnchorElement>(".ProseMirror a")!;
  await act(async () => {
    link.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
  });
  await act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Edit link"]')!.click());
  const text = container.querySelector<HTMLInputElement>('input[aria-label="Link text"]')!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(text, "the docs");
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(() => container.querySelector<HTMLButtonElement>(".page-link-save")!.click());
  expect(editor.save()).toBe("See [the docs](www.example.com) here.\n");
});
