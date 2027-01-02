import type { FishEntry } from "./scene/fishEntry";
import { updateRenderOrder } from "./scene/renderOrder";
import {
  poseRotationY,
  exitRotationY,
  turnFromRotationY,
} from "./scene/stagePoses";
import type { MotionPose } from "./motions";
import { computePlaneSize } from "./scene/fishLook";
import { describe, expect, it } from "vitest";
import { parseDataUrlToBlob } from "./scene/loadImage";

describe("parseDataUrlToBlob", () => {
  it("decodes binary base64 with escaped whitespace and MIME parameters", async () => {
    const blob = parseDataUrlToBlob(
      "data:IMAGE/PNG;charset=utf-8;BASE64,AA%20%2F%2F",
    );
    expect(blob.type).toBe("image/png");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
      new Uint8Array([0, 15, 255]),
    );
  });

  it("defaults to plain text for a percent-encoded payload without a type", async () => {
    const blob = parseDataUrlToBlob("data:,a%2Cb+c");
    expect(blob.type).toBe("text/plain");
    expect(await blob.text()).toBe("a,b+c");
  });

  it("rejects a missing separator", () => {
    expect(() => parseDataUrlToBlob("data:image/png")).toThrow("missing comma");
  });
});

describe("computePlaneSize", () => {
  it("scales the long side and preserves either orientation", () => {
    expect(computePlaneSize(400, 200, 2)).toEqual({ width: 6.4, height: 3.2 });
    expect(computePlaneSize(100, 400, 0.5)).toEqual({
      width: 0.4,
      height: 1.6,
    });
  });

  it("falls back to a unit-base square for invalid inputs", () => {
    expect(computePlaneSize(0, 100, NaN)).toEqual({ width: 3.2, height: 3.2 });
    expect(computePlaneSize(100, -1, 0)).toEqual({ width: 3.2, height: 3.2 });
  });
});

describe("stage rotations", () => {
  const pose: MotionPose = {
    x: 0,
    y: 0,
    z: 0,
    tilt: 0,
    squash: { x: 1, y: 1 },
    turn: 0.5,
    heading: 1,
    bodyWave: { phase: 0, amplitude: 1 },
  };

  it("mirrors the turn for left-facing art and clamps overshoot", () => {
    expect(poseRotationY(pose, "right")).toBeCloseTo(Math.PI / 3);
    expect(poseRotationY(pose, "left")).toBeCloseTo((2 * Math.PI) / 3);
    expect(poseRotationY(pose, "front")).toBe(0);
    expect(poseRotationY({ ...pose, turn: 1.01 }, "right")).toBe(0);
  });

  it("turns toward the exit except for front, walking or swaying animals", () => {
    expect(exitRotationY(-1, 1, "right", "swim")).toBe(Math.PI);
    expect(exitRotationY(-1, -1, "left", "swim")).toBe(0);
    expect(exitRotationY(-1, 1, "front", "swim")).toBe(0);
    expect(exitRotationY(-1, 1, "right", "walk")).toBe(0);
    expect(exitRotationY(-1, 1, "right", "sway")).toBe(0);
  });

  it("projects the turn with nose direction and snaps edge-on to zero", () => {
    expect(turnFromRotationY(Math.PI / 3, -1, "left")).toBeCloseTo(-0.5);
    expect(turnFromRotationY(Math.PI / 2, 1, "right")).toBe(0);
    expect(turnFromRotationY(Math.PI, 1, "front")).toBe(1);
  });
});

describe("updateRenderOrder", () => {
  function fish(phase: FishEntry["phase"], renderZ: number, named: boolean) {
    // Only these fields are used by the ordering pass.
    return {
      phase,
      renderZ,
      mesh: { renderOrder: -1 },
      name: named ? "Fin" : null,
      tagMesh: named ? { renderOrder: -1 } : null,
    } as FishEntry;
  }

  it.each([true, false])(
    "sorts by depth except for arrivals and shows (first named = %s)",
    (named) => {
      const active = [
        fish("showing", 1, named),
        fish("swimming", 2, named),
        fish("arriving", 0, named),
        fish("swimming", -5, !named),
        fish("showing", -1, !named),
        fish("arriving", -2, !named),
      ];
      const leaving = [fish("leaving", 1, named), fish("leaving", -3, !named)];
      updateRenderOrder(active, leaving);
      const entries = [...active, ...leaving];
      const orders = [1000, 6, 900, 0, 1002, 902, 4, 2];
      expect(entries.map((entry) => entry.mesh.renderOrder)).toEqual(orders);
      entries.forEach((entry, i) => {
        expect(entry.tagMesh?.renderOrder).toBe(
          entry.name ? orders[i] + 1 : undefined,
        );
      });
    },
  );
});
