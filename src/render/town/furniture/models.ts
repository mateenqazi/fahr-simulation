import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { painted } from '../../geometry';
import { SIZE } from './plan';

/** All models stand on the ground at y = 0 and look to +z. Their colours are in the points, so they share one material. */
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const tube = (top: number, bottom: number, h: number, x: number, y: number, z: number, color: string, sides = 12) =>
  painted(new THREE.CylinderGeometry(top, bottom, h, sides).translate(x, y, z), color);
/** A thin round bar between two points */
function bar(a: [number, number, number], b: [number, number, number], r: number, color: string, sides = 5) {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const way = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r, r, way.length(), sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()));
  return painted(g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2), color);
}
export const join = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;

const STEEL = '#8d9296', DARK = '#33383b', STONE = '#a9a59b';

/** Pole and timetable case; the round sign and the name are pictures. */
export const stopPole = () => join([
  tube(0.035, 0.035, 3.05, 0, 1.525, 0, '#6d7478', 8),
  box(0.5, 0.78, 0.07, 0, 1.4, -0.06, '#4b5256'),
  ...[-1, 1].flatMap((side) => [
    box(0.43, 0.7, 0.012, 0, 1.4, -0.06 + side * 0.04, '#f1efe6'),
    ...[0.24, 0.17, 0.1, 0.03, -0.04, -0.11, -0.18, -0.25].map((y, k) => box(k ? 0.36 : 0.4, k ? 0.018 : 0.05, 0.005, 0, 1.4 + y, -0.06 + side * 0.047, k ? '#8b8f90' : '#1d6b48')),
  ]),
]);

const [WIDE, DEEP] = SIZE.shelter;
/** Frame, roof and bench of a shelter */
export const shelterFrame = () => join([
  box(WIDE, 0.09, DEEP, 0, 2.42, 0, '#3c4346'),
  box(WIDE - 0.1, 0.02, DEEP - 0.1, 0, 2.365, 0, '#c9cdcd'),
  ...[-1, 1].flatMap((s) => [box(0.07, 2.4, 0.07, s * (WIDE / 2 - 0.06), 1.2, -DEEP / 2 + 0.06, '#3c4346'), box(0.07, 2.4, 0.07, s * (WIDE / 2 - 0.06), 1.2, 0.25, '#3c4346')]),
  ...[-0.6, 0.6].map((x) => box(0.05, 2.4, 0.05, x, 1.2, -DEEP / 2 + 0.06, '#3c4346')),
  ...[0.12, 2.3].map((y) => box(WIDE - 0.1, 0.05, 0.05, 0, y, -DEEP / 2 + 0.06, '#3c4346')),
  box(2.2, 0.05, 0.36, -0.35, 0.47, -DEEP / 2 + 0.36, '#8a6a48'),
  ...[-1.2, 0.5].map((x) => box(0.05, 0.45, 0.3, x, 0.225, -DEEP / 2 + 0.36, '#3c4346')),
]);
export const shelterGlass = () => mergeGeometries([
  new THREE.PlaneGeometry(WIDE - 0.15, 2.1).translate(0, 1.22, -DEEP / 2 + 0.06),
  ...[-1, 1].map((s) => new THREE.PlaneGeometry(0.88, 2.1).rotateY(Math.PI / 2).translate(s * (WIDE / 2 - 0.06), 1.22, -DEEP / 2 + 0.5)),
])!;

/**
 * Stairs to the underground. The ground has no holes, so the way down is drawn: each step is darker than the one before,
 * and the low walls hide that it is flat.
 */
