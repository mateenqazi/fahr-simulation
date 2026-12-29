import type { Road } from './network';

export type CountRow = [number, string, number, number, number, number, string, string];
const measurements = new WeakMap<Road, { daily: number; date: string; source: string; offset: number }>();
export const countOn = (road: Road) => measurements.get(road);

export function applyCounts(roads: readonly Road[], rows: CountRow[]) {
  for (const [id, name, x, z, offset, daily, date, source] of rows) {
    const road = roads[id];
    if (!road || road.name !== name || !(daily > 0 && daily < 200000 && offset >= 0 && offset < 23)) continue;
    const start = road.links[0].from;
    if (start.x === x && start.z === z) measurements.set(road, { daily, date, source, offset });
  }
}

/** A bounded simulation weight. Daily totals carry no directional or hourly information. */
export function demandFactor(road: Road) {
  const count = countOn(road);
  if (!count) return 1;
  const lanes = road.links.reduce((sum,l) => sum + (l.closed ? 0 : l.lanes.length), 0);
  return Math.max(.65, Math.min(1.45, Math.pow(count.daily / (5000 * Math.max(1, lanes)), .25)));
}
