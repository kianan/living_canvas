export const CANVAS_SIZE = 1024;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface RectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Maps a screen (client) coordinate into backing canvas coordinate space.
 */
export function clientToCanvasPoint(
  clientX: number,
  clientY: number,
  rect: RectLike,
  canvasWidth: number = CANVAS_SIZE,
  canvasHeight: number = CANVAS_SIZE,
): Point {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0 };
  }

  return {
    x: ((clientX - rect.left) / rect.width) * canvasWidth,
    y: ((clientY - rect.top) / rect.height) * canvasHeight,
  };
}
