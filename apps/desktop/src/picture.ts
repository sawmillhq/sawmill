// A profile picture as the workspace keeps it (docsync::people): a small
// square JPEG, made here before it's saved, since git keeps every version
// on every device.

/** How many pixels square a picture is kept at: twice the largest it's shown, for sharp screens. */
export const PICTURE_SIZE = 256;

/** The most bytes a picture may have (`MAX_PICTURE` in docsync's people.rs, 96 KB, with room to spare). */
const MAX_BYTES = 90 * 1024;

/** The square in the middle of a `width` × `height` image: its left, top and side. */
export function centreSquare(width: number, height: number): { x: number; y: number; side: number } {
  const side = Math.min(width, height);
  return { x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), side };
}

/**
 * `file`, an image the person chose, as a picture: the square in its middle,
 * PICTURE_SIZE pixels on a side, as a JPEG small enough to keep.
 */
export async function squarePicture(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("That file isn't an image Sawmill can read.");
  });
  const { x, y, side } = centreSquare(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PICTURE_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Couldn't make the picture smaller.");
  // A transparent picture gets the page's white behind it, as JPEG has no transparency.
  context.fillStyle = "white";
  context.fillRect(0, 0, PICTURE_SIZE, PICTURE_SIZE);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, x, y, side, side, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
  image.close();
  for (const quality of [0.85, 0.7, 0.5]) {
    const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (jpeg && jpeg.size <= MAX_BYTES) return jpeg;
  }
  throw new Error("Couldn't make the picture small enough.");
}
