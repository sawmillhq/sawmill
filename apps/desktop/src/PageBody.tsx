// The page editor as the app shows it, wherever text is written as a page
// is: a page (PageView.tsx), one of an agent's skills, a page beside a
// skill, an agent's notes (AgentDocView.tsx). What they all get is here, so
// a change to how a page is edited reaches each of them: the AI's writing
// commands, "[[" and the links' previews, emoji, callout icons, the toggles
// left open, and writing on below the text. What only some have is the
// caller's to pass on: saving (pageSaver.ts), images, who reads a conflict.
import { useEffect, useMemo, useRef } from "react";
import type { PageEditor, Writer } from "@sawmill/editor";
import { PageEditorView, type PageEditorViewProps } from "@sawmill/editor/react";
import { aiApi } from "./api.ts";
import { renderCalloutIconPicker } from "./IconPicker.tsx";
import { iconPicture, useFindEmoji } from "./icons.ts";
import type { Place } from "./links.ts";
import { useLinkPreview } from "./LinkPreview.tsx";
import { keepOpenToggles, readOpenToggles } from "./openToggles.ts";
import { type Linkable, usePageLinks } from "./pageLinks.tsx";
import { useSpace } from "./space.ts";
import { writeOnBelow } from "./writeOnBelow.ts";

type Passed = "markdown" | "onReady" | "onChange" | "onOpenLink" | "reader" | "imageSrc" | "addImage" | "downloadImage";

interface PageBodyProps extends Pick<PageEditorViewProps, Passed> {
  /** Where the text is: what its links start from, and what its open toggles are kept under. */
  place: Place;
  /** What "[[" links to. */
  linkable: Linkable;
  onError: (message: string) => void;
}

/** What the open toggles of the text at `place` are kept under: a page's id (a skill is a page), else the agent's. */
const togglesOf = (place: Place) =>
  "page" in place ? place.page : (place.under ?? place.skill ?? ["agent", place.agent, "", ""].join("\n"));

export function PageBody({ place, linkable, onError, onReady, ...passed }: PageBodyProps) {
  const api = useSpace();
  // The connected AI, for the writing commands on selected text. Without
  // one a command says where to connect it.
  const writer = useMemo<Writer>(() => ({ rewrite: api.ai.write, stop: () => void aiApi.stop() }), [api]);
  const pageLinks = usePageLinks(place, linkable, onError);
  const linkPreview = useLinkPreview(linkable);
  const findEmoji = useFindEmoji();
  const toggles = togglesOf(place);
  const stopWritingOn = useRef<(() => void) | null>(null);
  useEffect(() => () => stopWritingOn.current?.(), []);

  return (
    <PageEditorView
      {...passed}
      onReady={(editor: PageEditor) => {
        stopWritingOn.current = writeOnBelow(editor);
        onReady?.(editor);
      }}
      openToggles={readOpenToggles(toggles)}
      onTogglesChange={(open) => keepOpenToggles(toggles, open)}
      writer={writer}
      findEmoji={findEmoji}
      pageLinks={pageLinks}
      renderLinkPreview={linkPreview}
      renderIconPicker={renderCalloutIconPicker}
      iconPicture={iconPicture}
    />
  );
}
