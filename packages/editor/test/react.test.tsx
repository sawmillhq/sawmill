import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, test } from "vitest";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { PageEditor } from "../src/index.ts";
import { type IconPickerProps, PageEditorView } from "../src/react/index.ts";
import { container, mount, newContainer, press } from "./reactMount.tsx";

test("mounts exactly one editor under StrictMode", async () => {
  await mount("# Title\n\nBody text.\n");
  expect(container.querySelectorAll(".ProseMirror")).toHaveLength(1);
  expect(container.querySelector("h1")?.textContent).toBe("Title");
});

test("the toolbar appears on a selection and formats it", async () => {
  const editor = await mount("Some words here.\n");
  const { view } = editor;
  await act(() => {
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 6, 11)));
  });
  const bold = container.querySelector<HTMLButtonElement>('.page-toolbar button[aria-label="Bold"]');
  expect(bold).not.toBeNull();
  await act(() => bold!.click());
  expect(editor.save()).toBe("Some **words** here.\n");
  expect(bold!.getAttribute("aria-pressed")).toBe("true");
});

test("the toolbar colours the selection's text and background, each from its own button", async () => {
  const editor = await mount("Some words here.\n");
  const { view } = editor;
  await act(() => {
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 6, 11)));
  });
  const button = (label: string) => container.querySelector<HTMLButtonElement>(`.page-toolbar button[aria-label="${label}"]`)!;
  const pick = (label: string) =>
    [...container.querySelectorAll<HTMLButtonElement>(".page-color-menu button")].find((b) => b.textContent?.includes(label))!;
  await act(() => button("Text colour").click());
  expect(container.querySelector(".page-color-menu")?.getAttribute("aria-label")).toBe("Text colour");
  await act(() => pick("Red").click());
  expect(editor.save()).toBe('Some <span color="red">words</span> here.\n');
  expect(container.querySelector(".page-color-menu")).toBeNull();

  await act(() => button("Background").click());
  expect(container.querySelector(".page-color-menu")?.getAttribute("aria-label")).toBe("Background");
  expect(container.querySelector('.page-color-menu [aria-checked="true"]')?.textContent).toContain("Default");
  await act(() => pick("Yellow").click());
  expect(editor.save()).toBe('Some <span color="red"><span color="yellow_bg">words</span></span> here.\n');

  await act(() => button("Text colour").click());
  expect(container.querySelector('.page-color-menu [aria-checked="true"]')?.textContent).toContain("Red");
  await act(() => pick("Default").click());
  expect(editor.save()).toBe('Some <span color="yellow_bg">words</span> here.\n');
});

describe("dropping image files", () => {
  const drag = async (type: string, files: File[], x = 0, y = 10) => {
    const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperties(event, {
      dataTransfer: { value: { types: ["Files"], files, dropEffect: "none" } },
      clientX: { value: x },
      clientY: { value: y },
    });
    await act(() => void document.body.dispatchEvent(event));
    return event;
  };

  test("shows where they go, and puts them there", async () => {
    const added: string[] = [];
    const editor = await mount("A.\n\nB.\n", undefined, async (f) => (added.push(f.name), `assets/${f.name}`));
    const file = new File(["x"], "photo.png", { type: "image/png" });
    // jsdom has no layout: every block is at the top, so this is below them all.
    const over = await drag("dragover", [file]);
    expect(over.defaultPrevented).toBe(true);
    expect(container.querySelector(".page-block-drop")).not.toBeNull();
    const dropped = await drag("drop", [file]);
    expect(dropped.defaultPrevented).toBe(true);
    expect(container.querySelector(".page-block-drop")).toBeNull();
    await act(async () => {});
    expect(added).toEqual(["photo.png"]);
    expect(editor.save()).toBe("A.\n\nB.\n\n![](assets/photo.png)\n");
  });

  test("aren't taken beside the text's column", async () => {
    await mount("A.\n", undefined, async () => "assets/x.png");
    const over = await drag("dragover", [], 500);
    expect(over.defaultPrevented).toBe(false);
    expect(container.querySelector(".page-block-drop")).toBeNull();
  });
});

