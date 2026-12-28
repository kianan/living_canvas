import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect, Plugin } from "vite";
import { createDrawingsHandler } from "./drawingsHandler.js";
import { createMeHandler } from "./meHandler.js";
import { createMemoryStore } from "./memoryStore.js";
import { createMemoryMembershipStore } from "./membershipStore.js";
import { createTankHandler } from "./tankHandler.js";
import type { Notifier } from "./types.js";

const DRAWINGS_PATH = "/api/drawings";

type StreamingRequestInit = RequestInit & { duplex: "half" };

const noopNotifier: Notifier = {
  async drawingAdded(): Promise<void> {
    // No realtime broadcast in the local fake API.
  },
};

function incomingMessageToWebStream(
  req: IncomingMessage,
): ReadableStream<Uint8Array<ArrayBuffer>> {
  let closed = false;

  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      req.on("data", (chunk: Buffer | string) => {
        if (closed) {
          return;
        }
        const bytes =
          typeof chunk === "string"
            ? new TextEncoder().encode(chunk)
            : new Uint8Array(chunk);
        controller.enqueue(bytes);
      });
      req.on("end", () => {
        if (!closed) {
          closed = true;
          controller.close();
        }
      });
      req.on("error", (err) => {
        if (!closed) {
          closed = true;
          controller.error(err);
        }
      });
    },
    cancel() {
      closed = true;
      req.destroy();
    },
  });
}

function buildWebRequest(req: IncomingMessage, url: URL): Request {
  const method = (req.method ?? "GET").toUpperCase();
  const headers = new Headers();

  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, value);
    }
  }

  if (method === "GET" || method === "HEAD") {
    return new Request(url, { method, headers });
  }

  const init: StreamingRequestInit = {
    method,
    headers,
    body: incomingMessageToWebStream(req),
    duplex: "half",
  };
  return new Request(url, init);
}

async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  handler: (request: Request) => Promise<Response>,
): Promise<void> {
  const request = buildWebRequest(req, url);
  const response = await handler(request);

  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });

  const body = Buffer.from(await response.arrayBuffer());
  res.end(body);
}

export function createFakeApiMiddleware(): Connect.NextHandleFunction {
  const store = createMemoryStore();
  const membership = createMemoryMembershipStore(store);
  const tank = createTankHandler(membership);
  const me = createMeHandler({
    verify: membership.verify,
    async member(id) {
      if (!membership.members.has(id))
        membership.members.set(id, { plan: "member" });
      const plan = membership.plans.find(
        (row) => row.id === membership.members.get(id)?.plan,
      )!;
      return {
        plan: plan.id,
        canChoose: plan.can_choose,
        maxChoice: plan.max_animals,
        tanks: await Promise.all(
          [...membership.tanks]
            .filter(([, tank]) => tank.owner === id)
            .map(([id, tank]) => ({
              id,
              animals: tank.animals,
              ...membership.dates.get(id)!,
            }))
            .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))
            .slice(0, 20)
            .map(async (tank) => ({
              ...tank,
              count: await store.count(tank.id),
            })),
        ),
      };
    },
  });
  const drawings = createDrawingsHandler({ store, notifier: noopNotifier });

  return (req, res, next) => {
    const rawUrl = req.url ?? "/";
    const host = req.headers.host || "localhost";
    let url: URL;
    try {
      url = new URL(rawUrl, `http://${host}`);
    } catch {
      next();
      return;
    }

    const handler =
      url.pathname === "/api/me"
        ? me
        : url.pathname === "/api/tank"
          ? tank
          : url.pathname === DRAWINGS_PATH
            ? drawings
            : null;
    if (!handler) {
      next();
      return;
    }

    void handleApiRequest(req, res, url, handler).catch(() => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
      }
      if (!res.writableEnded) {
        res.end(JSON.stringify({ error: "internal_error" }));
      }
    });
  };
}

export function fakeApiPlugin(): Plugin {
  return {
    name: "living-canvas-fake-api",
    configureServer(server) {
      if (process.env.LC_FAKE_API !== "1") {
        return;
      }
      server.middlewares.use(createFakeApiMiddleware());
    },
    configurePreviewServer(server) {
      if (process.env.LC_FAKE_API !== "1") {
        return;
      }
      server.middlewares.use(createFakeApiMiddleware());
    },
  };
}
