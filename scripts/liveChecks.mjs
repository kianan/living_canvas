import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";

export const REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_THEME = "aquarium";
export const DEFAULT_TEMPLATE_ID = "fish-basic";
export const USAGE = "Usage: npm run check:live -- https://<link>";

export const PAGE_CHECKS = [
  { path: "/", expectedH1: "Living Canvas" },
  { path: "/color/", expectedH1: "Color your fish" },
  { path: "/display/", expectedH1: "Aquarium" },
];

const PNG_SIGNATURE = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

export function buildSamplePng() {
  const ihdrData = new Uint8Array(13);
  const ihdrView = new DataView(ihdrData.buffer);
  ihdrView.setUint32(0, 1, false);
  ihdrView.setUint32(4, 1, false);
  ihdrData[8] = 8; // bit depth: 8
  ihdrData[9] = 6; // color type: RGBA
  ihdrData[10] = 0; // compression: deflate
  ihdrData[11] = 0; // filter: adaptive
  ihdrData[12] = 0; // interlace: none

  // 1x1 RGBA scanline: filter byte 0x00 + pixel #1b7fbdff
  const rawScanline = new Uint8Array([0x00, 0x1b, 0x7f, 0xbd, 0xff]);
  const compressed = deflateSync(rawScanline);
  const idatData = new Uint8Array(
    compressed.buffer,
    compressed.byteOffset,
    compressed.byteLength,
  );

  const ihdr = makePngChunk("IHDR", ihdrData);
  const idat = makePngChunk("IDAT", idatData);
  const iend = makePngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(
    PNG_SIGNATURE.length + ihdr.length + idat.length + iend.length,
  );
  let offset = 0;
  png.set(PNG_SIGNATURE, offset);
  offset += PNG_SIGNATURE.length;
  png.set(ihdr, offset);
  offset += ihdr.length;
  png.set(idat, offset);
  offset += idat.length;
  png.set(iend, offset);
  return png;
}

export function parseTargetUrl(raw) {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { ok: false, error: USAGE };
  }

  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return {
      ok: false,
      error: `Invalid URL. ${USAGE}`,
    };
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    return {
      ok: false,
      error: `URL must not include credentials. ${USAGE}`,
    };
  }

  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" && parsed.hostname === "localhost";

  if (!isHttps && !isLocalHttp) {
    return {
      ok: false,
      error: `URL must use https:// (unless the host is localhost). ${USAGE}`,
    };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  return {
    ok: true,
    baseUrl: `${parsed.origin}${normalizedPath}`,
  };
}

export function extractH1(html) {
  const match = /<h1(?:\s[^>]*)?>([\s\S]*?)<\/h1>/i.exec(html);
  if (match === null) {
    return null;
  }
  return match[1]
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isTimeoutError(error) {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

async function withTimeout(timeoutMs, fn) {
  const controller = new AbortController();
  let cancelTimeout = () => undefined;
  const timeoutPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const timeoutError = new Error(`Request timed out after ${timeoutMs} ms`);
      timeoutError.name = "TimeoutError";
      controller.abort(timeoutError);
      reject(timeoutError);
    }, timeoutMs);
    cancelTimeout = () => {
      clearTimeout(timer);
      resolve(undefined);
    };
  });

  const workPromise = Promise.resolve().then(() => fn(controller.signal));
  workPromise.catch(() => undefined);

  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    cancelTimeout();
  }
}

async function drainBody(response) {
  if (typeof response.arrayBuffer !== "function") {
    return;
  }
  try {
    await response.arrayBuffer();
  } catch {
    // Ignore body drain errors.
  }
}

