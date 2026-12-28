// Stars stay in the sky: above the moon's ground, and not on the ringed planet
// at the upper left of the picture.
const SKY_BOTTOM = 0.8;
const PLANET = { right: 0.31, top: 0.06, bottom: 0.46 };

function starPlace(random: () => number) {
  const x = random();
  const y = random() * SKY_BOTTOM;
  const onPlanet = x < PLANET.right && y > PLANET.top && y < PLANET.bottom;
  return {
    x: onPlanet ? PLANET.right + (x / PLANET.right) * (1 - PLANET.right) : x,
    y,
  };
}

export function createSky(random: () => number) {
  return {
    stars: Array.from({ length: 52 }, () => ({
      ...starPlace(random),
      radius: 0.002 + random() * 0.0035,
      phase: random(),
      period: 3 + random() * 3,
    })),
    interval: 40 + random() * 50,
    startX: 0.08 + random() * 0.52,
    startY: 0.08 + random() * 0.4,
  };
}

type Sky = ReturnType<typeof createSky>;

export function starAt(star: Sky["stars"][number], time: number) {
  // Peak rate is 0.08 * 2π/3, under 40% of even the dimmest value.
  const wave = Math.sin(2 * Math.PI * (star.phase + time / star.period));
  return {
    x: star.x,
    y: star.y,
    radius: star.radius,
    opacity: 0.51 + 0.08 * wave,
  };
}

export const TRAIL_LENGTH = 24;

// Sample one descending path at slightly earlier times for the fading tail.
export function shootingStarAt(sky: Sky, time: number, index: number) {
  if (time < sky.interval) return null;
  const progress = (time % sky.interval) / 2.5;
  if (progress >= 1) return null;
  const strength = 1 - index / TRAIL_LENGTH;
  const distance = progress - index * 0.008;
  return {
    x: sky.startX + distance * 0.28,
    y: sky.startY + distance * 0.16,
    radius: 0.003 + strength * 0.003,
    opacity: 0.5 * strength * strength * Math.sin(Math.PI * progress) ** 2,
  };
}
