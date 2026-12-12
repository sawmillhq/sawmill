// Embeds: a video, design or document shown in the page, in a frame. An
// embed is a block of its own, written as its link on a line of its own with
// a comment above it, so the page reads well anywhere and a link that should
// stay a link (no comment) does:
//
//   <!-- embed -->             as wide as the page
//   <!-- embed: 480px -->      480 pixels wide (dragged smaller)
//   <https://youtu.be/…>
//
// Pasting a link that can be one asks whether to embed it (EmbedPrompt.tsx);
// "Video" in the slash menu asks for a link. An embed's tools (on hover, as an
// image's) and its block menu copy its link, open it, change it, or turn it
// back into a link. The providers here must match
// `frame-src` in the app's CSP (tauri.conf.json).
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { Fragment, type Node } from "@milkdown/kit/prose/model";
import { type EditorState, NodeSelection, Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView, NodeView } from "@milkdown/kit/prose/view";
import { $nodeSchema, $prose, $remark } from "@milkdown/kit/utils";
import { blockAt, isContainer } from "./blocks.ts";
import { button, toolIcon } from "./imageView.ts";
import { htmlOf } from "./markdown.ts";

export interface Embed {
  /** The address to show in the frame. */
  src: string;
  /** Who shows it, for the frame's title and its proportions. */
  provider: "YouTube" | "Vimeo" | "Loom" | "Figma" | "Google Docs" | "Google Sheets" | "Google Slides" | "Google Drive";
}

const YOUTUBE_ID = /^[\w-]{11}$/;

/** Seconds from YouTube's `t` (`90`, `90s`, `1m30s`, `1h2m3s`); 0 when it isn't one. */
function youtubeStart(t: string | null): number {
  const match = t?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!match) return 0;
  const [, h = "0", m = "0", s = "0"] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function youtube(url: URL): Embed | null {
  const host = url.hostname.replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | undefined;
  if (host === "youtu.be") id = parts[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "watch") id = url.searchParams.get("v") ?? undefined;
    else if (["shorts", "embed", "live"].includes(parts[0]!)) id = parts[1];
  }
  if (!id || !YOUTUBE_ID.test(id)) return null;
  const start = youtubeStart(url.searchParams.get("t") ?? url.searchParams.get("start"));
  // Through a page on our site: YouTube's player refuses to play in a page
  // that isn't http(s), as the app's window isn't (sawmillhq/website,
  // public/embed/youtube.html). The video goes after "#", which isn't sent.
  return { provider: "YouTube", src: `https://sawmill.so/embed/youtube#v=${id}${start ? `&start=${start}` : ""}` };
}

function vimeo(url: URL): Embed | null {
  if (url.hostname !== "vimeo.com" && url.hostname !== "www.vimeo.com") return null;
  // vimeo.com/<id>, or vimeo.com/<id>/<hash> for an unlisted video.
  const [id, hash] = url.pathname.split("/").filter(Boolean);
  if (!id || !/^\d+$/.test(id)) return null;
  const h = hash && /^[\da-f]+$/i.test(hash) ? hash : url.searchParams.get("h");
  return { provider: "Vimeo", src: `https://player.vimeo.com/video/${id}${h ? `?h=${h}` : ""}` };
}

function loom(url: URL): Embed | null {
  if (url.hostname !== "www.loom.com" && url.hostname !== "loom.com") return null;
  const [kind, id] = url.pathname.split("/").filter(Boolean);
  if ((kind !== "share" && kind !== "embed") || !id || !/^[\da-f]+$/i.test(id)) return null;
  return { provider: "Loom", src: `https://www.loom.com/embed/${id}` };
}

function figma(url: URL): Embed | null {
  if (url.hostname !== "www.figma.com" && url.hostname !== "figma.com") return null;
  const [kind, key] = url.pathname.split("/").filter(Boolean);
  if (!["file", "design", "proto", "board", "slides", "deck"].includes(kind!) || !key) return null;
  // Figma's embed is the same address on embed.figma.com.
  const src = new URL(url.pathname + url.search, "https://embed.figma.com");
  src.searchParams.set("embed-host", "sawmill");
  return { provider: "Figma", src: src.href };
}

