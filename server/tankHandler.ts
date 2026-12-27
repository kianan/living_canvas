import { createHash } from "node:crypto";
import {
  registered,
  registration,
  tankId,
  tankPlan,
} from "../src/shared/tank.js";
import type { MembershipStore } from "./membershipStore.js";
import { unlimited } from "./plans.js";

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function createTankHandler(store: MembershipStore | null) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "GET") {
      const id = tankId.safeParse(new URL(request.url).searchParams.get("s"));
      if (!id.success) return json({ error: "invalid_request" }, 400);
      try {
        return json(tankPlan.parse((await store?.plan(id.data)) ?? unlimited));
      } catch {
        return json(unlimited);
      }
    }
    if (request.method !== "POST")
      return json({ error: "method_not_allowed" }, 405);
    const parsed = registration.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) return json({ error: "invalid_request" }, 400);
    const { s, key } = parsed.data;
    const hash = createHash("sha256").update(key).digest("hex");
    if (await store?.register(s, hash).catch(() => false)) {
      return json(registered.parse({ ok: true }));
    }
    return json({ error: "unavailable" }, 503);
  };
}