function bytesEqual(a, b) {
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export async function checkPages({
  baseUrl,
  fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const name = "Pages (/, /color/, /display/) return 200 with expected h1";
  for (const { path, expectedH1 } of PAGE_CHECKS) {
    let status;
    let html;
    try {
      const result = await withTimeout(timeoutMs, async (signal) => {
        const res = await fetch(`${baseUrl}${path}`, {
          method: "GET",
          signal,
        });
        const text = await res.text();
        return { status: res.status, html: text };
      });
      status = result.status;
      html = result.html;
    } catch (error) {
      return {
        name,
        ok: false,
        detail: isTimeoutError(error)
          ? `${path} timed out`
          : `${path} request failed`,
      };
    }

    if (status !== 200) {
      return {
        name,
        ok: false,
        detail: `${path} returned ${status} (expected 200)`,
      };
    }

    const actualH1 = extractH1(html);
    if (actualH1 !== expectedH1) {
      return {
        name,
        ok: false,
        detail: `${path} h1 mismatch (expected "${expectedH1}")`,
      };
    }
  }

  return { name, ok: true };
}

export async function checkTheme({
  baseUrl,
  fetch,
  theme = DEFAULT_THEME,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const path = `/themes/${encodeURIComponent(theme)}/theme.json`;
  const name = `Theme file loads as JSON (${path})`;

  let status;
  let contentType;
  let text;
  try {
    const result = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method: "GET",
        signal,
      });
      const rawText = await res.text();
      return {
        status: res.status,
        contentType: res.headers?.get("content-type") ?? "",
        text: rawText,
      };
    });
    status = result.status;
    contentType = result.contentType;
    text = result.text;
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error) ? "request timed out" : "request failed",
    };
  }

  if (status !== 200) {
    return {
      name,
      ok: false,
      detail: `returned ${status} (expected 200)`,
    };
  }

  if (contentType.toLowerCase().includes("text/html")) {
    return {
      name,
      ok: false,
      detail: "response was HTML instead of JSON",
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      name,
      ok: false,
      detail: "response is not valid JSON",
    };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      name,
      ok: false,
      detail: "theme JSON must be an object",
    };
  }

  return { name, ok: true };
}

export async function checkUploadIdempotency({
  baseUrl,
  fetch,
  tankId,
  drawingId,
  templateId = DEFAULT_TEMPLATE_ID,
  pngBytes,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const name = "Upload PNG returns 201, retry returns 200";
  const uploadUrl = `${baseUrl}/api/drawings?s=${encodeURIComponent(tankId)}&id=${encodeURIComponent(drawingId)}&t=${encodeURIComponent(templateId)}`;

  let firstStatus;
  try {
    firstStatus = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: pngBytes.slice(),
        signal,
      });
      await drainBody(res);
      return res.status;
    });
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error)
        ? "first upload timed out"
        : "first upload request failed",
    };
  }

  if (firstStatus !== 201) {
    return {
      name,
      ok: false,
      detail: `first upload returned ${firstStatus} (expected 201)`,
    };
  }

  let secondStatus;
  try {
    secondStatus = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: pngBytes.slice(),
        signal,
      });
      await drainBody(res);
      return res.status;
    });
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error)
        ? "retry upload timed out"
        : "retry upload request failed",
    };
  }

  if (secondStatus !== 200) {
    return {
      name,
      ok: false,
      detail: `retry upload returned ${secondStatus} (expected 200)`,
    };
  }

  return { name, ok: true };
}