const GOOGLE_DOCS: Record<string, Embed["provider"]> = {
  document: "Google Docs",
  spreadsheets: "Google Sheets",
  presentation: "Google Slides",
};

function google(url: URL): Embed | null {
  const [kind, d, id] = url.pathname.split("/").filter(Boolean);
  if (d !== "d" || !id || !/^[\w-]+$/.test(id)) return null;
  if (url.hostname === "docs.google.com" && kind && GOOGLE_DOCS[kind]) {
    return { provider: GOOGLE_DOCS[kind], src: `https://docs.google.com/${kind}/d/${id}/preview` };
  }
  if (url.hostname === "drive.google.com" && kind === "file") {
    return { provider: "Google Drive", src: `https://drive.google.com/file/d/${id}/preview` };
  }
  return null;
}

/** What a link shows as an embed; null for one that can't be. */
export function embedFor(href: string): Embed | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.protocol = "https:";
  for (const provider of [youtube, vimeo, loom, figma, google]) {
    const embed = provider(url);
    if (embed) return embed;
  }
  return null;
}

/** Videos, as opposed to designs and documents: what the "Video" command takes. */
export function isVideo(embed: Embed): boolean {
  return embed.provider === "YouTube" || embed.provider === "Vimeo" || embed.provider === "Loom";
}

// --- Markdown -----------------------------------------------------------------

const COMMENT = /^<!--\s*embed(?::\s*(\d+)px)?\s*-->$/;

/** The comment above an embed's link: its width in pixels, null when it's as wide as the page. */
function embedComment(width: number | null): string {
  return width ? `<!-- embed: ${Math.round(width)}px -->` : "<!-- embed -->";
}

/** Reads an embed comment; null if `html` isn't one. */
function parseEmbedComment(html: string): { width: number | null } | null {
  const match = html.trim().match(COMMENT);
  if (!match) return null;
  const width = match[1] ? Number(match[1]) : null;
  return { width: width && width > 0 ? width : null };
}

/** An mdast node, loosely. */
interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
  [key: string]: unknown;
}

/** The address of a paragraph that holds one link and nothing else, its text being its address. */
function onlyLink(node: MdNode | undefined): string | null {
  const link = node?.type === "paragraph" && node.children?.length === 1 ? node.children[0]! : null;
  if (link?.type !== "link" || link.children?.length !== 1) return null;
  const text = link.children[0]!;
  return text.type === "text" && text.value === link.url ? link.url! : null;
}

/**
 * Turns each embed comment with a link that can be embedded under it into
 * an `embed` node, when Markdown is parsed. Anything else stays as it is:
 * a comment without such a link, or a link without the comment.
 */
function liftEmbeds(node: MdNode) {
  const children = node.children;
  if (!children) return;
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    const url = onlyLink(children[i + 1]);
    const parsed = url && embedFor(url) ? parseEmbedComment(htmlOf(child) ?? "") : null;
    if (parsed) {
      children.splice(i, 2, { type: "embed", url: url!, width: parsed.width });
      continue;
    }
    liftEmbeds(child);
  }
}

const remarkEmbeds = $remark("embeds", () => () => (tree) => liftEmbeds(tree as unknown as MdNode));

const embedSchema = $nodeSchema("embed", () => ({
  group: "block",
  atom: true,
  selectable: true,
  attrs: {
    url: { validate: "string" },
    width: { default: null },
  },
  parseDOM: [
    {
      tag: "div[data-embed]",
      getAttrs: (dom) => {
        const el = dom as HTMLElement;
        const width = Number(el.dataset.width);
        return { url: el.dataset.embed!, width: width > 0 ? width : null };
      },
    },
  ],
  toDOM: (node) => ["div", { "data-embed": node.attrs.url, ...(node.attrs.width ? { "data-width": String(node.attrs.width) } : {}) }],
  parseMarkdown: {
    match: ({ type }) => type === "embed",
    runner: (state, node, type) => {
      state.addNode(type, { url: node.url as string, width: (node.width as number | null) ?? null });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "embed",
    runner: (state, node) => {
      const url = node.attrs.url as string;
      state.addNode("html", undefined, embedComment(node.attrs.width));
      state.openNode("paragraph");
      state.addNode("link", [{ type: "text", value: url }], undefined, { url });
      state.closeNode();
    },
  },
}));

// --- In the editor --------------------------------------------------------------

const MIN_WIDTH = 200;

function iframeFor(embed: Embed): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  iframe.src = embed.src;
  iframe.title = embed.provider;
  iframe.loading = "lazy";
  iframe.allowFullscreen = true;
  iframe.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write";
  // YouTube refuses to play without knowing which site it's on.
  iframe.referrerPolicy = "strict-origin-when-cross-origin";
  // Its own origin's scripts, and new windows ("Watch on YouTube": the app
  // opens them in the browser), but no leaving the page.
  iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-presentation allow-popups allow-popups-to-escape-sandbox");
  return iframe;
}

