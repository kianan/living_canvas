import type { SessionStorage } from "../shared/session";
import type { Backdrop, ThemeManifest } from "../shared/types";

export function nextBackdrop(ids: readonly string[], current: string): string {
  return ids[(ids.indexOf(current) + 1) % ids.length];
}

export function readBackdrop(
  theme: ThemeManifest,
  storage: SessionStorage,
): Backdrop {
  const list = theme.backdrops;
  if (!list) {
    return {
      id: theme.name,
      name: theme.title,
      ...theme.background,
      scenery: theme.scenery ?? [],
    };
  }
  try {
    const saved = JSON.parse(storage.getItem("lc.backdrop") ?? "null");
    return list.find((item) => item.id === saved?.id) ?? list[0];
  } catch {
    return list[0];
  }
}

export function saveBackdrop(
  storage: SessionStorage,
  { id, top, bottom }: Backdrop,
): void {
  try {
    // Cache the gradient for first paint, before the manifest arrives.
    storage.setItem("lc.backdrop", JSON.stringify({ id, top, bottom }));
  } catch {
    // The choice still works for this visit.
  }
}

export function backdropUrl(theme: string, image: string): string {
  return `/themes/${theme}/backdrops/${image}`;
}

// Texture coordinates start at the bottom left. Crop the top or both sides.
export function backdropCrop(imageAspect: number, screenAspect: number) {
  const width = Math.min(1, screenAspect / imageAspect);
  const height = Math.min(1, imageAspect / screenAspect);
  return { width, height, x: (1 - width) / 2, y: 0 };
}
