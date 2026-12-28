import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { net, roundedShape, type Point } from '../../geometry';
import { ambientLine } from './InteriorLighting';
import type { Parts } from './InteriorMaterials';

/** Black and grey plastic and cloth, as in the car of a driving school. BRONZE is the trim, now satin metal. */
export const INK = '#3a3b3c', STONE = '#525354', BRONZE = '#8d9092', CHARCOAL = '#2b2c2d';
export const pad = (w: number, h: number, d: number, r = 0.006) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
export const pipe = (points: Point[], radius: number, segments = 20) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, radius, 10);

/** A padded post with a rounded rectangular section, swept from the belt line to the roof. */
function pillar(spine: Point[], width: number, depth: number) {
  const section = roundedShape(width, depth, Math.min(width, depth) * 0.36).getPoints(4);
  const curve = new THREE.CatmullRomCurve3(spine.map((p) => new THREE.Vector3(...p)));
  return net(curve.getPoints(20).map((p, i) => {
    const tangent = curve.getTangent(i / 20);
    const across = new THREE.Vector3(1, 0, 0).cross(tangent).normalize();
    const inward = tangent.clone().cross(across);
    return section.map((v) => p.clone().addScaledVector(inward, v.x).addScaledVector(across, v.y).toArray() as Point);
  }));
}

function seat(parts: Parts, x: number, z: number) {
  const back = (w: number, h: number, d: number, dx: number, y: number, dz: number) =>
    pad(w, h, d, 0.052).rotateX(0.13).translate(x + dx, y, z + dz);
  parts.add('leather', INK, back(0.484, 0.645, 0.134, 0, 0.838, 0),
    pad(0.48, 0.129, 0.48, 0.053).translate(x, 0.49, z - 0.214));
  parts.add('cloth', '#4a4b4d', back(0.316, 0.484, 0.045, 0, 0.844, -0.07));
  for (const s of [-1, 1]) {
    parts.add('leather', STONE, back(0.094, 0.53, 0.16, s * 0.195, 0.837, -0.061));
    parts.add('aluminium', '#9caaaf', new THREE.CylinderGeometry(0.006, 0.006, 0.12, 10).translate(x + s * 0.065, 1.17, z + 0.04));
    parts.add('cloth', '#77797b', pipe([[x + s * 0.153, 0.62, z - 0.119], [x + s * 0.153, 0.86, z - 0.09], [x + s * 0.153, 1.06, z - 0.062]], 0.0016));
  }
  parts.add('leather', '#3f4041', back(0.253, 0.164, 0.132, 0, 1.27, 0.045));
}

/** The door cards overlap the lower ends of the window posts so there is no exposed gap. */
export function addCabin(parts: Parts, group: THREE.Group) {
  parts.add('cloth', CHARCOAL, pad(1.63, 0.092, 2.92, 0.032).translate(0, 0.277, 0.388));
  parts.add('cloth', '#8f8e8a', pad(1.36, 0.063, 1.853, 0.028).translate(0, 1.463, 0.611));
  parts.add('plastic', INK, pad(1.34, 0.051, 0.086, 0.022).translate(0, 1.43, -0.292));
  parts.add('rubber', '#0f1011', pad(1.34, 0.021, 0.034).translate(0, 1.423, -0.334));
  parts.add('plastic', INK, pad(0.17, 0.043, 0.19, 0.02).translate(0, 1.416, -0.216));
  parts.add('plastic', CHARCOAL, pad(1.57, 0.64, 0.15, 0.045).translate(0, 0.65, 1.848));
  for (const s of [-1, 1]) {
    const front: Point[] = [[s * 0.795, 0.91, -1.071], [s * 0.736, 1.19, -0.678], [s * 0.654, 1.426, -0.289]];
    parts.add('rubber', '#101112', pillar(front, 0.076, 0.11));
    parts.add('cloth', '#7d7c79', pillar(front.map(([x, y, z]) => [x - s * 0.019, y - 0.005, z + 0.007]), 0.06, 0.083));
    parts.add('plastic', INK,
      pillar([[s * 0.789, 0.912, 0.682], [s * 0.731, 1.225, 0.669], [s * 0.641, 1.45, 0.633]], 0.074, 0.099),
      pillar([[s * 0.78, 0.91, 1.83], [s * 0.706, 1.24, 1.654], [s * 0.625, 1.446, 1.44]], 0.11, 0.19),
      pad(0.087, 0.066, 1.872, 0.028).translate(s * 0.649, 1.42, 0.618));
    parts.add('rubber', '#121314', pipe([[s * 0.756, 0.937, -1.03], [s * 0.711, 1.185, -0.646],
      [s * 0.65, 1.385, -0.267], [s * 0.648, 1.398, 0.3], [s * 0.646, 1.398, 1.4]], 0.01, 42));
    parts.add('cloth', '#8a8985', pad(0.393, 0.024, 0.163, 0.011).rotateX(-0.02).translate(s * 0.36, 1.424, -0.193));
    parts.add('plastic', INK, pipe([[s * 0.637, 1.402, 0.22], [s * 0.588, 1.363, 0.26],
      [s * 0.588, 1.363, 0.418], [s * 0.637, 1.402, 0.458]], 0.012));
    // Door shell, window channel and padded upper rail.
    parts.add('plastic', CHARCOAL, pad(0.118, 0.61, 2.83, 0.038).translate(s * 0.812, 0.626, 0.407));
    parts.add('rubber', '#111213', pad(0.066, 0.038, 2.799, 0.012).translate(s * 0.814, 0.962, 0.408));
    parts.add('leather', INK, pad(0.133, 0.073, 2.8, 0.021).translate(s * 0.805, 0.931, 0.405));
    for (const [middle, length] of [[-0.037, 1.327], [1.223, 1.134]]) {
      parts.add('leather', STONE, pad(0.064, 0.205, length, 0.026).translate(s * 0.76, 0.785, middle));
      parts.add('leather', '#404142', pad(0.111, 0.067, length * 0.68, 0.029).translate(s * 0.712, 0.726, middle + 0.11));
      parts.add('gloss', CHARCOAL, pad(0.024, 0.065, 0.208, 0.011).translate(s * 0.728, 0.84, middle - 0.126));
      parts.add('aluminium', BRONZE, pad(0.033, 0.018, 0.148, 0.008).rotateX(-0.082).translate(s * 0.709, 0.845, middle - 0.125));
      group.add(ambientLine(pad(0.004, 0.003, length - 0.036, 0.001).translate(s * 0.738, 0.897, middle)));
      parts.add('aluminium', BRONZE, pad(0.012, 0.008, length - 0.028, 0.003).translate(s * 0.741, 0.89, middle));
    }
    parts.add('cloth', '#26272a', pad(0.007, 0.579, 0.046, 0.003).rotateZ(s * 0.21).translate(s * 0.694, 1.045, 0.663));
    seat(parts, s * 0.37, s === 1 ? 0.656 : 0.746);
    seat(parts, s * 0.37, 1.59);
  }
}