// Drawn as in Lucide (ISC licence), like react/icons.tsx.
const ICONS = {
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  change: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
};

/**
 * An embed: its frame, at its width, with a bar at the right edge to resize
 * it and tools at the top right, as an image has.
 */
class EmbedView implements NodeView {
  dom: HTMLElement;
  private frame: HTMLElement;
  private bar: HTMLElement;
  private tools: HTMLElement;
  private open: HTMLAnchorElement;

  constructor(
    private node: Node,
    private view: EditorView,
    private getPos: () => number | undefined,
  ) {
    this.dom = document.createElement("div");
    this.dom.className = "page-embed";
    this.dom.contentEditable = "false";
    this.frame = document.createElement("div");
    this.frame.className = "page-embed-frame";
    this.bar = document.createElement("span");
    this.bar.className = "page-embed-resize";
    this.bar.title = "Drag to resize";
    this.bar.addEventListener("pointerdown", (event) => this.resize(event));
    // A link, so the editor opens it as it opens any link (in the browser, in the app).
    this.open = document.createElement("a");
    this.open.title = "Open in browser";
    this.open.setAttribute("aria-label", "Open in browser");
    this.open.innerHTML = toolIcon(ICONS.open);
    this.tools = document.createElement("span");
    this.tools.className = "page-image-tools";
    this.tools.append(
      button("Copy link", ICONS.copy, () => void navigator.clipboard?.writeText(this.node.attrs.url)),
      this.open,
      button("Change link", ICONS.change, () => this.at((pos) => askForEmbedLink(this.view, pos))),
      button("Turn into link", ICONS.link, () => this.at((pos) => embedToLink(this.view, pos))),
    );
    this.dom.append(this.frame, this.tools, this.bar);
    this.show(node, null);
  }

  update(node: Node) {
    if (node.type !== this.node.type) return false;
    const before = this.node;
    this.node = node;
    this.show(node, before);
    return true;
  }

  /** Draws `node`; the frame is only made again when the address changes, so it doesn't reload. */
  private show(node: Node, before: Node | null) {
    const embed = embedFor(node.attrs.url);
    if (!before || before.attrs.url !== node.attrs.url) {
      this.frame.replaceChildren(...(embed ? [iframeFor(embed)] : []));
      this.dom.dataset.provider = embed?.provider.split(" ")[0]!.toLowerCase() ?? "";
      this.open.href = node.attrs.url;
    }
    this.dom.style.width = node.attrs.width ? `${node.attrs.width}px` : "";
  }

  // The bar and the tools are ours, not the editor's.
  stopEvent(event: Event) {
    const target = event.target as globalThis.Node;
    return this.bar.contains(target) || this.tools.contains(target);
  }

  private at(act: (pos: number) => void) {
    const pos = this.getPos();
    if (pos !== undefined) act(pos);
  }

  ignoreMutation() {
    return true;
  }

  // A video deleted (or undone away) while it fills the screen would leave
  // the window fullscreen with nothing in it.
  destroy() {
    if (document.fullscreenElement && this.frame.contains(document.fullscreenElement)) void document.exitFullscreen().catch(() => {});
  }

