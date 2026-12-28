/** Metres per second for somebody who crosses at lights; nobody dawdles there. */
export const WALK = 1.35;

/**
 * How fast somebody walks: 1.34 m/s on average, usually within 0.2 of it (the figure most often used for free walking).
 * That about one in twelve is clearly slower, for example an old person or one with a small child, is estimated.
 */
export function paceOf(random: () => number) {
  if (random() < 0.08) return 0.85 + random() * 0.2;
  // The sum of some even numbers is nearly a normal distribution.
  const bell = (random() + random() + random() + random() - 2) * Math.sqrt(3);
  return Math.min(1.8, Math.max(0.9, 1.34 + 0.2 * bell));
}