export async function checkListAndDownload({
  baseUrl,
  fetch,
  tankId,
  drawingId,
  pngBytes,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const name = "Tank list has the drawing and image bytes match";
  const listUrl = `${baseUrl}/api/drawings?s=${encodeURIComponent(tankId)}`;

  let listStatus;
  let listText;
  try {
    const result = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(listUrl, { method: "GET", signal });
      const text = await res.text();
      return { status: res.status, text };
    });
    listStatus = result.status;
    listText = result.text;
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error)
        ? "list request timed out"
        : "list request failed",
    };
  }

  if (listStatus !== 200) {
    return {
      name,
      ok: false,
      detail: `list returned ${listStatus} (expected 200)`,
    };
  }

  let listData;
  try {
    listData = JSON.parse(listText);
  } catch {
    return {
      name,
      ok: false,
      detail: "list response is not valid JSON",
    };
  }

  if (
    listData === null ||
    typeof listData !== "object" ||
    !Array.isArray(listData.drawings)
  ) {
    return {
      name,
      ok: false,
      detail: "list response missing drawings array",
    };
  }

  if (listData.drawings.length !== 1) {
    return {
      name,
      ok: false,
      detail: `expected 1 drawing, got ${listData.drawings.length}`,
    };
  }

  const drawing = listData.drawings[0];
  if (
    drawing === null ||
    typeof drawing !== "object" ||
    drawing.id !== drawingId
  ) {
    return {
      name,
      ok: false,
      detail: "listed drawing id did not match uploaded drawing",
    };
  }

  if (typeof drawing.imageUrl !== "string" || drawing.imageUrl.length === 0) {
    return {
      name,
      ok: false,
      detail: "listed drawing is missing imageUrl",
    };
  }

  let resolvedImageUrl;
  try {
    resolvedImageUrl = new URL(drawing.imageUrl, `${baseUrl}/`).toString();
  } catch {
    return {
      name,
      ok: false,
      detail: "listed drawing has invalid imageUrl",
    };
  }

  let imageStatus;
  let downloadedBytes;
  try {
    const result = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(resolvedImageUrl, { method: "GET", signal });
      const buffer = await res.arrayBuffer();
      return { status: res.status, bytes: new Uint8Array(buffer) };
    });
    imageStatus = result.status;
    downloadedBytes = result.bytes;
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error)
        ? "image download timed out"
        : "image download failed",
    };
  }

  if (imageStatus !== 200) {
    return {
      name,
      ok: false,
      detail: `image download returned ${imageStatus} (expected 200)`,
    };
  }

  if (!bytesEqual(downloadedBytes, pngBytes)) {
    return {
      name,
      ok: false,
      detail: "downloaded image bytes did not match uploaded PNG",
    };
  }

  return { name, ok: true };
}

export async function checkRejectTextAndOtherTankEmpty({
  baseUrl,
  fetch,
  tankId,
  otherTankId,
  invalidDrawingId,
  templateId = DEFAULT_TEMPLATE_ID,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const name = "Text file rejected with 400 and other tank is empty";
  const badUploadUrl = `${baseUrl}/api/drawings?s=${encodeURIComponent(tankId)}&id=${encodeURIComponent(invalidDrawingId)}&t=${encodeURIComponent(templateId)}`;

  let rejectStatus;
  try {
    rejectStatus = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(badUploadUrl, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: new TextEncoder().encode("not a png file\n"),
        signal,
      });
      await drainBody(res);
      return res.status;
    });
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error)
        ? "text upload timed out"
        : "text upload request failed",
    };
  }

  if (rejectStatus !== 400) {
    return {
      name,
      ok: false,
      detail: `text upload returned ${rejectStatus} (expected 400)`,
    };
  }

  const otherListUrl = `${baseUrl}/api/drawings?s=${encodeURIComponent(otherTankId)}`;
  let otherStatus;
  let otherText;
  try {
    const result = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(otherListUrl, { method: "GET", signal });
      const text = await res.text();
      return { status: res.status, text };
    });
    otherStatus = result.status;
    otherText = result.text;
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error)
        ? "other tank list timed out"
        : "other tank list request failed",
    };
  }

  if (otherStatus !== 200) {
    return {
      name,
      ok: false,
      detail: `other tank list returned ${otherStatus} (expected 200)`,
    };
  }

  let otherData;
  try {
    otherData = JSON.parse(otherText);
  } catch {
    return {
      name,
      ok: false,
      detail: "other tank response is not valid JSON",
    };
  }

  if (
    otherData === null ||
    typeof otherData !== "object" ||
    !Array.isArray(otherData.drawings)
  ) {
    return {
      name,
      ok: false,
      detail: "other tank response missing drawings array",
    };
  }

  if (otherData.drawings.length !== 0) {
    return {
      name,
      ok: false,
      detail: `expected empty list for other tank, got ${otherData.drawings.length}`,
    };
  }

  return { name, ok: true };
}