describe("conflict blocks", () => {
  const PAGE =
    'intro\n\n<!-- sync-conflict:start -->\n\n<!-- sync-conflict:version person="Anna" device="Laptop" -->\n\nmine\n\n' +
    '<!-- sync-conflict:version person="Ben" device="Desktop" -->\n\ntheirs\n\n<!-- sync-conflict:end -->\n\noutro\n';

  async function mountAs(person: string): Promise<{ editor: PageEditor; as: (person: string) => Promise<void> }> {
    newContainer();
    const root = createRoot(container);
    let ready!: (editor: PageEditor) => void;
    const editor = new Promise<PageEditor>((resolve) => (ready = resolve));
    const render = (who: string) =>
      act(async () => root.render(<PageEditorView markdown={PAGE} onReady={ready} reader={{ person: who, device: "Laptop" }} />));
    await render(person);
    return { editor: await editor, as: render };
  }

  const labels = () => [...container.querySelectorAll(".page-conflict-version")].map((bar) => bar.getAttribute("data-label"));

  test("each block gets a frame, and the reader's version says You", async () => {
    const { editor, as } = await mountAs("Anna");
    await act(async () => {});
    expect(container.querySelectorAll(".page-conflict-frame")).toHaveLength(1);
    expect(labels()).toEqual(["You · Laptop", "Ben · Desktop"]);

    // Someone else signs in on this device.
    await as("Ben");
    expect(labels()).toEqual(["Anna · Laptop", "You · Desktop"]);
    expect(editor.dirty).toBe(false);

    await act(() => container.querySelectorAll<HTMLButtonElement>(".page-conflict-keep")[1].click());
    expect(container.querySelectorAll(".page-conflict-frame")).toHaveLength(0);
    expect(editor.save()).toBe("intro\n\nmine\n\noutro\n");
  });
});

test("an image's Expand button shows it across the window until Escape", async () => {
  const editor = await mount("![The view](assets/a.png)\n", undefined, async () => "assets/b.png");
  const frame = container.querySelector(".page-image")!;
  expect(frame.querySelector('button[title="Crop"]')).not.toBeNull();
  act(() => frame.querySelector<HTMLButtonElement>('button[title="Expand"]')!.click());
  const viewer = container.querySelector<HTMLElement>(".page-image-viewer")!;
  // jsdom loads no images, so the image itself isn't there to look at.
  expect(viewer.querySelector(".page-image-viewer-caption")?.textContent).toBe("The view");
  expect(viewer.querySelector('[aria-label="Next image"]')).toBeNull(); // only one image
  expect(document.activeElement).toBe(viewer); // keys don't reach the page
  act(() => viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(container.querySelector(".page-image-viewer")).toBeNull();
  expect(editor.save()).toBeNull();
});

test("a diagram's Expand button shows it across the window until Escape", async () => {
  const editor = await mount("Intro\n\n```mermaid\ngraph TD\n  A --> B\n```\n");
  const block = container.querySelector<HTMLElement>(".page-diagram-block")!;
  const expand = block.querySelector<HTMLButtonElement>('.page-code-header button[title="Expand"]')!;
  expect(block.querySelector('.page-code-header button[title="Download"]')).not.toBeNull();
  const viewer = () => container.querySelector<HTMLElement>(".page-diagram-viewer");
  // Mermaid may not have drawn it yet, and there's nothing to show until it has.
  block.querySelector(".page-diagram-svg")?.remove();
  act(() => expand.click());
  expect(viewer()).toBeNull();
  block.querySelector(".page-drawing")!.insertAdjacentHTML("afterbegin", '<div class="page-diagram-svg"><svg viewBox="0 0 120 60"></svg></div>');
  act(() => expand.click());
  expect(viewer()?.getAttribute("aria-label")).toBe("Diagram");
  expect(viewer()!.querySelector('[aria-label="Download"]')).not.toBeNull();
  expect(document.activeElement).toBe(viewer());
  expect(block.classList.contains("showing-code")).toBe(false);
  act(() => viewer()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(viewer()).toBeNull();
  expect(editor.save()).toBeNull();
});

test("the crop dialog opens from an image and cancels without changes", async () => {
  const editor = await mount("![](assets/a.png)\n", undefined, async () => "assets/b.png");
  act(() => container.querySelector<HTMLButtonElement>('.page-image button[title="Crop"]')!.click());
  const cropper = container.querySelector(".page-image-cropper")!;
  expect(cropper.querySelectorAll(".page-image-crop-handle")).toHaveLength(8);
  expect(cropper.querySelector("[role=heading]")?.textContent).toBe("Crop image");
  act(() => [...cropper.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!.click());
  expect(container.querySelector(".page-image-cropper")).toBeNull();
  expect(editor.save()).toBeNull();
});

test("cropping again starts from the crop shown, on the whole image", async () => {
  const editor = await mount("![|300](assets/a.png#xywh=percent:10,20,50,50)\n");
  act(() => container.querySelector<HTMLButtonElement>('.page-image button[title="Crop"]')!.click());
  const cropper = container.querySelector(".page-image-cropper")!;
  expect(cropper.querySelector("img")?.getAttribute("src")).toBe("assets/a.png");
  const box = cropper.querySelector<HTMLElement>(".page-image-crop-box")!.style;
  expect([box.left, box.top, box.width, box.height]).toEqual(["10%", "20%", "50%", "50%"]);
  // Reset (in the shape menu), then Save: the link goes back to the plain file, and the width stays.
  act(() => cropper.querySelector<HTMLButtonElement>(".page-image-crop-shape-button")!.click());
  const menu = cropper.querySelector(".page-image-crop-menu")!;
  expect([...menu.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
    "Freeform", "Square", "Circle", "4:3", "16:9", "Reset",
  ]);
  act(() => [...menu.querySelectorAll("button")].find((b) => b.textContent === "Reset")!.click());
  expect(cropper.querySelector(".page-image-crop-menu")).toBeNull();
  act(() => cropper.querySelector<HTMLButtonElement>(".page-image-crop-save")!.click());
  expect(container.querySelector(".page-image-cropper")).toBeNull();
  expect(editor.save()).toBe("![|300](assets/a.png)\n");
});

test("the image viewer goes to the page's other images and zooms", async () => {
  const downloaded: string[] = [];
  newContainer();
  let ready!: (editor: PageEditor) => void;
  const made = new Promise<PageEditor>((resolve) => (ready = resolve));
  await act(async () => {
    createRoot(container).render(
      <PageEditorView
        markdown={"![First](assets/a.png)\n\nText.\n\n![Second](assets/b.png#xywh=percent:0,0,50,50)\n"}
        onReady={ready}
        downloadImage={(src) => downloaded.push(src)}
      />,
    );
  });
  await made;
  const press = (label: string) =>
    act(() => container.querySelector<HTMLButtonElement>(`.page-image-viewer [aria-label="${label}"]`)!.click());
  act(() => container.querySelector<HTMLButtonElement>('.page-image button[title="Expand"]')!.click());
  const caption = () => container.querySelector(".page-image-viewer-caption")?.textContent;
  expect(caption()).toBe("First");
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Previous image"]')!.disabled).toBe(true);
  press("Next image");
  expect(caption()).toBe("Second");
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Next image"]')!.disabled).toBe(true);
  const zoom = () => container.querySelector(".page-image-viewer-zoom")!.textContent;
  press("Zoom in");
  press("Zoom in");
  expect(zoom()).toBe("200%");
  act(() =>
    container.querySelector(".page-image-viewer")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })),
  );
  expect(caption()).toBe("First");
  expect(zoom()).toBe("100%"); // each image starts fitted to the window
  press("Zoom out");
  expect(zoom()).toBe("75%");
  press("Download");
  expect(downloaded).toEqual(["assets/a.png"]);
  press("Close");
  expect(container.querySelector(".page-image-viewer")).toBeNull();
});