  /** Dragging the bar at the right edge: the width follows the pointer, the height keeps the proportions. */
  private resize(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    this.bar.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const startWidth = this.dom.getBoundingClientRect().width;
    const maxWidth = this.dom.parentElement?.clientWidth || Infinity;
    let width = startWidth;
    this.dom.classList.add("page-embed-resizing");
    const move = (e: PointerEvent) => {
      width = Math.round(Math.min(maxWidth, Math.max(MIN_WIDTH, startWidth + e.clientX - startX)));
      this.dom.style.width = `${width}px`;
    };
    const end = () => {
      this.bar.removeEventListener("pointermove", move);
      this.bar.removeEventListener("pointerup", end);
      this.bar.removeEventListener("pointercancel", end);
      this.dom.classList.remove("page-embed-resizing");
      const pos = this.getPos();
      if (width === Math.round(startWidth) || pos === undefined) return this.show(this.node, this.node);
      // Dragged to the page's width: as wide as the page, wherever it's read.
      this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, "width", width >= maxWidth ? null : width));
    };
    this.bar.addEventListener("pointermove", move);
    this.bar.addEventListener("pointerup", end);
    this.bar.addEventListener("pointercancel", end);
  }
}

/** What the editor is asking about an embed: a link just pasted (embed it, or keep the link?), or the link for "Video". */
export type EmbedQuestion =
  | { kind: "pasted"; from: number; to: number; url: string }
  | { kind: "video"; pos: number }
  /** "Change link" on the embed at `pos`, which shows `url` now. */
  | { kind: "change"; pos: number; url: string };

const questionKey = new PluginKey<EmbedQuestion | null>("embedQuestion");

/** The question open now, if any. */
export function embedQuestion(state: EditorState): EmbedQuestion | null {
  return questionKey.getState(state) ?? null;
}

/** Closes the question; a pasted link stays a link. */
export function closeEmbedQuestion(view: EditorView) {
  if (embedQuestion(view.state)) view.dispatch(view.state.tr.setMeta(questionKey, null));
}

/** Asks for a video's link, to embed at the cursor ("Video" in the slash menu). */
export function askForVideo(view: EditorView) {
  view.dispatch(view.state.tr.setMeta(questionKey, { kind: "video", pos: view.state.selection.from }));
}

/** The embed starting at `pos`, if one does. */
function embedAt(doc: Node, pos: number): Node | null {
  const node = doc.nodeAt(pos);
  return node?.type.name === "embed" ? node : null;
}

/** Asks for another link for the embed at `pos` ("Change link" in its tools or block menu). */
export function askForEmbedLink(view: EditorView, pos: number) {
  const embed = embedAt(view.state.doc, pos);
  if (embed) view.dispatch(view.state.tr.setMeta(questionKey, { kind: "change", pos, url: embed.attrs.url }));
}

/** Shows `url` in the embed at `pos`, at the width it had; false when `url` can't be embedded. The embed ends up selected. */
export function changeEmbed(view: EditorView, pos: number, url: string): boolean {
  if (!embedAt(view.state.doc, pos) || !embedFor(url)) return false;
  const tr = view.state.tr.setMeta(questionKey, null).setNodeAttribute(pos, "url", url);
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView());
  return true;
}

