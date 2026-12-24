import * as THREE from 'three/webgpu';
import { BOX, control, CROSSINGS, GRID, HALF_ROAD, SPACING, ZEBRA } from '../../core/town';
import { matt } from '../materials';
import { instanced } from '../geometry';
import { eachApproach } from './approaches';

const STRIPE = 0.5;

/** Is this place on a zebra crossing? The centre line stops there. */
const onZebra = (x: number, z: number) =>
  CROSSINGS.some((c) => Math.abs(c.x - x) < ZEBRA / 2 + 1.5 && Math.abs(c.z - z) < ZEBRA / 2 + 1.5);

/** Centre lines, stop lines and zebra crossings. */
export function addMarkings(scene: THREE.Scene) {
  const places: THREE.Matrix4[] = [];
  const paint = (x: number, z: number, w: number, d: number) =>
    places.push(new THREE.Matrix4().makeScale(w, 1, d).setPosition(x, 0.012, z));
  for (let line = 0; line < GRID; line++)
    for (let part = 0; part < GRID - 1; part++)
      for (let s = BOX + 2; s < SPACING - BOX - 1; s += 6) {
        const middle = part * SPACING + s + 1.5;
        if (!onZebra(line * SPACING, middle)) paint(line * SPACING, middle, 0.14, 3);
        if (!onZebra(middle, line * SPACING)) paint(middle, line * SPACING, 3, 0.14);
      }
  eachApproach((i, j, heading, at) => {
    if (!['stop', 'light'].includes(control(i, j, heading))) return;
    const p = at(-BOX - 0.4, HALF_ROAD / 2);
    if (heading % 2) paint(p.x, p.z, 0.5, HALF_ROAD - 0.3);
    else paint(p.x, p.z, HALF_ROAD - 0.3, 0.5);
  });
  for (const { x, z, vertical } of CROSSINGS)
    for (let across = -HALF_ROAD + STRIPE; across < HALF_ROAD; across += 2 * STRIPE) {
      if (vertical) paint(x + across, z, STRIPE, ZEBRA);
      else paint(x, z + across, ZEBRA, STRIPE);
    }
  const paintMaterial = matt('#dcdad2', { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  scene.add(instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), paintMaterial, places, false));
}
