import * as THREE from 'three/webgpu';
import { cycleBands } from '../../core/town';
import { tramLinks } from '../../core/hazards/tram';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import type { Part } from './part';

/** Split long source segments before assigning each piece to one streamed square. */
export function addMappedWays(group: THREE.Group, part: Part) {
  const { town, square } = part;
  if (!square || !town.details || !town.squares) return;
  const size = town.squares.size;
  const centre = { x: square.x + size / 2, z: square.z + size / 2 };
  const paths: THREE.Matrix4[] = [], edges: THREE.Matrix4[] = [];
  const tracks = tramLinks(town);
  const rails: THREE.Matrix4[] = [], beds: THREE.Matrix4[] = [];
  for (const { a, b, separated, kind } of town.details.lines.near(centre, size / 2)) {
    if (separated) continue;
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    const count = Math.ceil(length / 5);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const x = a.x + dx * t, z = a.z + dz * t;
      if (x < square.x || x >= square.x + size || z < square.z || z >= square.z + size) continue;
      const p = { x, z };
      if (town.hitsBuilding(p)) continue;
      const { road, far } = town.network.locate(p);
      const onRoad = far < road.half || !!town.network.junctionAt(p);
      const strip = (width: number, y: number, offset = 0) =>
        new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).scale(new THREE.Vector3(width, 1, length / count + 0.04))
          .setPosition(x + dz / length * offset, y, z - dx / length * offset);
      if (kind === 'cycle') {
        // Keep road markings and the exam's existing cycle bands authoritative on the carriageway.
        if (onRoad || far < road.half + 0.9 || (far < road.half + 3.8 && cycleBands(road).some(b => b.isTrack))) continue;
        paths.push(strip(1.85, 0.148));
        for (const side of [-1, 1]) edges.push(strip(0.06, 0.151, side * 0.88));
        continue;
      }
      // The simulated tram already has rails following its wheel path.
      if (kind === 'tram' && far < road.half + 3 && road.links.some(l => tracks.has(l))) continue;
      const height = onRoad ? 0.014 : 0.154;
      if (!onRoad) beds.push(strip(2.55, height - 0.008));
      for (const side of [-1, 1]) rails.push(strip(0.095, height, side * 0.7175));
    }
  }
  const plane = onceShape('mapped strip', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  function lay(name: string, tint: string, places: THREE.Matrix4[]) {
    if (places.length) group.add(instanced(plane, once(name, () => matt(tint)), places, false));
  }
  lay('separate cycleway', '#924d40', paths);
  lay('cycleway edging', '#d2cabe', edges);
  lay('rail ballast', '#645f56', beds);
  lay('rail head', '#96999b', rails);
}
