import { createHash } from "node:crypto";
import {
  registered,
  registration,
  tankId,
  tankPlan,
  visit,
  visitResult,
} from "../src/shared/tank.js";
import { bearerToken } from "./meHandler.js";
import type { MembershipStore } from "./membershipStore.js";
import { unlimited } from "./plans.js";

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function unavailablePlan(): Response {
  const response = json(unlimited);
  response.headers.set("X-Plan-Unavailable", "1");
  return response;
}

export function createTankHandler(store: MembershipStore | null) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "GET") {
      const id = tankId.safeParse(new URL(request.url).searchParams.get("s"));
      if (!id.success) return json({ error: "invalid_request" }, 400);
      try {
        const snapshot = await store?.plan(id.data);
        if (snapshot === undefined) return unavailablePlan();
        if (!snapshot) return json(unlimited);
        const response = json(tankPlan.parse(snapshot.plan));
        response.headers.set("X-Animal-Limit", "active");
        if (snapshot.signInMax !== null)
          response.headers.set("X-Sign-In-Max", String(snapshot.signInMax));
        return response;
      } catch {
        return unavailablePlan();
      }
    }
    if (request.method !== "POST")
      return json({ error: "method_not_allowed" }, 405);
    const signed = request.headers.has("Authorization");
    const parsed = (signed ? visit : registration).safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) return json({ error: "invalid_request" }, 400);
    const { s, key } = parsed.data;
    const hash = key ? createHash("sha256").update(key).digest("hex") : null;
    if (signed) {
      try {
        if (!store) throw new Error();
        const token = bearerToken(request);
        const user = token && (await store.verify(token));
        if (!user) return json({ error: "unauthorized" }, 401);
        return json(
          visitResult.parse({ ok: await store.claim(s, hash, user) }),
        );
      } catch {
        return json({ error: "unavailable" }, 503);
      }
    }
    if (!hash) return json({ error: "invalid_request" }, 400);
    if (await store?.register(s, hash).catch(() => false)) {
      return json(registered.parse({ ok: true }));
    }
    return json({ error: "unavailable" }, 503);
  };
}
