import type { Town, Pose } from './index';

export function terrainGrade(town: Town, car: Pose) {
  if (!town.profiles) return 0;
  const { road, along, far } = town.network.locate(car);
  const samples = town.profiles[road.id];
  if (!samples || far > road.half) return 0;
  const path = road.path;
  const t = along / path.length;
  const i = samples.findIndex(([s]) => s >= t);
  if (i < 0) return 0;
  const [a, h] = samples[Math.max(0, i - 2)];
  const [b, k] = samples[Math.min(samples.length - 1, i + 1)];
  const slope = (k - h) / ((b - a) * path.length);
  return Math.abs(slope) <= 0.25 ? slope * Math.cos(car.heading - path.pose(along).heading) : 0;
}
