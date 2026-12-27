import { hasCycleTrack, type Point, type Town } from '../../core/town';
import type { Amenity } from '../../core/town/details';

export interface Site extends Amenity { yaw: number; placement: 'mapped' | 'approximate'; displacement: number }

/** Assign by original position so unloading a neighbouring square cannot duplicate a fixture. */
export function streetSites(town: Town, square: Point): Site[] {
  if (!town.details || !town.squares) return [];
  const size = town.squares.size;
  const centre = { x: square.x + size/2, z: square.z + size/2 };
  const sites: Site[] = [];
  for (const p of town.details.amenities.near(centre, size/2)) {
    if (p.x < square.x || p.x >= square.x + size || p.z < square.z || p.z >= square.z + size) continue;
    const { road, along, right, far } = town.network.locate(p);
    const target = road.path.pose(Math.max(0, Math.min(along, road.path.length)));
    const yaw = Math.atan2(target.x - p.x, target.z - p.z);
    const half = p.kind === 'bench' || p.kind === 'rack' ? 0.9 : 0.22;
    const edge = road.half + (hasCycleTrack(road.links[right >= 0 ? 0 : 1]) ? 2.5 : 0.55);
    // A mapped stop may lie on the centre of a simplified lane. Only move it to a nearby kerb.
    const shift = Math.max(0, edge - far);
    if (shift > (p.kind === 'bus' ? 3 : 0.75)) continue;
    const x = p.x - shift * Math.sin(yaw), z = p.z - shift * Math.cos(yaw);
    const lines = town.details.lines.near({ x, z }, 3);
    const clear = [-half, 0, half].every(u => {
      const q = { x: x + u*Math.cos(yaw), z: z - u*Math.sin(yaw) };
      if (town.hitsBuilding(q) || town.network.onRoad(q)) return false;
      for (const { a, b, separated, kind } of lines) {
        if (separated) continue;
        const dx = b.x-a.x, dz = b.z-a.z;
        const t = Math.max(0, Math.min(1, ((q.x-a.x)*dx + (q.z-a.z)*dz)/(dx*dx + dz*dz)));
        if (Math.hypot(q.x-a.x-t*dx, q.z-a.z-t*dz) < (kind === 'cycle' ? 1.1 : 1.6)) return false;
      }
      return true;
    });
    if (clear) sites.push({ ...p, x, z, yaw, displacement: shift, placement: shift ? 'approximate' : 'mapped'  });
  }
  return sites;
}
