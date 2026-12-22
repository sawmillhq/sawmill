// A Mermaid diagram across the window (a click on it, drawn.ts), to zoom
// into one too big or detailed for the page. It shows the drawing the page
// has, so it isn't drawn again.
import type { PageEditor } from "../editor.ts";
import { openCode, viewDiagram, viewedDiagram } from "../drawn.ts";
import { CodeIcon } from "./icons.tsx";
import { type Size, ZoomViewer } from "./ZoomViewer.tsx";

/** A drawing's size, from its viewBox. */
function svgSize(svg: SVGSVGElement): Size | null {
  const [, , width, height] = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  return width > 0 && height > 0 ? { width, height } : null;
}

export function DiagramViewer({ editor }: { editor: PageEditor }) {
  const { view } = editor;
  const pos = viewedDiagram(view.state);
  const svg = pos === null ? null : (view.nodeDOM(pos) as HTMLElement | null)?.querySelector<SVGSVGElement>(".page-diagram-svg svg");
  if (pos === null || !svg) return null;
  const close = () => {
    viewDiagram(view, null);
    view.focus();
  };
  const showCode = () => {
    viewDiagram(view, null);
    view.dispatch(openCode(view.state, pos)!);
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
        view.editable && (
          <button type="button" title="Show code" aria-label="Show code" onClick={showCode}>
            <CodeIcon size={16} />
          </button>
        )
      }
    >
      <div className="page-diagram-viewer-svg" dangerouslySetInnerHTML={{ __html: svg.outerHTML }} />
    </ZoomViewer>
  );
}
