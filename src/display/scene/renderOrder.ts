import { ARRIVING_RENDER_ORDER, SHOWING_RENDER_ORDER } from "./constants";
import { type FishEntry } from "./fishEntry";

export function updateRenderOrder(
  fishEntries: readonly FishEntry[],
  leavingEntries: readonly FishEntry[],
): void {
  const regular: FishEntry[] = [];
  const arriving: FishEntry[] = [];
  const showing: FishEntry[] = [];

  for (const entry of fishEntries) {
    if (entry.phase === "showing") {
      showing.push(entry);
    } else if (entry.phase === "arriving") {
      arriving.push(entry);
    } else {
      regular.push(entry);
    }
  }
  for (const entry of leavingEntries) {
    regular.push(entry);
  }

  regular.sort((a, b) => a.renderZ - b.renderZ);
  for (let i = 0; i < regular.length; i += 1) {
    const baseOrder = i * 2;
    regular[i].mesh.renderOrder = baseOrder;
    const tagMesh = regular[i].tagMesh;
    if (tagMesh) {
      tagMesh.renderOrder = baseOrder + 1;
    }
  }
  for (let i = 0; i < arriving.length; i += 1) {
    const baseOrder = ARRIVING_RENDER_ORDER + i * 2;
    arriving[i].mesh.renderOrder = baseOrder;
    const tagMesh = arriving[i].tagMesh;
    if (tagMesh) {
      tagMesh.renderOrder = baseOrder + 1;
    }
  }
  for (let i = 0; i < showing.length; i += 1) {
    const baseOrder = SHOWING_RENDER_ORDER + i * 2;
    showing[i].mesh.renderOrder = baseOrder;
    const tagMesh = showing[i].tagMesh;
    if (tagMesh) {
      tagMesh.renderOrder = baseOrder + 1;
    }
  }
}
