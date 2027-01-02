// The page editor as the app shows it, wherever text is written as a page
// is: a page (PageView.tsx), a project's skill among them, and a project's
// notes (ProjectPage.tsx). What they all get is here, so
// a change to how a page is edited reaches each of them: the AI's writing
// commands, "[[" and the links' previews, emoji, callout icons, the toggles
// left open, writing on below the text, and saving a diagram as a picture. What only some have is the
// caller's to pass on: saving (pageSaver.ts), images, who reads a conflict.
import { useEffect, useMemo, useRef } from "react";
import type { PageEditor, Writer } from "@sawmill/editor";
import { PageEditorView, type PageEditorViewProps } from "@sawmill/editor/react";
import { aiApi, api as appApi, errorText } from "./api.ts";
import { renderCalloutIconPicker } from "./IconPicker.tsx";
import { iconPicture, useFindEmoji } from "./icons.ts";
import type { LinkedText } from "./links.ts";
import { useLinkPreview } from "./LinkPreview.tsx";
import { keepOpenToggles, readOpenToggles } from "./openToggles.ts";
import { type Linkable, usePageLinks } from "./pageLinks.tsx";
import { useWorkspace } from "./workspace.ts";
import { writeOnBelow } from "./writeOnBelow.ts";

type Passed = "markdown" | "onReady" | "onChange" | "onOpenLink" | "reader" | "imageSrc" | "addImage" | "downloadImage" | "readOnly";

interface PageBodyProps extends Pick<PageEditorViewProps, Passed> {
  /** Where the text is: what its links start from, and what its open toggles are kept under. */
  place: LinkedText;
  /** What "[[" links to. */
  linkable: Linkable;
  onError: (message: string) => void;
}

/** What the open toggles of the text at `place` are kept under: a page's id (a skill is a page), else the project's, after "agent" as it was kept before projects. */
const togglesOf = (place: LinkedText) => ("page" in place ? place.page : ["agent", place.project, "", ""].join("\n"));

export function PageBody({ place, linkable, onError, onReady, ...passed }: PageBodyProps) {
  const api = useWorkspace();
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
      downloadFile={(name, data) =>
        void appApi.saveDownload(name, data).catch((e) => onError(`Couldn't download the diagram: ${errorText(e)}`))
      }
    />
  );
}
