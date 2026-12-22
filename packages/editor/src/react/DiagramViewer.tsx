// A Mermaid diagram across the window (its Expand button, drawn.ts), to zoom
// into one too big or detailed for the page, as an image's viewer does. It
// shows the drawing the page has, so it isn't drawn again.
import type { PageEditor } from "../editor.ts";
import { svgSize } from "../diagramImage.ts";
import { diagramSvg, downloadDiagram, viewDiagram, viewedDiagram } from "../drawn.ts";
import { DownloadIcon } from "./icons.tsx";
import { ZoomViewer } from "./ZoomViewer.tsx";

export function DiagramViewer({ editor }: { editor: PageEditor }) {
  const { view } = editor;
  const pos = viewedDiagram(view.state);
  const svg = pos === null ? null : diagramSvg(view, pos);
  if (pos === null || !svg) return null;
  const close = () => {
    viewDiagram(view, null);
    view.focus();
  };
  return (
    <ZoomViewer
      key={pos}
      label="Diagram"
      className="page-diagram-viewer"
      size={svgSize(svg)}
      onClose={close}
      closeTools={
        <button type="button" title="Download" aria-label="Download" onClick={() => void downloadDiagram(view, pos).catch(console.error)}>
          <DownloadIcon size={16} />
        </button>
      }
    >
      <div className="page-diagram-viewer-svg" dangerouslySetInnerHTML={{ __html: svg.outerHTML }} />
    </ZoomViewer>
  );
}
