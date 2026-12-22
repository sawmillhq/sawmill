// An image across the window (an image's Expand button), with a toolbar:
// the page's previous and next image, zoom (ZoomViewer.tsx), download and close.
import { useLayoutEffect, useState } from "react";
import type { EditorView } from "@milkdown/kit/prose/view";
import { type CropRect, cropStyles, saveImage } from "../imageView.ts";
import { type ImageOptions, imagePositions, openImageDialog } from "../images.ts";
import { ArrowLeftIcon, ArrowRightIcon, DownloadIcon } from "./icons.tsx";
import { type Size, ZoomViewer } from "./ZoomViewer.tsx";

export function ImageViewer({ view, pos, url, crop, caption, options, onClose }: {
  view: EditorView;
  /** Where the image is in the page, to find the ones before and after it. */
  pos: number;
  url: string;
  crop: CropRect | null;
  caption: string;
  options: ImageOptions;
  onClose: () => void;
}) {
  const [natural, setNatural] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const probe = new Image();
    probe.onload = () => setNatural({ width: probe.naturalWidth, height: probe.naturalHeight });
    probe.src = url;
  }, [url]);

  const images = imagePositions(view.state.doc);
  const index = images.indexOf(pos);
  const go = (step: number) => {
    const next = images[index + step];
    if (next !== undefined) openImageDialog(view, "expand", next);
  };

  // What's shown: the part a crop keeps.
  const shown = natural && (crop ? { width: natural.width * crop.w, height: natural.height * crop.h } : natural);
  const styles = crop && natural ? cropStyles(crop, natural) : null;

  return (
    <ZoomViewer
      label="Image"
      className="page-image-viewer-image"
      size={shown}
      caption={caption}
      frameStyle={styles?.frame as React.CSSProperties | undefined}
      keys={{ ArrowLeft: () => go(-1), ArrowRight: () => go(1) }}
      onClose={onClose}
      tools={
        images.length > 1 && (
          <div className="page-image-viewer-group">
            <button type="button" title="Previous image (←)" aria-label="Previous image" disabled={index <= 0} onClick={() => go(-1)}>
              <ArrowLeftIcon size={16} />
            </button>
            <button
              type="button"
              title="Next image (→)"
              aria-label="Next image"
              disabled={index < 0 || index >= images.length - 1}
              onClick={() => go(1)}
            >
              <ArrowRightIcon size={16} />
            </button>
          </div>
        )
      }
      closeTools={
        <button
          type="button"
          title="Download"
          aria-label="Download"
          onClick={() => saveImage(view.state.doc.nodeAt(pos)?.attrs.src ?? url, options)}
        >
          <DownloadIcon size={16} />
        </button>
      }
    >
      <img src={url} alt={caption} draggable={false} style={(styles?.img as React.CSSProperties) ?? undefined} />
    </ZoomViewer>
  );
}