export function entrance() {
  const [w, d] = SIZE.metro;
  const parts = [-1, 1].map((s) => box(0.16, 0.46, d, s * (w / 2 - 0.08), 0.23, 0, STONE));
  parts.push(box(w, 0.46, 0.16, 0, 0.23, -d / 2 + 0.08, STONE));
  const paint = new THREE.Color();
  const [first, last] = [new THREE.Color('#97938a'), new THREE.Color('#050506')];
  const steps = 9, deep = 0.33;
  for (let k = 0; k < steps; k++) {
    const light = (1 - k / steps) ** 1.7;
    const z = d / 2 - 0.12 - (k + 0.5) * deep;
    parts.push(painted(new THREE.BoxGeometry(w - 0.3, 0.02, deep).translate(0, 0.165, z), paint.lerpColors(last, first, light)));
    // The edge of each step catches the light.
    parts.push(painted(new THREE.BoxGeometry(w - 0.3, 0.022, 0.05).translate(0, 0.167, z + deep / 2 - 0.03), paint.lerpColors(last, new THREE.Color('#d8d2bf'), light)));
  }
  const rest = d - 0.24 - steps * deep;
  parts.push(box(w - 0.3, 0.02, rest + 0.1, 0, 0.165, -d / 2 + 0.12 + rest / 2, '#050506'));
  // Inside, the walls get dark to the back.
  for (const s of [-1, 1]) for (const [from, to, tint] of [[-d / 2 + 0.16, -0.6, '#0c0c0d'], [-0.6, 0.7, '#3b3a37']] as const)
    parts.push(box(0.012, 0.3, to - from, s * (w / 2 - 0.166), 0.3, (from + to) / 2, tint));
  parts.push(box(w - 0.32, 0.3, 0.012, 0, 0.3, -d / 2 + 0.166, '#0c0c0d'));
  const rail = (a: [number, number], b: [number, number]) => {
    for (const y of [1.05, 0.75]) parts.push(bar([a[0], y, a[1]], [b[0], y, b[1]], y > 1 ? 0.03 : 0.018, STEEL, 6));
    const count = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8);
    for (let k = 0; k <= count; k++) {
      const [x, z] = [a[0] + ((b[0] - a[0]) * k) / count, a[1] + ((b[1] - a[1]) * k) / count];
      parts.push(bar([x, 0.44, z], [x, 1.05, z], 0.02, STEEL));
    }
  };
  const [x, back, front] = [w / 2 - 0.08, -d / 2 + 0.08, d / 2 - 0.08];
  rail([-x, back], [-x, front]);
  rail([x, back], [x, front]);
  rail([-x, back], [x, back]);
  return join(parts);
}
export const metroPole = () => tube(0.05, 0.05, 3.75, 0, 1.875, 0, '#5d6468', 8);
/** The bodies of the blue square and the green round sign; their letters are pictures. */
export const metroBox = () => box(0.16, 0.86, 0.86, 0, 3.25, 0, '#0b3f86');
export const suburbanDisc = () => painted(new THREE.CylinderGeometry(0.44, 0.44, 0.16, 28).rotateZ(Math.PI / 2).translate(0, 3.25, 0), '#0f6e34');

export function canopy() {
  const [w, d] = SIZE.canopy;
  const parts = [box(w, 0.6, d, 0, 4.75, 0, '#e9ebe9'), box(w + 0.04, 0.16, d + 0.04, 0, 4.6, 0, '#3f5564'), box(w - 0.3, 0.02, d - 0.3, 0, 4.44, 0, '#f7f7f2')];
  for (const x of [-3, 3]) {
    parts.push(box(0.35, 4.5, 0.35, x, 2.25, 0, '#c9cdce'), box(4, 0.17, 1.1, x, 0.13, 0, '#b9b6ad'));
    for (const s of [-1.1, 1.1]) {
      parts.push(box(0.75, 1.65, 0.55, x + s, 1.0, 0, '#dfe2e1'), box(0.77, 0.3, 0.57, x + s, 1.72, 0, '#3f5564'));
      for (const side of [-1, 1]) parts.push(
        box(0.42, 0.2, 0.02, x + s, 1.4, side * 0.285, '#17201c'),
        ...[-0.18, 0, 0.18].map((at, k) => box(0.09, 0.32, 0.08, x + s + at, 0.98, side * 0.31, ['#2c2f31', '#2f7a43', '#c9a227'][k])),
      );
    }
  }
  return join(parts);
}
export const pricePole = () => join([box(1.35, 3.9, 0.22, 0, 2.25, 0, '#e4e7e6'), box(1.1, 0.5, 0.16, 0, 0.25, 0, '#777d80')]);

