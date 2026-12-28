import { tankPlan, type TankPlan } from "../shared/tank";
import type { ThemeManifest } from "../shared/types";

export function availableTypes(
  theme: ThemeManifest,
  types?: TankPlan["types"],
) {
  if (types === null) return theme.templates;
  const guest = (theme.unlockOrder ?? theme.templates).slice(0, 10);
  const allowed = theme.templates.filter((id) => (types ?? guest).includes(id));
  return allowed.length ? allowed : [theme.templates[0]];
}

const key = (id: string) => "lc.colorPlan." + id.toLowerCase();

export function startupTypes(theme: ThemeManifest, id: string) {
  if (import.meta.env.VITE_TRANSPORT !== "cloud") return theme.templates;
  try {
    const cached = tankPlan.parse(
      JSON.parse(localStorage.getItem(key(id)) ?? "null"),
    );
    return availableTypes(theme, cached.types);
  } catch {
    return availableTypes(theme);
  }
}

export async function fetchTypes(theme: ThemeManifest, id: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch("/api/tank?s=" + encodeURIComponent(id), {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok || response.headers.has("X-Plan-Unavailable"))
      return availableTypes(theme);
    const plan = tankPlan.parse(await response.json());
    try {
      localStorage.setItem(key(id), JSON.stringify(plan));
    } catch {
      // Storage may be disabled. The current answer is still usable.
    }
    return availableTypes(theme, plan.types);
  } catch {
    return availableTypes(theme);
  } finally {
    clearTimeout(timer);
  }
}
