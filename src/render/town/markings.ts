import { color } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { HALF_ROAD, isAllowed, laneLine, ZEBRA, type Point, type Road } from '../../core/town';
import { paintGlow } from '../car/headlight';
import { instanced } from '../geometry';
import { once, onceShape } from '../once';
import { eachApproach } from './approaches';
import { addParkingBays } from './parkingBays';
import type { Part } from './part';

const STRIPE = 0.5;
const DASH = 3;
/** The centre line: in towns 3 metres and a gap of 6, outside 4 and 8. Where nobody should pass, as before junctions and crossings, the gap is only half a line. */
const CENTRE = { town: 3, outside: 4, dense: 40, crossing: 20 };
/** Pieces of a long line on straight streets; on bent ones they are shorter. */
const LONG = 6;

export const paintMaterial = () => once('paint', () => {
  const material = new THREE.MeshStandardNodeMaterial({ color: '#dcdad2', roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // The glass beads in the paint shine in our own headlights.
  material.emissiveNode = color('#dcdad2').mul(paintGlow());
  return material;
});

/** Centre lines, stop lines, zebra crossings and the places for parking. */
export function addMarkings(scene: THREE.Object3D, part: Part) {
  addParkingBays(scene, part);
  const places: THREE.Matrix4[] = [];
  /** `wide` goes over the road, `long` in the direction of the heading. */
  const paint = ({ x, z }: Point, heading: number, wide: number, long: number) =>
    places.push(new THREE.Matrix4().makeRotationY(-heading).scale(new THREE.Vector3(wide, 1, long)).setPosition(x, 0.012, z));

  /** Large streets: a double line in the middle, and short lines between the lanes, closer together before a junction */
  const isHere = (road: Road, metres: number) => !part.owns || part.owns(road, metres);
  const paintLanes = (road: Road) => {
    const { path, links, oneway } = road;
    const [start, end] = [links[0].from.reach + 1, path.length - links[0].to.reach - 1];
    if (!oneway)
      for (let s = start, step = path.bends.length ? 1.5 : LONG; s < end; s += step) {
        const long = Math.min(step, end - s);
        if (!isHere(road, s + long / 2)) continue;
        for (const right of [-0.13, 0.13]) {
          const p = path.beside(s + long / 2, right);
          paint(p, p.heading, 0.12, long + 0.05);
        }
      }
    // Between the two lanes of each direction
    for (const right of oneway ? [laneLine(links[0])] : [-laneLine(links[1]), laneLine(links[0])]) {
      for (let s = start + 1; s < end - DASH; ) {
        if (isHere(road, s + DASH / 2)) {
          const p = path.beside(s + DASH / 2, right);
          paint(p, p.heading, 0.12, DASH);
        }
        const toJunction = right < 0 ? s - start : end - s;
        s += DASH + (toJunction < 40 ? DASH / 2 : 2 * DASH);
      }
    }
  };

  for (const road of part.roads) {
    const { path, links } = road;
    const isWide = links[0].lanes.length > 1;
    if (isWide) {
      paintLanes(road);
      continue;
    }
    if (road.oneway || road.plain) continue;
    const zebras = [...part.town.walkwaysNear(path.pose(path.length / 2), path.length / 2 + 10)].filter((c) => c.road === road);
    const end = path.length - links[0].to.reach - 1;
    // Whether a road is outside of the town is estimated from its limit.
    const dash = road.limit > 50 ? CENTRE.outside : CENTRE.town;
    const start = links[0].from.reach + 2;
    // A bend between two roads is no junction.
    const [before, behind] = links.map((l) => (l.arrival.control === 'bend' ? 0 : CENTRE.dense));
    const crossings = [...zebras, ...(part.town.fords?.along(road) ?? [])];
    for (let s = start, gap = 0; s < end; s += dash + gap) {
      const middle = s + dash / 2;
      const isDense = end - s < before || s - start < behind || crossings.some((c) => Math.abs(c.metres - middle) < CENTRE.crossing);
      gap = isDense ? dash / 2 : 2 * dash;
      if (!isHere(road, middle)) continue;
      // The centre line stops at a crossing.
      if (crossings.some((c) => Math.abs(c.metres - middle) < (ZEBRA + dash) / 2)) continue;
      const p = path.pose(middle);
      paint(p, p.heading, 0.14, dash);
    }
  }
  eachApproach(part, (link, at) => {
    if (!isAllowed(link)) return;
    const { arrival, to, road } = link;
    const { half } = road;
    const [middle, wide] = road.oneway ? [0, 2 * half - 0.6] : [half / 2, half - 0.3];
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
  for (const { road, metres } of part.crossings)
    for (let right = -HALF_ROAD + STRIPE; right < HALF_ROAD; right += 2 * STRIPE) {
      const p = road.path.beside(metres, right);
      paint(p, p.heading, STRIPE, ZEBRA);
    }
  scene.add(instanced(onceShape('flat', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), paintMaterial(), places, false));
}
