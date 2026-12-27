export function createDrift(id: string, random: () => number) {
  const dust = id === "wreck";
  const snow = id === "ice";
  return Array.from({ length: dust ? 60 : snow ? 90 : 75 }, () => ({
    x: 0.012 + random() * 0.976,
    phase: random(),
    speed: (snow ? 0.014 : 0.007) * (0.7 + random() * 0.6),
    sinking: snow,
    // Snow has to be seen from the sofa; dust only just.
    radius: dust
      ? 0.002 + random() * 0.002
      : snow
        ? 0.0035 + random() * 0.005
        : 0.003 + random() * 0.0035,
    opacity: (dust ? 0.2 : snow ? 0.5 : 0.42) + random() * 0.15,
  }));
}

export function driftAt(
  dot: ReturnType<typeof createDrift>[number],
  time: number,
) {
  const progress = (dot.phase + time * dot.speed) % 1;
  return {
    x: dot.x + 0.01 * Math.sin(time * 0.35 + dot.phase * 2 * Math.PI),
    y: dot.sinking ? progress : 1 - progress,
    radius: dot.radius,
    opacity: dot.opacity * Math.min(1, progress * 20, (1 - progress) * 20),
  };
}