describe("callout icon picker", () => {
  test("the callout's menu opens the app's picker under its icon, and what's picked is its icon", async () => {
    newContainer();
    let editor!: PageEditor;
    let picker!: IconPickerProps;
    await act(async () => {
      createRoot(container).render(
        <PageEditorView
          markdown={"> [!TIP]\n> Text.\n"}
          onReady={(ed) => (editor = ed)}
          renderIconPicker={(props) => {
            picker = props;
            return <div className="app-picker" />;
          }}
        />,
      );
    });
    const icon = container.querySelector(".page-callout-icon")!;
    await act(() => {
      icon.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await act(() => {
      container.querySelector(".page-callout-pick")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(container.querySelector(".app-picker")).not.toBeNull();
    expect(picker.anchor).toBe(icon);
    expect(picker.icon).toBeNull();
    await act(() => picker.onPick("🎬"));
    expect(container.querySelector(".app-picker")).toBeNull();
    expect(editor.save()).toBe("> [!🎬]\n> Text.\n");
    await act(() => {
      icon.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await act(() => {
      container.querySelector(".page-callout-pick")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(picker.icon).toBe("🎬");
    await act(() => picker.onPick(null)); // Remove
    expect(editor.save()).toBe("> [!NOTE]\n> Text.\n");
  });
});

describe("the page link menu", () => {
  const PAGES = [
    { title: "Road map", href: "../road/page.md" },
    { title: "Reading list", href: "../reading/page.md" },
    { title: "Hiring plan", href: "../hiring/page.md" },
  ];
  const options = () => [...container.querySelectorAll(".page-link-menu [role=option]")].map((o) => o.textContent);
  let created: string[];
  let opened: string[];

  async function mountWithPages(markdown: string): Promise<PageEditor> {
    created = [];
    opened = [];
    const pageLinks = {
      find: (query: string) => PAGES.filter((p) => p.title.toLowerCase().includes(query.toLowerCase())),
      create: async (title: string) => {
        created.push(title);
        return "../new/page.md";
      },
    };
    newContainer();
    let editor!: PageEditor;
    await act(async () => {
      createRoot(container).render(<PageEditorView markdown={markdown} pageLinks={pageLinks} onOpenLink={(href) => opened.push(href)} onReady={(ed) => (editor = ed)} />);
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

  test("offers every page after [[, fewer as a title is typed, and links the chosen one", async () => {
    const editor = await mountWithPages("See\n");
    await type(editor, " [[");
    expect(options()).toEqual(["Road map", "Reading list", "Hiring plan"]);
    await type(editor, "r");
    expect(options()).toEqual(["Road map", "Reading list", "Hiring plan", "New page “r”"]);
    await type(editor, "ead");
    expect(options()).toEqual(["Reading list", "New page “read”"]);
    await press(editor, "Enter");
    expect(container.querySelector(".page-link-menu")).toBeNull();
    expect(editor.save()).toBe("See [Reading list](../reading/page.md)\n");
  });

  test("New page makes one with the typed title and links to it; none when a page has that title", async () => {
    const editor = await mountWithPages("See\n");
    await type(editor, " [[Road map");
    expect(options()).toEqual(["Road map"]);
    await type(editor, "s");
    expect(options()).toEqual(["New page “Road maps”"]);
    await act(async () => void (await press(editor, "Enter")));
    expect(created).toEqual(["Road maps"]);
    expect(editor.save()).toBe("See [Road maps](../new/page.md)\n");
  });

  test("an embed's Open in browser opens its link, also while the embed is selected", async () => {
    const editor = await mountWithPages("<!-- embed -->\n\n<https://vimeo.com/76979871>\n");
    const { view } = editor;
    await act(() => view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0))));
    await act(() => container.querySelector<HTMLAnchorElement>('.page-embed [aria-label="Open in browser"]')!.click());
    expect(opened).toEqual(["https://vimeo.com/76979871"]);
  });

  const slashLabels = () => [...container.querySelectorAll(".page-slash-menu .page-menu-label")].map((o) => o.textContent);
  const slash = (editor: PageEditor, query: string) => {
    const { view } = editor;
    return act(() => view.dispatch(view.state.tr.insertText(query, view.state.selection.from - 1, view.state.selection.from)));
  };

  test("the slash menu's Link to page opens the menu of pages", async () => {
    const editor = await mountWithPages("Intro.\n\nx\n");
    await slash(editor, "/link");
    expect(slashLabels()).toEqual(["Link to page"]);
    await press(editor, "Enter");
    expect(options()).toEqual(["Road map", "Reading list", "Hiring plan"]);
    await type(editor, "hir");
    await press(editor, "Enter");
    expect(editor.save()).toBe("Intro.\n\n[Hiring plan](../hiring/page.md)\n");
  });

  test("the slash menu's Page makes a page, links to it on the line and opens it", async () => {
    const editor = await mountWithPages("Intro.\n\nx\n");
    await slash(editor, "/page");
    expect(slashLabels()).toEqual(["Page", "Link to page"]);
    await act(async () => void (await press(editor, "Enter")));
    expect(created).toEqual([""]);
    expect(editor.save()).toBe("Intro.\n\n[Untitled](../new/page.md)\n");
    expect(opened).toEqual(["../new/page.md"]);
  });

  test("Escape closes it until the [[ is gone", async () => {
    const editor = await mountWithPages("See\n");
    await type(editor, " [[ro");
    await press(editor, "Escape");
    expect(container.querySelector(".page-link-menu")).toBeNull();
    await type(editor, "a");
    expect(container.querySelector(".page-link-menu")).toBeNull();
  });
});

test("a read-only page offers nothing that edits it, until it's editable again", async () => {
  const host = newContainer();
  const root = createRoot(host);
  let editor!: PageEditor;
  const render = (readOnly: boolean) =>
    root.render(<PageEditorView markdown={"Some words here.\n\n- [ ] A to-do\n"} readOnly={readOnly} onReady={(e) => (editor = e)} />);
  await act(async () => render(true));
  await act(async () => {});
  const { view } = editor;
  expect(view.editable).toBe(false);
  expect(host.querySelector(".ProseMirror")?.getAttribute("contenteditable")).toBe("false");
  expect(host.querySelector(".page-editor")?.classList.contains("read-only")).toBe(true);
  // A selection brings no toolbar, and there's no grip to drag a block by.
  await act(() => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 6, 11))));
  expect(host.querySelector(".page-toolbar")).toBeNull();
  expect(host.querySelector(".page-block-handle")).toBeNull();
  // A click left of the to-do doesn't tick it. (jsdom has no layout for ProseMirror to place it.)
  document.elementFromPoint = () => null;
  const item = host.querySelector<HTMLElement>('li[data-item-type="task"]')!;
  await act(() => void item.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: -10 })));
  expect(editor.save()).toBeNull();

  await act(async () => render(false));
  expect(view.editable).toBe(true);
  expect(host.querySelector(".page-editor")?.classList.contains("read-only")).toBe(false);
  await act(() => item.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: -10 })));
  expect(editor.save()).toBe("Some words here.\n\n- [x] A to-do\n");
  act(() => root.unmount());
});
