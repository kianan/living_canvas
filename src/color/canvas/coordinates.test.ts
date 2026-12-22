import { describe, expect, it } from "vitest";
import { CANVAS_SIZE, clientToCanvasPoint } from "./coordinates";

describe("clientToCanvasPoint", () => {
  it("maps 1:1 coordinates when rect matches backing canvas at origin", () => {
    const rect = { left: 0, top: 0, width: CANVAS_SIZE, height: CANVAS_SIZE };

    expect(clientToCanvasPoint(0, 0, rect)).toEqual({ x: 0, y: 0 });
    expect(clientToCanvasPoint(512, 256, rect)).toEqual({ x: 512, y: 256 });
    expect(clientToCanvasPoint(1024, 1024, rect)).toEqual({ x: 1024, y: 1024 });
  });

  it("scales up coordinates when canvas is rendered smaller than 1024px", () => {
    const rect = { left: 0, top: 0, width: 512, height: 512 };

    expect(clientToCanvasPoint(128, 256, rect)).toEqual({ x: 256, y: 512 });
    expect(clientToCanvasPoint(512, 512, rect)).toEqual({ x: 1024, y: 1024 });
  });

  it("scales down coordinates when canvas is rendered larger than 1024px", () => {
    const rect = { left: 0, top: 0, width: 2048, height: 2048 };

    expect(clientToCanvasPoint(1024, 512, rect)).toEqual({ x: 512, y: 256 });
  });

  it("subtracts rect offset before scaling", () => {
    const rect = { left: 120, top: 80, width: 1024, height: 1024 };

    expect(clientToCanvasPoint(120, 80, rect)).toEqual({ x: 0, y: 0 });
    expect(clientToCanvasPoint(632, 592, rect)).toEqual({ x: 512, y: 512 });
  });

  it("handles combined scaling and offset accurately", () => {
    const rect = { left: 48, top: 64, width: 512, height: 512 };

    expect(clientToCanvasPoint(48, 64, rect)).toEqual({ x: 0, y: 0 });
    expect(clientToCanvasPoint(176, 448, rect)).toEqual({ x: 256, y: 768 });
    expect(clientToCanvasPoint(304, 320, rect)).toEqual({ x: 512, y: 512 });
    expect(clientToCanvasPoint(560, 576, rect)).toEqual({ x: 1024, y: 1024 });
  });

  it("supports asymmetric scaling and custom backing dimensions", () => {
    const rect = { left: 10, top: 20, width: 200, height: 100 };

    const result = clientToCanvasPoint(110, 45, rect, 800, 400);
    expect(result.x).toBeCloseTo(400);
    expect(result.y).toBeCloseTo(100);
  });

  it("preserves out-of-bounds coordinates without clamping", () => {
    const rect = { left: 100, top: 100, width: 512, height: 512 };

    expect(clientToCanvasPoint(50, 75, rect)).toEqual({ x: -100, y: -50 });
    expect(clientToCanvasPoint(662, 612, rect)).toEqual({ x: 1124, y: 1024 });
  });

  it("returns origin when rect has non-positive dimensions", () => {
    expect(
      clientToCanvasPoint(100, 200, { left: 10, top: 20, width: 0, height: 512 }),
    ).toEqual({ x: 0, y: 0 });
    expect(
      clientToCanvasPoint(100, 200, { left: 10, top: 20, width: 512, height: 0 }),
    ).toEqual({ x: 0, y: 0 });
  });
});