export async function checkCleanupUnauthorized({
  baseUrl,
  fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const name = "/api/cleanup without secret returns 401";
  const cleanupUrl = `${baseUrl}/api/cleanup`;

  let status;
  try {
    status = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(cleanupUrl, { method: "GET", signal });
      await drainBody(res);
      return res.status;
    });
  } catch (error) {
    return {
      name,
      ok: false,
      detail: isTimeoutError(error) ? "request timed out" : "request failed",
    };
  }

  if (status !== 401) {
    return {
      name,
      ok: false,
      detail: `returned ${status} (expected 401)`,
    };
  }

  return { name, ok: true };
}

export function formatCheckLine(result) {
  if (result.ok) {
    return `✅ ${result.name}`;
  }
  return result.detail
    ? `❌ ${result.name} — ${result.detail}`
    : `❌ ${result.name}`;
}

export async function runLiveChecks({
  baseUrl,
  fetch = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
  tankId = randomUUID(),
  otherTankId = randomUUID(),
  drawingId = randomUUID(),
  invalidDrawingId = randomUUID(),
  templateId = DEFAULT_TEMPLATE_ID,
  theme = DEFAULT_THEME,
  pngBytes = buildSamplePng(),
  onLine,
}) {
  let resolvedOtherTankId = otherTankId;
  while (resolvedOtherTankId.toLowerCase() === tankId.toLowerCase()) {
    resolvedOtherTankId = randomUUID();
  }

  let resolvedInvalidDrawingId = invalidDrawingId;
  while (resolvedInvalidDrawingId.toLowerCase() === drawingId.toLowerCase()) {
    resolvedInvalidDrawingId = randomUUID();
  }

  const checks = [
    () => checkPages({ baseUrl, fetch, timeoutMs }),
    () => checkTheme({ baseUrl, fetch, theme, timeoutMs }),
    () =>
      checkUploadIdempotency({
        baseUrl,
        fetch,
        tankId,
        drawingId,
        templateId,
        pngBytes,
        timeoutMs,
      }),
    () =>
      checkListAndDownload({
        baseUrl,
        fetch,
        tankId,
        drawingId,
        pngBytes,
        timeoutMs,
      }),
    () =>
      checkRejectTextAndOtherTankEmpty({
        baseUrl,
        fetch,
        tankId,
        otherTankId: resolvedOtherTankId,
        invalidDrawingId: resolvedInvalidDrawingId,
        templateId,
        timeoutMs,
      }),
    () => checkCleanupUnauthorized({ baseUrl, fetch, timeoutMs }),
  ];

  const results = [];
  const lines = [];
  let allPassed = true;

  for (const runCheck of checks) {
    const result = await runCheck();
    const line = formatCheckLine(result);
    results.push(result);
    lines.push(line);
    if (!result.ok) {
      allPassed = false;
    }
    if (typeof onLine === "function") {
      onLine(line);
    }
  }

  return {
    ok: allPassed,
    exitCode: allPassed ? 0 : 1,
    results,
    lines,
  };
}

export async function runCli(
  argv,
  {
    fetch = globalThis.fetch,
    stdout = (line) => console.log(line),
    stderr = (line) => console.error(line),
    timeoutMs = REQUEST_TIMEOUT_MS,
  } = {},
) {
  if (!Array.isArray(argv) || argv.length !== 1 || argv[0].startsWith("-")) {
    stderr(USAGE);
    return 1;
  }

  const parsed = parseTargetUrl(argv[0]);
  if (!parsed.ok) {
    stderr(parsed.error);
    return 1;
  }

  const summary = await runLiveChecks({
    baseUrl: parsed.baseUrl,
    fetch,
    timeoutMs,
    onLine: (line) => {
      stdout(line);
    },
  });

  return summary.exitCode;
}
