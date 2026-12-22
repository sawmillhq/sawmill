// A drawn diagram as a picture file, to download. Its colours are CSS
// variables the page sets (styles/drawn.css), which a file has no page to
// take from: they're written into the copy, as the page has them now (so a
// diagram downloaded in dark mode is dark), over the page's menu colour.

export type Size = { width: number; height: number };

/** A drawing's size, from its viewBox. */
export function svgSize(svg: SVGSVGElement): Size | null {
  const [, , width, height] = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The SVG of `svg` on its own: its colours and size written into it. */
export function standaloneSvg(svg: SVGSVGElement): string {
  const size = svgSize(svg) ?? { width: svg.clientWidth, height: svg.clientHeight };
  const style = getComputedStyle(svg);
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(size.width));
  copy.setAttribute("height", String(size.height));
  // Its own style holds Mermaid's colours, made from these.
  copy.style.removeProperty("max-width");
  for (const name of style) {
    if (name.startsWith("--mermaid-")) copy.style.setProperty(name, style.getPropertyValue(name));
  }
  return new XMLSerializer().serializeToString(copy);
}

/** `svg` as a PNG, `scale` times its size, on `background`. */
export async function diagramPng(svg: SVGSVGElement, background: string, scale = 2): Promise<Blob> {
  const size = svgSize(svg) ?? { width: svg.clientWidth, height: svg.clientHeight };
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(standaloneSvg(svg))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(size.width * scale);
  canvas.height = Math.ceil(size.height * scale);
  const context = canvas.getContext("2d")!;
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The diagram couldn't be drawn as a picture"))), "image/png"),
  );
}
