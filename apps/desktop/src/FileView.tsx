// One file of a project's folder, in its files pane (FilesPane.tsx), read
// only: code highlighted as code blocks are, Markdown shown as it reads
// (or as it's written), and a line for what can't be shown.
import { type MouseEvent, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { highlightCode, languageOfFile } from "@sawmill/editor";
import type { ProjectFileContent } from "./projectApi.ts";
import { nameOf, sizeLabel } from "./projectFiles.ts";
import { answerHtml } from "./chat.ts";
import { Waiting } from "./Waiting.tsx";

export function FileView({ path, content }: { path: string; content: ProjectFileContent | null }) {
  if (!content) return <Waiting />;
  if (content.kind !== "text")
    return <p className="muted files-empty">{content.kind === "binary" ? "This file isn't text." : `This file is too large to show (${sizeLabel(content.size)}).`}</p>;
  return languageOfFile(nameOf(path)) === "markdown" ? <Markdown path={path} text={content.text} /> : <Code path={path} text={content.text} />;
}

/** A text file, highlighted as code blocks are when its name says its language; in the editor's colours (`.page-editor`). */
function Code({ path, text }: { path: string; text: string }) {
  const spans = useMemo(() => highlightCode(text, languageOfFile(nameOf(path))), [path, text]);
  return (
    <div className="page-editor">
      <pre className="file-text page-highlighted" aria-label={path}>
        {spans.map((span, i) => (span.className ? <span key={i} className={span.className}>{span.text}</span> : span.text))}
      </pre>
    </div>
  );
}

/** A Markdown file as it reads, or as it's written. */
function Markdown({ path, text }: { path: string; text: string }) {
  const [source, setSource] = useState(false);
  // micromark's defaults: HTML in the file shows as text, and links keep only safe addresses.
  const html = useMemo(() => answerHtml(text), [text]);
  return (
    <>
      <div className="segmented words file-view-switch" role="radiogroup" aria-label="Show the file">
        {[
          { value: false, label: "Preview" },
          { value: true, label: "Markdown" },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            role="radio"
            aria-checked={source === option.value}
            className={"segment" + (source === option.value ? " selected" : "")}
            onClick={() => setSource(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {source ? (
        <Code path={path} text={text} />
      ) : (
        <div className="chat-answer file-markdown" aria-label={path} onClick={followLink} dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </>
  );
}

/** A link in the preview opens in the browser, never in the window; one to another file goes nowhere. */
function followLink(e: MouseEvent) {
  const link = (e.target as HTMLElement).closest("a");
  if (!link) return;
  e.preventDefault();
  const href = link.getAttribute("href") ?? "";
  if (/^(https?|mailto):/i.test(href)) void openUrl(href);
}
