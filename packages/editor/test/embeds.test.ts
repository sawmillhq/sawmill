import { describe, expect, test } from "vitest";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { askForEmbedLink, changeEmbed, closeEmbedQuestion, createPageEditor, embedFor, embedQuestion, embedToLink, insertEmbed } from "../src/index.ts";

const open = (markdown: string) => createPageEditor({ root: document.createElement("div"), markdown });
const frames = (dom: HTMLElement) => Array.from(dom.querySelectorAll("iframe")).map((f) => f.getAttribute("src"));

describe("embedFor", () => {
  test.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://sawmill.so/embed/youtube#v=dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?t=1m30s", "https://sawmill.so/embed/youtube#v=dQw4w9WgXcQ&start=90"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42", "https://sawmill.so/embed/youtube#v=dQw4w9WgXcQ&start=42"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://sawmill.so/embed/youtube#v=dQw4w9WgXcQ"],
    ["http://vimeo.com/76979871", "https://player.vimeo.com/video/76979871"],
    ["https://vimeo.com/76979871/a1b2c3d4e5", "https://player.vimeo.com/video/76979871?h=a1b2c3d4e5"],
    ["https://www.loom.com/share/0281766fa2d04bb788eaf19e65135184?sid=x", "https://www.loom.com/embed/0281766fa2d04bb788eaf19e65135184"],
    [
      "https://www.figma.com/design/AbC123/Storyboard?node-id=1-2",
      "https://embed.figma.com/design/AbC123/Storyboard?node-id=1-2&embed-host=sawmill",
    ],
    ["https://docs.google.com/document/d/1aB-c_D/edit?usp=sharing", "https://docs.google.com/document/d/1aB-c_D/preview"],
    ["https://docs.google.com/spreadsheets/d/1aB/edit#gid=0", "https://docs.google.com/spreadsheets/d/1aB/preview"],
    ["https://docs.google.com/presentation/d/1aB/edit", "https://docs.google.com/presentation/d/1aB/preview"],
    ["https://drive.google.com/file/d/1aB/view", "https://drive.google.com/file/d/1aB/preview"],
  ])("%s", (href, src) => {
    expect(embedFor(href)?.src).toBe(src);
  });

  test.each([
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/@channel",
    "https://vimeo.com/channels/staffpicks",
    "https://www.figma.com/files/recents",
    "https://docs.google.com/forms/d/1aB/viewform",
    "javascript:alert(1)//youtu.be/dQw4w9WgXcQ",
    "../abc/page.md",
  ])("not %s", (href) => {
    expect(embedFor(href)).toBeNull();
  });
});

const YOUTUBE = "https://youtu.be/dQw4w9WgXcQ";
const YOUTUBE_FRAME = "https://sawmill.so/embed/youtube#v=dQw4w9WgXcQ";

/** Pastes `text` at the cursor, as the clipboard would. */
function paste(view: EditorView, text: string) {
  const clipboardData = { files: null, types: ["text/plain"], getData: (type: string) => (type === "text/plain" ? text : "") };
  const event = Object.assign(new Event("paste"), { clipboardData }) as unknown as ClipboardEvent;
  view.someProp("handlePaste", (f) => f(view, event, view.state.doc.slice(0, 0), false));
}

/** Puts the cursor at the end of the page's last line. */
function toEnd(view: EditorView) {
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(view.state.doc.content.size - 1))));
}

/** Changes the page somewhere else, so it's saved. */
function touch(view: EditorView) {
  view.dispatch(view.state.tr.insertText("!", 2));
}

