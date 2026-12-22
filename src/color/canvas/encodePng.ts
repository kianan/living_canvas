/**
 * Chrome runs `toBlob` when the page is idle. On a busy device that can take
 * almost 7 seconds, so after a short wait the picture is made directly.
 */
export const TO_BLOB_PATIENCE_MS = 300;

const PNG_PREFIX = "data:image/png;base64,";

export type PngCanvas = Pick<HTMLCanvasElement, "toBlob" | "toDataURL">;

export function pngDataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  if (!dataUrl.startsWith(PNG_PREFIX)) {
    return null;
  }
  const binary = atob(dataUrl.slice(PNG_PREFIX.length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/** Resolves with null when the browser can't make a picture. */
export function encodePng(
  canvas: PngCanvas,
  patienceMs: number = TO_BLOB_PATIENCE_MS,
): Promise<Blob | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        const png = pngDataUrlToArrayBuffer(canvas.toDataURL("image/png"));
        resolve(png ? new Blob([png], { type: "image/png" }) : null);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }, patienceMs);
    canvas.toBlob((blob) => {
      clearTimeout(timer);
      resolve(blob);
    }, "image/png");
  });
}
