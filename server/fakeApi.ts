import { tankId, tankPlan } from "../src/shared/tank.js";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect, Plugin } from "vite";
import { createDrawingsHandler } from "./drawingsHandler.js";
import { memoryDeletion } from "./deleteAccount.js";
import { bearerToken, createMeHandler } from "./meHandler.js";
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
    deletion: memoryDeletion(membership, store),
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
  const drawings = createDrawingsHandler({
    store,
    notifier: noopNotifier,
    readPlan: (id) => membership.plan(id),
    async readProtection(id) {
      const row = membership.tanks.get(id);
      return row ? [{ protected: row.protected }] : [];
    },
  });

  async function limitsFixture(request: Request) {
    const params = new URL(request.url).searchParams;
    const id = tankId.safeParse(params.get("s"));
    const max = tankPlan.shape.maxAnimals.safeParse(Number(params.get("max")));
    if (request.method !== "POST" || !id.success || !max.success)
      return new Response(null, { status: 400 });
    membership.testLimits.set(id.data, max.data);
    return Response.json({ ok: true });
  }

  // Cloud tests need to inspect drawings beyond the public newest 60.
  async function protectedFixture(request: Request) {
    const params = new URL(request.url).searchParams;
    if (request.method === "POST") {
      const sessionId = randomUUID();
      const count = params.get("count") === "500" ? 500 : 100;
      const now = new Date().toISOString();
      membership.dates.set(sessionId, { createdAt: now, lastUsedAt: now });
      membership.tanks.set(sessionId, {
        protected: true,
        owner: await membership.verify(bearerToken(request) ?? ""),
        animals: null,
        key_hash: null,
      });
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
        "base64",
      );
      const first = randomUUID();
      for (let i = 0; i < count; i++) {
        await store.save({
          sessionId,
          id: i ? randomUUID() : first,
          templateId: "fish-basic",
          png,
        });
      }
      return Response.json({ sessionId, first });
    }
    const all = await store.list(params.get("s") ?? "", Infinity);
    return Response.json(all.map((drawing) => drawing.id));
  }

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
      url.pathname === "/__test/limits"
        ? limitsFixture
        : url.pathname === "/__test/protected"
          ? protectedFixture
          : url.pathname === "/api/me"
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
