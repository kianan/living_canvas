import { z } from "zod";
import { newId } from "../shared/id.js";
import type { SessionStorage } from "../shared/session.js";
import {
  registration,
  registered,
  visit,
  visitResult,
} from "../shared/tank.js";

const savedKey = z.object({ key: z.uuidv4(), retry: z.boolean() });

export async function registerTank(
  storage: SessionStorage,
  s: string,
  fresh: boolean,
  token?: string,
): Promise<boolean | undefined> {
  try {
    const name = "lc.tankKey." + s;
    const saved = storage.getItem(name);
    const entry = saved ? savedKey.parse(JSON.parse(saved)) : null;
    if (!token && (entry ? !entry.retry : !fresh)) return;
    const key = entry?.key ?? (fresh ? newId() : undefined);
    if (key && (!entry || entry.retry)) {
      // Reserve the single retry before sending, even if the tab closes mid-request.
      const pending = JSON.stringify({ key, retry: !entry });
      storage.setItem(name, pending);
      if (storage.getItem(name) !== pending) return;
    }
    if (token) {
      const response = await fetch("/api/tank", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(visit.parse({ s, key })),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return;
      const { ok } = visitResult.parse(await response.json());
      if (ok && key)
        storage.setItem(name, JSON.stringify({ key, retry: false }));
      return ok;
    }
    const response = await fetch("/api/tank", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(registration.parse({ s, key })),
    });
    if (response.ok && registered.safeParse(await response.json()).success) {
      storage.setItem(name, JSON.stringify({ key, retry: false }));
    }
  } catch {
    // Storage and registration are optional. Keep showing the tank.
  }
}
