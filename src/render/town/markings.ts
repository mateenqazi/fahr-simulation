import * as THREE from 'three/webgpu';
import { HALF_ROAD, ZEBRA, type Point, type Town } from '../../core/town';
import { matt } from '../materials';
import { instanced } from '../geometry';
import { eachApproach } from './approaches';

const STRIPE = 0.5;
const DASH = 3;

/** Centre lines, stop lines and zebra crossings. */
export function addMarkings(scene: THREE.Scene, town: Town) {
  const places: THREE.Matrix4[] = [];
  /** `wide` goes over the road, `long` in the direction of the heading. */
  const paint = ({ x, z }: Point, heading: number, wide: number, long: number) =>
    places.push(new THREE.Matrix4().makeRotationY(-heading).scale(new THREE.Vector3(wide, 1, long)).setPosition(x, 0.012, z));

  for (const road of town.network.roads) {
    const { path, links } = road;
    if (road.oneway || road.plain) continue;
    const zebras = town.crossings.filter((c) => c.road === road);
    const end = path.length - links[0].to.reach - 1;
    for (let s = links[0].from.reach + 2; s < end; s += 2 * DASH) {
      const middle = s + DASH / 2;
      // The centre line stops at a zebra crossing.
      if (zebras.some((c) => Math.abs(c.metres - middle) < (ZEBRA + DASH) / 2)) continue;
      const p = path.pose(middle);
      paint(p, p.heading, 0.14, DASH);
    }
  }
  eachApproach(town, ({ arrival, to, closed, road }, at) => {
    if (closed) return;
    const [middle, wide] = road.oneway ? [0, 2 * HALF_ROAD - 0.6] : [HALF_ROAD / 2, HALF_ROAD - 0.3];
    if (['stop', 'light'].includes(arrival.control)) {
      const p = at(-to.reach - 0.4, middle);
      paint(p, p.heading, wide, 0.5);
    }
    // Where one has to give way, the line has gaps.
    if (arrival.control === 'yield')
      for (let right = middle - wide / 2 + 0.35; right < middle + wide / 2; right += 0.95) {
        const p = at(-to.reach - 0.4, right);
        paint(p, p.heading, 0.55, 0.4);
      }
  });
  for (const { road, metres } of town.crossings)
    for (let right = -HALF_ROAD + STRIPE; right < HALF_ROAD; right += 2 * STRIPE) {
      const p = road.path.beside(metres, right);
      paint(p, p.heading, STRIPE, ZEBRA);
    }
  const paintMaterial = matt('#dcdad2', { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  scene.add(instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), paintMaterial, places, false));
}