export const stele = () => join([box(0.95, 0.12, 0.6, 0, 0.12, 0, '#8d897f'), box(0.72, 1.6, 0.3, 0, 0.95, 0, '#9b968a'), box(0.78, 0.07, 0.36, 0, 1.78, 0, '#8d897f')]);

export const fountain = () => join([
  painted(new THREE.CylinderGeometry(1.5, 1.55, 0.55, 24, 1, true).translate(0, 0.28, 0), STONE),
  painted(new THREE.CylinderGeometry(1.28, 1.28, 0.3, 24, 1, true).scale(-1, 1, 1).translate(0, 0.42, 0), '#7f7b72'),
  painted(new THREE.RingGeometry(1.28, 1.5, 24).rotateX(-Math.PI / 2).translate(0, 0.555, 0), '#bab5a9'),
  tube(0.16, 0.24, 1.15, 0, 0.62, 0, '#98938a'),
  tube(0.55, 0.16, 0.2, 0, 1.25, 0, '#a5a197', 16),
  painted(new THREE.SphereGeometry(0.17, 10, 7).translate(0, 1.42, 0), '#98938a'),
]);
export const water = () => mergeGeometries([new THREE.CircleGeometry(1.28, 24).rotateX(-Math.PI / 2).translate(0, 0.44, 0), new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2).translate(0, 1.352, 0)])!;

export const clockPole = () => join([
  tube(0.05, 0.08, 3.2, 0, 1.6, 0, DARK, 10), tube(0.14, 0.16, 0.35, 0, 0.27, 0, DARK, 10),
  painted(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 20).rotateX(Math.PI / 2).translate(0, 3.6, 0), DARK),
]);

/** Foot and roof of an advertising column; the posters are a picture around it. */
export const columnBody = () => join([
  tube(0.68, 0.72, 0.35, 0, 0.18, 0, '#5b6160', 20), tube(0.74, 0.74, 0.12, 0, 3.26, 0, '#4a5551', 20),
  painted(new THREE.CylinderGeometry(0.12, 0.78, 0.35, 20).translate(0, 3.49, 0), '#4a5551'),
]);
export const columnPosters = () => new THREE.CylinderGeometry(0.64, 0.64, 2.9, 20, 1, true).translate(0, 1.78, 0);

/** White, so that each one can have its own colour */
export function container() {
  const [w, d] = SIZE.container;
  return join([
    box(w, 1.25, d, 0, 0.78, 0, '#ffffff'), box(w * 0.86, 0.22, d * 0.82, 0, 1.5, 0, '#e2e2e2'),
    box(w + 0.05, 0.06, d + 0.05, 0, 1.38, 0, '#d0d0d0'), box(w - 0.12, 0.1, d - 0.12, 0, 0.13, 0, '#3a3a3a'),
    ...[-0.36, 0.36].flatMap((x) => [painted(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 12).rotateX(Math.PI / 2).translate(x, 1.12, d / 2 + 0.01), '#1b1c1c')]),
    box(0.62, 0.36, 0.015, 0, 0.66, d / 2 + 0.008, '#f3f3ee'),
  ]);
}

export const postBox = () => join([
  tube(0.045, 0.045, 1, 0, 0.5, -0.02, '#6d7478', 8),
  box(0.52, 0.72, 0.36, 0, 1.2, 0, '#f6c200'), box(0.56, 0.06, 0.42, 0, 1.58, 0.01, '#f6c200'),
  box(0.42, 0.045, 0.02, 0, 1.46, 0.183, '#1a1a18'), box(0.3, 0.22, 0.012, 0, 1.14, 0.184, '#f4f2e8'),
  ...[0.06, 0.01, -0.04].map((y) => box(0.22, 0.014, 0.006, 0, 1.15 + y, 0.191, '#55554e')),
]);

export const cabinet = () => join([
  box(1.02, 0.14, 0.4, 0, 0.12, 0, '#6d6f6c'), box(0.98, 1.08, 0.36, 0, 0.72, 0, '#a3a8a4'), box(1.04, 0.05, 0.42, 0, 1.28, 0, '#8d928e'),
  box(0.012, 0.98, 0.01, 0, 0.72, 0.182, '#5d625f'), box(0.03, 0.12, 0.02, 0.07, 0.78, 0.188, '#3f4341'),
]);

