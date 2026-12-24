import * as THREE from 'three/webgpu';
import { CORNER, GRID, HALF_ROAD, SPACING, TOWN_SIZE } from '../../core/town';
import { merged } from '../geometry';
import { groundMaterial } from '../surfaces/groundMaterial';
import { surface } from '../surfaces/library';

/** A flat block with rounded corners, from the ground up to `top`. */
function slab(x0: number, z0: number, x1: number, z1: number, r: number, top: number) {
  const s = new THREE.Shape();
  s.moveTo(x0 + r, z0);
  s.lineTo(x1 - r, z0);
  if (r) s.absarc(x1 - r, z0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, z1 - r);
  if (r) s.absarc(x1 - r, z1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, z1);
  if (r) s.absarc(x0 + r, z1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, z0 + r);
  if (r) s.absarc(x0 + r, z0 + r, r, Math.PI, Math.PI * 1.5, false);
  return new THREE.ExtrudeGeometry(s, { depth: top, bevelEnabled: false, curveSegments: 10 }).rotateX(Math.PI / 2).translate(0, top, 0);
}

/** The road surface, the blocks with their pavements, and the land around the town. */
export function addGround(scene: THREE.Scene) {
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320).rotateX(-Math.PI / 2).translate(TOWN_SIZE / 2, 0, TOWN_SIZE / 2),
    groundMaterial(surface('asphalt'), { puddles: 1, tracks: true }),
  );
  road.receiveShadow = true;
  scene.add(road);

  const kerbs: THREE.BufferGeometry[] = [];
  const paving: THREE.BufferGeometry[] = [];
  const grass: THREE.BufferGeometry[] = [];
  const area = (x0: number, z0: number, x1: number, z1: number, r: number, inner: [number, number, number, number]) => {
    kerbs.push(slab(x0, z0, x1, z1, r, 0.12));
    paving.push(slab(x0 + 0.2, z0 + 0.2, x1 - 0.2, z1 - 0.2, Math.max(0, r - 0.2), 0.125));
    grass.push(slab(...inner, 0, 0.14));
  };
  for (let a = 0; a < GRID - 1; a++)
    for (let b = 0; b < GRID - 1; b++) {
      const [x0, z0] = [a * SPACING + HALF_ROAD, b * SPACING + HALF_ROAD];
      const [x1, z1] = [x0 + SPACING - 2 * HALF_ROAD, z0 + SPACING - 2 * HALF_ROAD];
      area(x0, z0, x1, z1, CORNER, [x0 + 3.5, z0 + 3.5, x1 - 3.5, z1 - 3.5]);
    }
  const [lo, hi, far, end] = [-HALF_ROAD, TOWN_SIZE + HALF_ROAD, -500, TOWN_SIZE + 500];
  area(far, far, end, lo, 0, [far, far, end, lo - 3.5]);
  area(far, hi, end, end, 0, [far, hi + 3.5, end, end]);
  area(far, lo, lo, hi, 0, [far, lo - 3.5, lo - 3.5, hi + 3.5]);
  area(hi, lo, end, hi, 0, [hi + 3.5, lo - 3.5, end, hi + 3.5]);
  const materials = [
    [kerbs, groundMaterial(surface('plaster'), { tint: '#b4b1aa', puddles: 0.2 })],
    [paving, groundMaterial(surface('paving'), { puddles: 0.6 })],
    [grass, groundMaterial(surface('grass'))],
  ] as const;
  for (const [parts, material] of materials) scene.add(merged([...parts], material, false));
}
