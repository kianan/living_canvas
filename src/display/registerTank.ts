import { z } from "zod";
import { newId } from "../shared/id.js";
import type { SessionStorage } from "../shared/session.js";
import { registration, registered } from "../shared/tank.js";

const savedKey = z.object({ key: z.uuidv4(), retry: z.boolean() });

export async function registerTank(
  storage: SessionStorage,
  s: string,
  fresh: boolean,
): Promise<void> {
  try {
    const name = "lc.tankKey." + s;
    const saved = storage.getItem(name);
    const entry = saved ? savedKey.parse(JSON.parse(saved)) : null;
    if (entry ? !entry.retry : !fresh) return;
    const key = entry?.key ?? newId();
    // Reserve the single retry before sending, even if the tab closes mid-request.
    const pending = JSON.stringify({ key, retry: !entry });
    storage.setItem(name, pending);
    if (storage.getItem(name) !== pending) return;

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
