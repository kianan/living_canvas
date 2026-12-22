const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const IHDR_TYPE = [0x49, 0x48, 0x44, 0x52] as const;
const IHDR_DATA_LENGTH = 13;
const MIN_PNG_HEADER_BYTES = 24;

export interface PngDimensions {
  width: number;
  height: number;
}

export function inspectPng(bytes: Uint8Array): PngDimensions | null {
  if (bytes.byteLength < MIN_PNG_HEADER_BYTES) {
    return null;
  }

  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return null;
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8, false) !== IHDR_DATA_LENGTH) {
    return null;
  }

  for (let i = 0; i < IHDR_TYPE.length; i += 1) {
    if (bytes[12 + i] !== IHDR_TYPE[i]) {
      return null;
    }
  }

  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);

  return { width, height };
}
