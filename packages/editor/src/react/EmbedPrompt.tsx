import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { changeEmbed, closeEmbedQuestion, embedFor, embedQuestion, insertEmbed, isVideo } from "../embeds.ts";
import type { PageEditor } from "../editor.ts";
import { LinkIcon, VideoIcon } from "./icons.tsx";
import type { KeyHandler } from "./PageEditorView.tsx";
import { useMenuPlacement } from "./position.ts";

/**
 * What the editor asks about embeds (embeds.ts): after a link that can be
 * embedded is pasted, whether to embed it or keep the link (Escape, typing
 * or moving away keeps it); after "Video" in the slash menu, the video's
 * link; after "Change link" in an embed's tools or block menu, its new link.
 */
export function EmbedPrompt({ editor, keyHandler }: { editor: PageEditor; keyHandler: React.RefObject<KeyHandler> }) {
  const { view } = editor;
  const question = embedQuestion(view.state);
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState(false);

  const kind = question?.kind ?? null;
  useEffect(() => {
    setActive(0);
    setDraft(question?.kind === "change" ? question.url : "");
    setProblem(false);
  }, [kind, question?.kind === "pasted" ? question.from : question?.pos]);

  const pasted = question?.kind === "pasted" ? question : null;
  const video = pasted && isVideo(embedFor(pasted.url)!);
  const choices = pasted
    ? [
        { label: video ? "Embed video" : "Embed", icon: <VideoIcon size={14} />, act: () => insertEmbed(view, pasted.url, pasted.from, pasted.to) },
        { label: "Keep as link", icon: <LinkIcon size={14} />, act: () => closeEmbedQuestion(view) },
      ]
    : [];
  const choose = (index: number) => {
    choices[index]!.act();
    view.focus();
  };

  // The keys the menu needs, while the cursor stays in the page.
  useLayoutEffect(() => {
    keyHandler.current = (event) => {
      if (!pasted) return false;
      switch (event.key) {
        case "ArrowDown":
        case "ArrowUp":
          setActive((a) => (a + 1) % choices.length);
          return true;
        case "Enter":
        case "Tab":
          choose(active);
          return true;
        case "Escape":
          closeEmbedQuestion(view);
          return true;
        default:
          return false;
      }
    };
  });

  const at = !question ? null : question.kind === "pasted" ? question.to : question.pos;
  useMenuPlacement(box, at === null ? null : () => view.coordsAtPos(Math.min(at, view.state.doc.content.size)));

  if (!question) return null;

  if (question.kind === "pasted") {
    return (
      <div ref={box} className="page-menu page-embed-menu" role="listbox" aria-label="Paste as">
        {choices.map((choice, index) => (
          <button
            key={choice.label}
            type="button"
            role="option"
            aria-selected={index === active}
            className={index === active ? "active" : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(index)}
            onClick={() => choose(index)}
          >
            <span className="page-menu-icon">{choice.icon}</span>
            <span className="page-menu-label">{choice.label}</span>
          </button>
        ))}
      </div>
    );
  }

  const { pos } = question;
  const changing = question.kind === "change";
  const cancel = () => {
    closeEmbedQuestion(view);
    view.focus();
  };
  const submit = () => {
    const url = draft.trim();
    const embed = embedFor(url);
    if (changing) {
      if (!changeEmbed(view, pos, url)) return setProblem(true);
    } else {
      if (!embed || !isVideo(embed)) return setProblem(true);
      insertEmbed(view, url, pos);
    }
    view.focus();
  };
  return (
    <div
      ref={box}
      className="page-link-popover page-embed-ask"
      role="dialog"
      aria-label={changing ? "Embed link" : "Video"}
      // The field keeps focus: WebKit doesn't focus a clicked button, so its
      // blur would close the question before the click arrives.
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget.querySelector("input")) e.preventDefault();
      }}
    >
      <form
        className="page-link-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label>
          <span>{changing ? "Link" : "Video"}</span>
          <input
            autoFocus
            // Text, not type="url": that silently refuses some links.
            type="text"
            inputMode="url"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label={changing ? "Embed link" : "Video link"}
            aria-invalid={problem}
            placeholder={changing ? "Paste a YouTube, Vimeo, Loom, Figma or Google link" : "Paste a YouTube, Vimeo or Loom link"}
            onFocus={(e) => e.currentTarget.select()}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setProblem(false);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              cancel();
            }}
            onBlur={(e) => {
              if (!box.current?.contains(e.relatedTarget as Node | null)) closeEmbedQuestion(view);
            }}
          />
        </label>
        {problem && (
          <p className="page-embed-problem">{changing ? "That isn't a YouTube, Vimeo, Loom, Figma or Google link." : "That isn't a YouTube, Vimeo or Loom link."}</p>
        )}
        <div className="page-link-form-actions">
          <button type="button" className="page-link-remove" onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className="page-link-save">
            {changing ? "Save" : "Embed video"}
          </button>
        </div>
      </form>
    </div>
  );
}
