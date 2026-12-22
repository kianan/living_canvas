import type { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import type { PreviewServer, ViteDevServer } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../src/shared/id.js";
import type { Drawing } from "../src/shared/types.js";
import { createFakeApiMiddleware, fakeApiPlugin } from "./fakeApi.js";

function makePng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(67);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

interface MockResponseResult {
  statusCode: number;
  headers: Map<string, string>;
  body: Buffer;
}

async function runMiddleware(
  middleware: ReturnType<typeof createFakeApiMiddleware>,
  options: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: Uint8Array;
  },
): Promise<{ nextCalled: boolean; response: MockResponseResult }> {
  const reqStream = new PassThrough();
  const req = Object.assign(reqStream, {
    method: options.method,
    url: options.url,
    headers: {
      host: "localhost:4274",
      ...(options.headers ?? {}),
    },
  }) as unknown as IncomingMessage;

  const headers = new Map<string, string>();
  let resolveDone!: (result: {
    nextCalled: boolean;
    response: MockResponseResult;
  }) => void;
  const done = new Promise<{
    nextCalled: boolean;
    response: MockResponseResult;
  }>((resolve) => {
    resolveDone = resolve;
  });

  const resState = {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    setHeader(name: string, value: string | number | readonly string[]) {
      headers.set(
        name.toLowerCase(),
        Array.isArray(value) ? value.join(", ") : String(value),
      );
      return resState;
    },
    end(chunk?: Buffer | Uint8Array | string) {
      resState.headersSent = true;
      resState.writableEnded = true;
      const body =
        chunk === undefined
          ? Buffer.alloc(0)
          : Buffer.isBuffer(chunk)
            ? chunk
            : typeof chunk === "string"
              ? Buffer.from(chunk)
              : Buffer.from(chunk);
      resolveDone({
        nextCalled: false,
        response: { statusCode: resState.statusCode, headers, body },
      });
      return resState;
    },
  };

  const res = resState as unknown as ServerResponse;

  middleware(req, res, () => {
    resolveDone({
      nextCalled: true,
      response: {
        statusCode: resState.statusCode,
        headers,
        body: Buffer.alloc(0),
      },
    });
  });

  if (options.body) {
    reqStream.end(Buffer.from(options.body));
  } else {
    reqStream.end();
  }

  return done;
}

describe("fakeApiPlugin", () => {
  const originalFakeApi = process.env.LC_FAKE_API;

  afterEach(() => {
    if (originalFakeApi === undefined) {
      delete process.env.LC_FAKE_API;
    } else {
      process.env.LC_FAKE_API = originalFakeApi;
    }
  });

  it("is inactive unless LC_FAKE_API is 1", () => {
    const plugin = fakeApiPlugin();
    const configureServer = plugin.configureServer as (
      server: ViteDevServer,
    ) => void;
    const configurePreviewServer = plugin.configurePreviewServer as (
      server: PreviewServer,
    ) => void;

    delete process.env.LC_FAKE_API;
    const devUseUnset = vi.fn();
    const previewUseUnset = vi.fn();
    configureServer({
      middlewares: { use: devUseUnset },
    } as unknown as ViteDevServer);
    configurePreviewServer({
      middlewares: { use: previewUseUnset },
    } as unknown as PreviewServer);
    expect(devUseUnset).not.toHaveBeenCalled();
    expect(previewUseUnset).not.toHaveBeenCalled();

    process.env.LC_FAKE_API = "0";
    const devUseZero = vi.fn();
    const previewUseZero = vi.fn();
    configureServer({
      middlewares: { use: devUseZero },
    } as unknown as ViteDevServer);
    configurePreviewServer({
      middlewares: { use: previewUseZero },
    } as unknown as PreviewServer);
    expect(devUseZero).not.toHaveBeenCalled();
    expect(previewUseZero).not.toHaveBeenCalled();

    process.env.LC_FAKE_API = "1";
    const devUseActive = vi.fn();
    const previewUseActive = vi.fn();
    configureServer({
      middlewares: { use: devUseActive },
    } as unknown as ViteDevServer);
    configurePreviewServer({
      middlewares: { use: previewUseActive },
    } as unknown as PreviewServer);
    expect(devUseActive).toHaveBeenCalledTimes(1);
    expect(previewUseActive).toHaveBeenCalledTimes(1);
  });

  it("serves POST and GET on /api/drawings and passes other paths to next()", async () => {
    const middleware = createFakeApiMiddleware();
    const sessionId = newId();
    const drawingId = newId();

    const otherResult = await runMiddleware(middleware, {
      method: "GET",
      url: "/display/",
    });
    expect(otherResult.nextCalled).toBe(true);

    const postResult = await runMiddleware(middleware, {
      method: "POST",
      url: `/api/drawings?s=${sessionId}&id=${drawingId}&t=fish-basic`,
      headers: { "content-type": "image/png" },
      body: makePng(64, 64),
    });
    expect(postResult.nextCalled).toBe(false);
    expect(postResult.response.statusCode).toBe(201);
    expect(postResult.response.headers.get("cache-control")).toBe("no-store");
    const created = JSON.parse(
      postResult.response.body.toString("utf8"),
    ) as Drawing;
    expect(created.id).toBe(drawingId);
    expect(created.sessionId).toBe(sessionId);

    const getResult = await runMiddleware(middleware, {
      method: "GET",
      url: `/api/drawings?s=${sessionId}`,
    });
    expect(getResult.nextCalled).toBe(false);
    expect(getResult.response.statusCode).toBe(200);
    const listed = JSON.parse(getResult.response.body.toString("utf8")) as {
      drawings: Drawing[];
    };
    expect(listed.drawings).toEqual([created]);
  });
});