/** Puts the embed at `pos` back as its link, alone on its line, with the cursor after it. */
export function embedToLink(view: EditorView, pos: number): boolean {
  const { state } = view;
  const embed = embedAt(state.doc, pos);
  if (!embed) return false;
  const { schema } = state;
  const url: string = embed.attrs.url;
  const line = schema.nodes.paragraph!.create(null, schema.text(url, [schema.marks.link!.create({ href: url })]));
  if (!canReplace(state.doc, pos, pos + embed.nodeSize, line)) return false;
  const tr = state.tr.replaceWith(pos, pos + embed.nodeSize, line);
  // What's typed next isn't part of the link (after the selection: setting one clears this).
  tr.setSelection(TextSelection.create(tr.doc, pos + 1 + url.length)).setStoredMarks([]);
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** The link a single pasted line is, when it can be embedded. */
export function embeddableText(text: string): string | null {
  const url = text.trim();
  return /^\S+$/.test(url) && embedFor(url) ? url : null;
}

/**
 * Puts an embed of `url` in the page: in place of the text from `from` to
 * `to` (a pasted link) when that's all its line holds, or else after the
 * block the text is in. With `from` = `to` on an empty line, in place of
 * the line. The embed ends up selected.
 */
export function insertEmbed(view: EditorView, url: string, from: number, to = from): boolean {
  const { state } = view;
  const embed = state.schema.nodes.embed!.create({ url });
  const $from = state.doc.resolve(from);
  const line = $from.parent;
  const tr = state.tr.setMeta(questionKey, null);
  if (!line.isTextblock || $from.depth === 0) {
    if (!canReplace(state.doc, from, from, embed)) return false;
    tr.insert(from, embed);
    tr.setSelection(NodeSelection.create(tr.doc, from));
  } else {
    const before = $from.before();
    const whole = from === $from.start() && to === $from.end();
    if (whole && line.type.name === "paragraph" && canReplace(state.doc, before, $from.after(), embed)) {
      tr.replaceWith(before, $from.after(), embed);
      tr.setSelection(NodeSelection.create(tr.doc, before));
    } else {
      // After the block the line belongs to: the line itself, or the list item or toggle it starts.
      const found = blockAt(state.doc, from);
      const block = found && (found.pos === before || (isContainer(found.node) && found.pos === $from.before(-1))) ? found : null;
      const after = block ? block.pos + block.node.nodeSize : $from.after();
      if (!canReplace(state.doc, after, after, embed)) return false;
      tr.insert(after, embed);
      tr.delete(from, to);
      const at = tr.mapping.map(after, -1);
      tr.setSelection(NodeSelection.create(tr.doc, at));
    }
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

function canReplace(doc: Node, from: number, to: number, node: Node): boolean {
  const $from = doc.resolve(from);
  return $from.parent.canReplace($from.index(), doc.resolve(to).index(), Fragment.from(node));
}

/**
 * Keeps the page where it was while one of its videos fills the screen. In
 * the app WebKit moves the page into a window the screen's size and back,
 * laying it out again each way, and the scroll moves with it. So the scroll
 * from before is kept, and put back for a moment after: the window may only
 * be its own size again a little after fullscreen has ended.
 */
function keepScrollThroughFullscreen(view: EditorView) {
  const SETTLE_MS = 600;
  let saved: [Element, number][] = [];
  let held = false;
  const remember = () => {
    if (held || document.fullscreenElement) return;
    saved = [];
    for (let el = view.dom.parentElement; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight) saved.push([el, el.scrollTop]);
  };
  const restore = () => {
    for (const [el, top] of saved) if (el.scrollTop !== top) el.scrollTop = top;
  };
  const onChange = () => {
    const full = document.fullscreenElement;
    if (full) {
      held ||= view.dom.contains(full);
      return;
    }
    if (!held) return;
    const until = performance.now() + SETTLE_MS;
    const settle = () => {
      restore();
      if (performance.now() < until) requestAnimationFrame(settle);
      else held = false;
    };
    settle();
  };
  remember();
  document.addEventListener("scroll", remember, true);
  document.addEventListener("fullscreenchange", onChange);
  return {
    destroy() {
      document.removeEventListener("scroll", remember, true);
      document.removeEventListener("fullscreenchange", onChange);
    },
  };
}

function embedsPlugin(): Plugin {
  return new Plugin({
    key: questionKey,
    state: {
      init: () => null,
      apply(tr, question: EmbedQuestion | null): EmbedQuestion | null {
        const meta = tr.getMeta(questionKey) as EmbedQuestion | null | undefined;
        if (meta !== undefined) return meta;
        if (!question) return null;
        // Typing, or moving away, answers it: the link stays a link.
        if (tr.docChanged || (tr.selectionSet && question.kind === "pasted" && tr.selection.from !== question.to)) return null;
        return question;
      },
    },
    view: keepScrollThroughFullscreen,
    props: {
      nodeViews: {
        embed: (node, view, getPos) => new EmbedView(node, view, getPos),
      },
      handlePaste(view, event) {
        const url = embeddableText(event.clipboardData?.getData("text/plain") ?? "");
        const { selection, schema } = view.state;
        const { $from } = selection;
        if (!url || !$from.parent.inlineContent || $from.parent.type.spec.code) return false;
        // As a link, as pasting one does; then the question.
        const from = selection.from;
        const link = schema.text(url, [schema.marks.link!.create({ href: url })]);
        // What's typed next isn't part of the link.
        const tr = view.state.tr.replaceSelectionWith(link, false).setStoredMarks([]);
        tr.setMeta(questionKey, { kind: "pasted", from, to: from + url.length, url });
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
}

export const embeds: MilkdownPlugin[] = [remarkEmbeds, embedSchema, $prose(() => embedsPlugin())].flat();
