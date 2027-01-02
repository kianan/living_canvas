import { TANK_REDUCED_MOTION_SPEED_SCALE } from "../tankMotion";

export const MAX_DT_SECONDS = 0.1;
export const MAX_TRACKED_FRAME_INTERVAL_MS = 2_000;

export const CAMERA_FOV = 50;
export const CAMERA_NEAR = 0.1;
export const CAMERA_FAR = 100;
export const CAMERA_Z = 10;

export const MIN_DEPTH_Z = -6;
export const MAX_DEPTH_Z = 2;

export const FOG_NEAR = 10;
export const FOG_FAR = 32;

// World-unit long side for a baseSize=1 fish (~16% of 16:9 viewport width at middle depth z=-2).
export const FISH_BASE_SIZE = 3.2;
export const PLANE_WIDTH_SEGMENTS = 24;
export const VIEWPORT_MARGIN = 0.15;

export const MIN_SPEED = 0.9;
export const MAX_SPEED = 2.2;
export const MIN_BOB_AMPLITUDE = 0.12;
export const MAX_BOB_AMPLITUDE = 0.3;
export const MIN_BOB_FREQUENCY = 1.2;
export const MAX_BOB_FREQUENCY = 2.4;

export const REDUCED_MOTION_SPEED_SCALE = TANK_REDUCED_MOTION_SPEED_SCALE;
export const FRAME_TIME_WINDOW = 60;
export const BODY_WAVE_PROGRAM_CACHE_KEY = "fish-body-wave-v3";
export const PUFFY_BODY_WAVE_PROGRAM_CACHE_KEY = "fish-puffy-body-wave-v3";
export const QR_CLEARANCE_MARGIN_PX = 24;
export const SPLASH_RENDER_ORDER = 500;
export const ARRIVING_RENDER_ORDER = 900;
export const SHOWING_RENDER_ORDER = 1000;
