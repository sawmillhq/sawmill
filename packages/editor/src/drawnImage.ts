// A drawn block as a picture file, to download: a diagram's SVG, or an
// equation's KaTeX (HTML, drawn through an SVG foreignObject). A file has no
// page to take its look from, so what the page gives it goes with it: a
// diagram's colours (CSS variables, styles/drawn.css), KaTeX's styles and
// fonts. It's drawn as the page shows it now (dark in dark mode), on
// `background`, at `scale` times its size.

export type Size = { width: number; height: number };

/** A drawing's size, from its viewBox. */
export function svgSize(svg: SVGSVGElement): Size | null {
  const [, , width, height] = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The SVG of `svg` on its own: its colours and size written into it. */
function standaloneSvg(svg: SVGSVGElement): string {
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

/** A diagram's drawing as a PNG. */
export function diagramPng(svg: SVGSVGElement, background: string, scale = 2): Promise<Blob> {
  const size = svgSize(svg) ?? { width: svg.clientWidth, height: svg.clientHeight };
  return png(standaloneSvg(svg), size, background, scale);
}

/** Room around an equation in its picture, in CSS pixels. */
const MARGIN = 12;

/** An equation KaTeX drew (its `.katex-display`) as a PNG. */
export async function equationPng(display: HTMLElement, background: string, scale = 2): Promise<Blob> {
  const doc = display.ownerDocument;
  const range = doc.createRange();
  range.selectNodeContents(display.querySelector(".katex-html") ?? display);
  const width = Math.ceil(range.getBoundingClientRect().width) + 2 * MARGIN;
  const height = Math.ceil(display.getBoundingClientRect().height) + 2 * MARGIN;
  const look = getComputedStyle(display);

  const box = doc.createElement("div");
  box.setAttribute("style", `color: ${look.color}; font-size: ${look.fontSize}; padding: ${MARGIN}px; width: ${width - 2 * MARGIN}px`);
  const style = doc.createElement("style");
  style.textContent = await katexStyles(display);
  const copy = display.cloneNode(true) as HTMLElement;
  copy.style.margin = "0";
  box.append(style, copy);
  const html = new XMLSerializer().serializeToString(box);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
  return png(svg, { width, height }, background, scale);
}

/** The page's KaTeX rules, with the fonts `display` uses in them. */
async function katexStyles(display: HTMLElement): Promise<string> {
  const used = new Set<string>();
  for (const el of [display, ...display.querySelectorAll("*")]) {
    used.add(getComputedStyle(el).fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, ""));
  }
  const rules: Promise<string>[] = [];
  for (const sheet of display.ownerDocument.styleSheets) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue; // another origin's
    }
    for (const rule of list) {
      if (rule instanceof CSSFontFaceRule) {
        const family = rule.style.getPropertyValue("font-family").trim().replace(/^["']|["']$/g, "");
        // A font that can't be loaded is left out: the picture has the system's instead.
        if (used.has(family)) rules.push(embedFont(rule, sheet.href ?? display.ownerDocument.baseURI).catch(() => ""));
      } else if (rule.cssText.includes(".katex")) rules.push(Promise.resolve(rule.cssText));
    }
  }
  return (await Promise.all(rules)).join("\n");
}

/** A font rule with its file in it: a picture loads nothing. */
async function embedFont(rule: CSSFontFaceRule, base: string): Promise<string> {
  const url = /url\(\s*["']?([^"')]+\.woff2[^"')]*)["']?\s*\)/.exec(rule.style.getPropertyValue("src"))?.[1];
  if (!url) return "";
  const blob = await (await fetch(new URL(url, base))).blob();
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const style = rule.style;
  return `@font-face { font-family: ${style.getPropertyValue("font-family")}; font-style: ${style.getPropertyValue("font-style") || "normal"}; font-weight: ${style.getPropertyValue("font-weight") || "normal"}; src: url(${data}) format("woff2"); }`;
}

async function png(svg: string, size: Size, background: string, scale: number): Promise<Blob> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(size.width * scale);
  canvas.height = Math.ceil(size.height * scale);
  const context = canvas.getContext("2d")!;
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The drawing couldn't be made a picture"))), "image/png"),
  );
}