export const bin = () => join([
  tube(0.03, 0.03, 1.12, 0, 0.56, -0.2, '#5d6266', 8),
  tube(0.21, 0.18, 0.62, 0, 0.72, 0, '#8b9195', 14), tube(0.225, 0.225, 0.05, 0, 0.99, 0, '#6a7074', 14),
  tube(0.12, 0.21, 0.1, 0, 1.09, 0, '#6a7074', 14), box(0.2, 0.09, 0.012, 0, 0.93, 0.2, '#1d1f20'),
]);

export const bollard = () => join([
  tube(0.055, 0.06, 0.92, 0, 0.46, 0, '#3e4447', 10), painted(new THREE.SphereGeometry(0.07, 8, 5).translate(0, 0.94, 0), '#3e4447'), tube(0.06, 0.06, 0.09, 0, 0.78, 0, '#e8e6df', 10),
]);

/** A stand for one bicycle, which leans on it */
export function hoop() {
  const [w, h, c] = [0.36, 0.82, 0.12];
  const line: [number, number][] = [[-w, 0], [-w, h - c], [-w + c, h], [w - c, h], [w, h - c], [w, 0]];
  return join(line.slice(1).map((p, k) => bar([0, line[k][1], line[k][0]], [0, p[1], p[0]], 0.024, '#9aa0a3')));
}

/** A city bicycle that looks to +z; its frame is white and takes a colour. */
export function bicycle() {
  const [r, back, front] = [0.34, -0.52, 0.55];
  const wheel = (z: number) => painted(new THREE.TorusGeometry(r, 0.022, 4, 16).rotateY(Math.PI / 2).translate(0, r, z), '#1c1d1e');
  const spokes = (z: number) => [0, 1, 2].map((k) => {
    const [y, w] = [Math.sin((k * Math.PI) / 3) * r, Math.cos((k * Math.PI) / 3) * r];
    return bar([0, r - y, z - w], [0, r + y, z + w], 0.004, '#a7abad', 3);
  });
  const frame = '#ffffff';
  const [crank, seat, head]: [number, number, number][] = [[0, 0.3, -0.08], [0, 0.78, -0.24], [0, 0.76, 0.36]];
  return join([
    wheel(back), wheel(front), ...spokes(back), ...spokes(front),
    bar(crank, seat, 0.017, frame), bar(crank, head, 0.02, frame), bar(seat, head, 0.016, frame),
    bar([0, r, back], crank, 0.012, frame), bar([0, r, back], seat, 0.011, frame), bar([0, r, front], [0, 0.98, 0.3], 0.015, frame),
    bar([-0.27, 1.0, 0.2], [0, 1.0, 0.31], 0.013, STEEL), bar([0.27, 1.0, 0.2], [0, 1.0, 0.31], 0.013, STEEL),
    bar(seat, [0, 0.94, -0.29], 0.013, STEEL), box(0.15, 0.06, 0.25, 0, 0.97, -0.3, '#26221f'),
    painted(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 10).rotateZ(Math.PI / 2).translate(0.03, 0.3, -0.08), '#5b6063'),
    box(0.1, 0.015, 0.36, 0, 0.72, back - 0.02, '#3a3d3f'),
  ]);
}

/** Wooden planks on dark iron, as in the parks; one sits looking to +z. */
export function seat() {
  const wood = '#87603f';
  const parts = [-0.16, -0.02, 0.12].map((z) => box(1.75, 0.045, 0.12, 0, 0.46, z, wood));
  parts.push(box(1.75, 0.12, 0.04, 0, 0.66, -0.26, wood), box(1.75, 0.12, 0.04, 0, 0.83, -0.29, wood));
  for (const x of [-0.7, 0.7]) parts.push(box(0.06, 0.45, 0.05, x, 0.22, 0.14, DARK), box(0.06, 0.9, 0.05, x, 0.45, -0.24, DARK), box(0.06, 0.05, 0.42, x, 0.42, -0.04, DARK));
  return join(parts);
}
