import { type TextureImageSource } from "../textureScale";

export interface LoadedImage {
  readonly source: TextureImageSource;
  readonly width: number;
  readonly height: number;
}

const ALLOWED_IMAGE_PROTOCOLS = new Set(["http:", "https:", "data:", "blob:"]);

export function parseDataUrlToBlob(url: string): Blob {
  const commaIndex = url.indexOf(",");
  if (commaIndex === -1) {
    throw new Error("Malformed data URL: missing comma");
  }

  const header = url.slice(5, commaIndex);
  const payload = url.slice(commaIndex + 1);
  const parts = header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const isBase64 =
    parts.length > 0 && parts[parts.length - 1].toLowerCase() === "base64";
  const mediaParts = isBase64 ? parts.slice(0, -1) : parts;
  const rawMime =
    mediaParts.length > 0 && !mediaParts[0].includes("=")
      ? mediaParts[0].toLowerCase()
      : "";
  const mimeType = rawMime || "text/plain";

  if (isBase64) {
    const percentDecoded = payload.includes("%")
      ? decodeURIComponent(payload)
      : payload;
    const normalized = percentDecoded.replace(/[\t\n\f\r ]+/g, "");
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  return new Blob([decodeURIComponent(payload)], { type: mimeType });
}

function loadImageElement(
  src: string,
  crossOrigin?: "anonymous",
): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) {
      img.crossOrigin = crossOrigin;
    }
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({
          source: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      } else {
        reject(new Error(`Image has invalid dimensions: ${src}`));
      }
    };
    img.onerror = () => {
      reject(new Error(`Failed to load image: ${src}`));
    };

    try {
      img.src = src;
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

async function loadImageFromBlob(blob: Blob): Promise<LoadedImage> {
  if (blob.size === 0) {
    throw new Error("Empty image data");
  }

  if (
    blob.type !== "image/svg+xml" &&
    typeof createImageBitmap === "function"
  ) {
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width <= 0 || bitmap.height <= 0) {
        throw new Error("Decoded image has invalid dimensions");
      }
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0);
        return {
          source: canvas,
          width: canvas.width,
          height: canvas.height,
        };
      }
    } finally {
      bitmap.close();
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const loaded = await loadImageElement(objectUrl);
    if (
      loaded.source instanceof HTMLImageElement &&
      typeof loaded.source.decode === "function"
    ) {
      try {
        await loaded.source.decode();
      } catch {
        // Ignore decode() rejections once onload has confirmed valid dimensions.
      }
    }
    return loaded;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function loadImage(url: string): Promise<LoadedImage> {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error("Empty image URL");
  }

  if (/^data:/i.test(trimmed)) {
    const blob = parseDataUrlToBlob(trimmed);
    return loadImageFromBlob(blob);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, window.location.href);
  } catch {
    throw new Error(`Invalid image URL: ${trimmed}`);
  }

  if (!ALLOWED_IMAGE_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Unsupported image URL protocol: ${parsed.protocol}`);
  }

  const crossOrigin =
    parsed.protocol === "http:" || parsed.protocol === "https:"
      ? "anonymous"
      : undefined;

  return loadImageElement(parsed.href, crossOrigin);
}