describe("embeds", () => {
  test("are their link under an embed comment, read without changing the page", async () => {
    const editor = await open(`Watch this:\n\n<!-- embed -->\n\n<${YOUTUBE}>\n`);
    expect(frames(editor.view.dom)).toEqual([YOUTUBE_FRAME]);
    expect(editor.view.dom.querySelector("p a")).toBeNull(); // the embed takes the link's place
    expect(editor.save()).toBeNull();
    touch(editor.view);
    expect(editor.save()).toBe(`W!atch this:\n\n<!-- embed -->\n\n<${YOUTUBE}>\n`);
    await editor.destroy();
  });

  test("may open windows and fill the screen, but not leave the page", async () => {
    const editor = await open(`<!-- embed -->\n\n<${YOUTUBE}>\n`);
    const frame = editor.view.dom.querySelector("iframe")!;
    const sandbox = frame.getAttribute("sandbox")!.split(" ");
    // New windows open in the browser (the app's new_windows.rs).
    expect(sandbox).toEqual(expect.arrayContaining(["allow-scripts", "allow-popups", "allow-popups-to-escape-sandbox"]));
    expect(sandbox.filter((flag) => flag.startsWith("allow-top-navigation"))).toEqual([]);
    expect(frame.allow).toContain("fullscreen");
    await editor.destroy();
  });

  test("keep their width", async () => {
    const editor = await open(`<!-- embed: 480px -->\nhttps://vimeo.com/76979871\n\nEnd.\n`);
    const embed = editor.view.dom.querySelector<HTMLElement>(".page-embed")!;
    expect(embed.style.width).toBe("480px");
    const { view } = editor;
    view.dispatch(view.state.tr.setNodeAttribute(0, "width", 320));
    expect(embed.style.width).toBe("320px");
    expect(editor.save()).toBe("<!-- embed: 320px -->\n\n<https://vimeo.com/76979871>\n\nEnd.\n");
    view.dispatch(view.state.tr.setNodeAttribute(0, "width", null));
    expect(editor.save()).toBe("<!-- embed -->\n\n<https://vimeo.com/76979871>\n\nEnd.\n");
    await editor.destroy();
  });

  test("a link without the comment stays a link, and a comment without a link it can embed stays a comment", async () => {
    const markdown = `Text.\n\n<${YOUTUBE}>\n\n<!-- embed -->\n\n<https://example.com/>\n`;
    const editor = await open(markdown);
    expect(frames(editor.view.dom)).toEqual([]);
    touch(editor.view);
    expect(editor.save()).toBe(markdown.replace("Text.", "T!ext."));
    await editor.destroy();
  });

  test("go in lists and callouts too", async () => {
    const markdown = "- Item\n\n  <!-- embed -->\n\n  <https://vimeo.com/76979871>\n\n> [!NOTE]\n> <!-- embed -->\n>\n> <https://www.loom.com/share/abc123>\n";
    const editor = await open(markdown);
    expect(frames(editor.view.dom)).toEqual(["https://player.vimeo.com/video/76979871", "https://www.loom.com/embed/abc123"]);
    touch(editor.view);
    const saved = editor.save()!;
    const again = await open(saved);
    expect(frames(again.view.dom)).toEqual(["https://player.vimeo.com/video/76979871", "https://www.loom.com/embed/abc123"]);
    await Promise.all([editor.destroy(), again.destroy()]);
  });

  test("a pasted link that can be embedded is a link, and the editor asks", async () => {
    const editor = await open("Intro.\n");
    const { view } = editor;
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
    toEnd(view);
    paste(view, ` ${YOUTUBE}\n`);
    const question = embedQuestion(view.state);
    expect(question).toMatchObject({ kind: "pasted", url: YOUTUBE });
    expect(frames(view.dom)).toEqual([]);
    expect(editor.save()).toBe(`Intro.\n\n<${YOUTUBE}>\n`);
    // "Embed": the embed takes the line's place.
    if (question?.kind !== "pasted") throw new Error("no question");
    insertEmbed(view, question.url, question.from, question.to);
    expect(embedQuestion(view.state)).toBeNull();
    expect(frames(view.dom)).toEqual([YOUTUBE_FRAME]);
    expect(editor.save()).toBe(`Intro.\n\n<!-- embed -->\n\n<${YOUTUBE}>\n`);
    await editor.destroy();
  });

  test("keeping the link, or typing on, leaves the link", async () => {
    const editor = await open("Intro.\n");
    const { view } = editor;
    toEnd(view);
    paste(view, YOUTUBE);
    expect(embedQuestion(view.state)).not.toBeNull();
    closeEmbedQuestion(view);
    expect(embedQuestion(view.state)).toBeNull();
    view.dispatch(view.state.tr.insertText(" and "));
    paste(view, YOUTUBE);
    view.dispatch(view.state.tr.insertText("."));
    expect(embedQuestion(view.state)).toBeNull();
    expect(editor.save()).toBe(`Intro.<${YOUTUBE}> and <${YOUTUBE}>.\n`);
    await editor.destroy();
  });

  test("embedding a link pasted amid text puts the embed after its block", async () => {
    const editor = await open("- See  here.\n");
    const { view } = editor;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 7)));
    paste(view, YOUTUBE);
    const question = embedQuestion(view.state);
    if (question?.kind !== "pasted") throw new Error("no question");
    insertEmbed(view, question.url, question.from, question.to);
    expect(editor.save()).toBe(`- See  here.\n\n<!-- embed -->\n\n<${YOUTUBE}>\n`);
    await editor.destroy();
  });

  test("other links paste as usual", async () => {
    const editor = await open("Intro.\n");
    toEnd(editor.view);
    paste(editor.view, "https://example.com/");
    expect(embedQuestion(editor.view.state)).toBeNull();
    paste(editor.view, `Watch ${YOUTUBE}`);
    expect(embedQuestion(editor.view.state)).toBeNull();
    await editor.destroy();
  });

  test("\"Video\" asks for a link, and puts the embed on the empty line", async () => {
    const editor = await open("Intro.\n");
    const { view, commands } = editor;
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
    toEnd(view);
    view.dispatch(view.state.tr.insertText("/vid"));
    expect(commands.runSlash("video")).toBe(true);
    const question = embedQuestion(view.state);
    expect(question).toMatchObject({ kind: "video" });
    if (question?.kind !== "video") throw new Error("no question");
    insertEmbed(view, "https://vimeo.com/76979871", question.pos);
    expect(editor.save()).toBe("Intro.\n\n<!-- embed -->\n\n<https://vimeo.com/76979871>\n");
    await editor.destroy();
  });

  test("have tools to copy, open or change their link, or turn back into it", async () => {
    const editor = await open(`<!-- embed: 480px -->\n\n<${YOUTUBE}>\n\nEnd.\n`);
    const { view } = editor;
    const tools = view.dom.querySelector(".page-embed .page-image-tools")!;
    expect(Array.from(tools.children).map((tool) => tool.getAttribute("aria-label"))).toEqual([
      "Copy link",
      "Open in browser",
      "Change link",
      "Turn into link",
    ]);
    // A link, which the editor opens as it opens any.
    expect(tools.querySelector("a")!.getAttribute("href")).toBe(YOUTUBE);

    tools.querySelector<HTMLButtonElement>('[aria-label="Change link"]')!.click();
    expect(embedQuestion(view.state)).toEqual({ kind: "change", pos: 0, url: YOUTUBE });
    // A link that can't be embedded changes nothing.
    expect(changeEmbed(view, 0, "https://example.com/")).toBe(false);
    expect(changeEmbed(view, 0, "https://vimeo.com/76979871")).toBe(true);
    expect(embedQuestion(view.state)).toBeNull();
    expect(frames(view.dom)).toEqual(["https://player.vimeo.com/video/76979871"]);
    expect(tools.querySelector("a")!.getAttribute("href")).toBe("https://vimeo.com/76979871");
    // It keeps its width.
    expect(editor.save()).toBe("<!-- embed: 480px -->\n\n<https://vimeo.com/76979871>\n\nEnd.\n");

    expect(embedToLink(view, 0)).toBe(true);
    expect(frames(view.dom)).toEqual([]);
    expect(editor.save()).toBe("<https://vimeo.com/76979871>\n\nEnd.\n");
    // The cursor is after the link, and what's typed there isn't part of it.
    view.dispatch(view.state.tr.insertText(" here"));
    expect(editor.save()).toBe("<https://vimeo.com/76979871> here\n\nEnd.\n");
    await editor.destroy();
  });

  test("an embed in a list turns back into its link in the list", async () => {
    const editor = await open("- Item\n\n  <!-- embed -->\n\n  <https://vimeo.com/76979871>\n");
    const { view } = editor;
    let pos = -1;
    view.state.doc.descendants((node, at) => {
      if (node.type.name === "embed") pos = at;
    });
    askForEmbedLink(view, pos);
    expect(embedQuestion(view.state)).toMatchObject({ kind: "change", pos });
    closeEmbedQuestion(view);
    expect(embedToLink(view, pos)).toBe(true);
    expect(editor.save()).toBe("- Item\n\n  <https://vimeo.com/76979871>\n");
    await editor.destroy();
  });
});
