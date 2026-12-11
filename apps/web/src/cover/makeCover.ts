// Turns a picture someone picks into a jam's cover: the biggest square from
// its middle, shrunk to COVER_SIZE pixels and saved as a JPEG.
//
// Doing this in the browser keeps uploads small (about 100–300 KB instead of
// a phone photo's 3–10 MB) and means the server needs no image library. The
// API still checks the result really is a JPEG before using it.
//
// JPEG rather than WebP: WebP is about a quarter smaller, but Safari can't
// make WebP files from a canvas and quietly makes a PNG instead.
import { COVER_SIZE } from "@jamclef/shared";

/** JPEG quality, from 0 to 1. 0.85 looks the same as the original at this size. */
const JPEG_QUALITY = 0.85;

export interface Crop {
  x: number;
  y: number;
  size: number;
}

/** The biggest square in the middle of a `width` × `height` picture. */
export function centerSquare(width: number, height: number): Crop {
  const size = Math.min(width, height);
  return {
    x: Math.floor((width - size) / 2),
    y: Math.floor((height - size) / 2),
    size,
  };
}

/** The square JPEG cover made from `file`. Throws if the file isn't a picture. */
export async function makeCover(file: Blob): Promise<Blob> {
  let image: ImageBitmap;
  try {
    // Turns phone photos the right way up, using the rotation saved in them.
    image = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("That file isn't a picture this browser can open.");
  }
  const crop = centerSquare(image.width, image.height);
  // Small pictures aren't stretched up.
  const size = Math.min(COVER_SIZE, crop.size);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't draw pictures.");
  // A see-through PNG gets a white background, since JPEG has no see-through.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, size, size);
  image.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  if (!blob) throw new Error("Couldn't make the cover picture.");
  return blob;
}
