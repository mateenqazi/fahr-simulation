import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { net, plate, roundedShape, type Point } from '../../geometry';
import { addVent } from './AirVents';
import { CLUSTER } from './InstrumentCluster';
import { ambientGlow, ambientLine } from './InteriorLighting';
import { contactShadows, Parts } from './InteriorMaterials';
import { NAVIGATION } from './NavigationScreen';
import { buildKeys } from './SteeringButtons';

const DARK = '#1b1d20';
const SOFT = '#292c30';
const LIGHT = '#8d877c';
const METAL = '#878d92';

type Outline = [z: number, y: number][];

const box = (w: number, h: number, d: number, x: number, y: number, z: number, edge = 0.006, tilt = 0) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(edge, w / 2.01, h / 2.01, d / 2.01)).rotateX(tilt).translate(x, y, z);
const tube = (points: Point[], radius: number, segments = 24) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, radius, 10);
const round = (rx: number, ry: number, rz: number, x: number, y: number, z: number) =>
  new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz).translate(x, y, z);

/** The dashboard is `WIDE` metres to each side and bends towards the driver at the ends. */
const WIDE = 0.77;
const BEND = 0.12;
const bent = (x: number, z: number, y: number, wide = WIDE, bend = BEND): Point => {
  const u = (x / wide) ** 4;
  return [x, y - 0.02 * u, z + bend * u];
};

/** A long part with the same outline from left to right. */
function shelf(outline: Outline, wide = WIDE, bend = BEND, columns = 48) {
  const rows: Point[][] = [];
  for (let k = 0; k <= columns; k++) {
    const x = ((k / columns) * 2 - 1) * wide;
    rows.push(outline.map(([z, y]) => bent(x, z, y, wide, bend)));
  }
  return net(rows);
}

/** More points on an outline, so that shadows and round edges are soft */
function finer(outline: Outline, steps = 4): Outline {
  const curve = new THREE.CatmullRomCurve3(outline.map(([z, y]) => new THREE.Vector3(z, y, 0)), false, 'centripetal');
  return curve.getPoints((outline.length - 1) * steps).map((p) => [p.x, p.y]);
}

const TOP: Outline = finer([[-1.06, 0.975], [-0.95, 0.97], [-0.8, 0.96], [-0.62, 0.95], [-0.53, 0.94], [-0.475, 0.924], [-0.45, 0.904], [-0.441, 0.88], [-0.44, 0.866]]);
const LOWER: Outline = finer([[-0.44, 0.836], [-0.442, 0.8], [-0.447, 0.755], [-0.462, 0.735], [-0.468, 0.7], [-0.462, 0.655], [-0.47, 0.56], [-0.6, 0.42]]);

/** The height of the upper side at this depth */
function topAt(z: number) {
  const k = Math.max(1, TOP.findIndex(([end]) => end >= z));
  const [[z0, y0], [z1, y1]] = [TOP[k - 1], TOP[k]];
  return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
}

function seat(parts: Parts, x: number, z: number) {
  parts.add('cloth', '#34383c', round(0.24, 0.34, 0.09, x, 0.88, z), round(0.13, 0.085, 0.055, x, 1.27, z + 0.02), round(0.25, 0.1, 0.26, x, 0.5, z - 0.28));
  parts.add('leather', SOFT, round(0.06, 0.3, 0.12, x - 0.2, 0.84, z - 0.04), round(0.06, 0.3, 0.12, x + 0.2, 0.84, z - 0.04));
}

/** Where the instruments and the map screen stand */
export const CLUSTER_AT = { x: -0.37, y: 0.961, z: -0.452, tilt: -0.28 };
export const NAVIGATION_AT = { x: 0.05, y: 1.003, z: -0.44, tilt: -0.12, turn: -0.2 };

/** The hood keeps the sun away from the instruments. */
function instrumentHousing(parts: Parts) {
  const { x, y, z, tilt } = CLUSTER_AT;
  const [half, out] = [CLUSTER.w / 2, 0.034];
  const rows: Point[][] = [];
  // An arch over the instruments, from the left side over the top to the right side; it leans to the driver.
  for (let k = 0; k <= 40; k++) {
    const t = (k / 40) * 2 - 1;
    const angle = (t * Math.PI) / 2;
    const long = (Math.abs(Math.sin(angle)) ** 4.5 + Math.abs(Math.cos(angle)) ** 4.5) ** (-1 / 4.5);
    const [ax, ay] = [Math.sin(angle) * long, Math.cos(angle) * long];
    const ring = (more: number, dz: number, lift = 0): Point => [x + ax * (half + more), 0.9 + ay * (0.128 + more + lift), dz];
    rows.push([
      ring(0.004, z - 0.02), ring(0.006, z + 0.012), ring(0.008, z + 0.034), ring(0.013, z + 0.04), ring(0.02, z + 0.036), ring(0.026, z + 0.01),
      ring(out, z - 0.07, -0.004), ring(out + 0.01, z - 0.2, -0.045), ring(out + 0.02, z - 0.3, -0.09),
    ]);
  }
  parts.add('leather', '#202326', net(rows));
  parts.add('gloss', '#060708', box(CLUSTER.w + 0.012, CLUSTER.h + 0.012, 0.012, 0, 0, -0.008, 0.005).rotateX(tilt).translate(x, y, z));
}

/** The thin frame of the map screen and its foot */
function navigationHousing(parts: Parts) {
  const { x, y, z, tilt, turn } = NAVIGATION_AT;
  const frame = new THREE.ExtrudeGeometry(roundedShape(NAVIGATION.w + 0.009, NAVIGATION.h + 0.009, 0.013), {
    depth: 0.007, bevelEnabled: true, bevelSize: 0.0022, bevelThickness: 0.0022, bevelSegments: 4, curveSegments: 10,
  });
  parts.add('gloss', '#08090a', frame.translate(0, 0, -0.0098).rotateX(tilt).rotateY(turn).translate(x, y, z));
  const edge = new THREE.ExtrudeGeometry(roundedShape(NAVIGATION.w + 0.015, NAVIGATION.h + 0.015, 0.016), { depth: 0.002, bevelEnabled: false, curveSegments: 10 });
  parts.add('aluminium', '#8e959b', edge.translate(0, 0, -0.0125).rotateX(tilt).rotateY(turn).translate(x, y, z));
  parts.add('plastic', DARK, box(0.09, 0.09, 0.05, x, 0.93, z - 0.045, 0.012));
}

/** Joints between the parts of the dashboard: thin dark lines on its surface */
function seams(parts: Parts) {
  const onTop = (x: number, z: number): Point => {
    const [px, py, pz] = bent(x, z, topAt(z));
    return [px, py + 0.0012, pz];
  };
  // The cover of the passenger's airbag
  const [left, right, back, front] = [0.27, 0.65, -0.78, -0.56];
  const around: Point[] = [];
  for (let k = 0; k <= 10; k++) around.push(onTop(left + ((right - left) * k) / 10, back));
  for (let k = 0; k <= 10; k++) around.push(onTop(right, back + ((front - back) * k) / 10));
  for (let k = 0; k <= 10; k++) around.push(onTop(right - ((right - left) * k) / 10, front));
  for (let k = 0; k <= 10; k++) around.push(onTop(left, front - ((front - back) * k) / 10));
  parts.add('gloss', '#020202', tube(around, 0.0013, 160));
  // Along the front edge, and around the glove box
  const long: Point[] = Array.from({ length: 25 }, (_, k) => onTop(-0.75 + k * 0.0625, -0.5));
  parts.add('gloss', '#020202', tube(long, 0.0011, 120));
  for (let k = 0; k < 150; k++) {
    // A seam with thread beside the joint
    const x = -0.745 + k * 0.01;
    parts.add('cloth', '#b9b4a6', new THREE.BoxGeometry(0.0062, 0.0008, 0.0011).translate(...onTop(x, -0.494)));
  }
  const glove = roundedShape(0.36, 0.15, 0.02).getPoints(6).map((p): Point => [p.x + 0.46, p.y + 0.61, -0.458 + 0.12 * ((p.x + 0.46) / WIDE) ** 4]);
  parts.add('gloss', '#020202', tube([...glove, glove[0]], 0.0014, 120));
}

function trimBand(parts: Parts) {
  const chrome = '#b9bfc4';
  parts.add('chrome', chrome, shelf(finer([[-0.4405, 0.867], [-0.4365, 0.8655], [-0.4365, 0.8635], [-0.4405, 0.862]], 2)));
  parts.add('aluminium', METAL, shelf(finer([[-0.4405, 0.862], [-0.437, 0.856], [-0.436, 0.849], [-0.437, 0.842], [-0.4405, 0.836]], 3)));
}

function centre(parts: Parts) {
  parts.add('gloss', '#0a0b0c', box(0.25, 0.036, 0.016, 0.045, 0.716, -0.462, 0.006));
  parts.add('plastic', DARK, box(0.24, 0.32, 0.75, 0.03, 0.42, -0.1, 0.02), box(0.17, 0.07, 0.34, 0.03, 0.62, 0.3, 0.02));
  parts.add('aluminium', '#6d7378', box(0.2, 0.01, 0.4, 0.03, 0.585, -0.2, 0.004));
  parts.add('chrome', METAL, tube([[0.03, 0.58, -0.22], [0.03, 0.66, -0.235], [0.03, 0.7, -0.24]], 0.01, 8));
  parts.add('leather', '#141618', round(0.028, 0.036, 0.034, 0.03, 0.72, -0.24));
}

function body(parts: Parts) {
  for (const s of [-1, 1]) {
    // Doors
    parts.add('plastic', DARK, box(0.07, 0.5, 2.5, s * 0.8, 0.68, 0.45, 0.02));
    parts.add('leather', SOFT, box(0.1, 0.03, 2.5, s * 0.79, 0.945, 0.45, 0.012), box(0.09, 0.06, 0.62, s * 0.74, 0.74, 0.02, 0.02));
    parts.add('chrome', METAL, box(0.02, 0.024, 0.13, s * 0.745, 0.86, -0.18, 0.008));
    // Posts beside the windscreen, and behind the front seats
    parts.add('plastic', LIGHT,
      tube([[s * 0.785, 0.92, -1.02], [s * 0.72, 1.2, -0.62], [s * 0.655, 1.4, -0.28], [s * 0.64, 1.425, 0.1]], 0.03),
      tube([[s * 0.79, 0.93, 0.68], [s * 0.75, 1.18, 0.68], [s * 0.64, 1.42, 0.66]], 0.045),
      tube([[s * 0.8, 0.95, 1.95], [s * 0.73, 1.2, 1.75], [s * 0.62, 1.42, 1.5]], 0.06),
      tube([[s * 0.64, 1.425, 0.05], [s * 0.645, 1.43, 0.8], [s * 0.62, 1.42, 1.5]], 0.03));
    parts.add('plastic', SOFT, tube([[s * 0.625, 1.39, 0.35], [s * 0.6, 1.355, 0.43], [s * 0.6, 1.355, 0.55], [s * 0.625, 1.39, 0.63]], 0.011, 14));
    // Sun visors
    parts.add('cloth', '#a09a8e', box(0.38, 0.018, 0.15, s * 0.36, 1.425, -0.17, 0.008, -0.12));
  }
  const roof: Point[][] = [];
  for (let k = 0; k <= 8; k++)
    roof.push(Array.from({ length: 9 }, (_, m): Point => {
      const u = (m / 8) * 2 - 1;
      return [u * 0.66, 1.445 + 0.02 * (1 - u * u), -0.28 + (k / 8) * 1.8];
    }));
  parts.add('cloth', '#a8a296', net(roof));
}

const smooth = (from: number, to: number, x: number) => THREE.MathUtils.smoothstep(x, Math.min(from, to), Math.max(from, to));

/** How much light a place gets: little under the hood, behind the screen, and in the space for the feet */
function openness(x: number, y: number, z: number) {
  const below = 0.35 + 0.65 * smooth(0.5, 0.84, y);
  const byHood = z < -0.44 && y < 0.99 ? 0.45 + 0.55 * smooth(0.17, 0.25, Math.abs(x + 0.37)) : 1;
  const byScreen = z < -0.45 && z > -0.62 && y < 0.97 ? 0.55 + 0.45 * smooth(0.1, 0.2, Math.abs(x - 0.045)) : 1;
  return z > -0.3 && y > 0.8 ? 1 : below * Math.min(byHood, byScreen);
}

/** The square with the thin letter P, and the triangle of the hazard lights */
const hazard = (c: CanvasRenderingContext2D) => {
  for (const size of [44, 20]) {
    c.beginPath();
    for (const [x, y] of [[0, -0.75], [0.9, 0.7], [-0.9, 0.7]]) c.lineTo(x * size * 0.85, y * size * 0.85 + 4);
    c.closePath();
    c.stroke();
  }
};
const parking = (c: CanvasRenderingContext2D) => {
  c.beginPath();
  c.arc(0, 0, 32, 0, 7);
  c.stroke();
  c.font = '800 44px system-ui, sans-serif';
  c.fillText('P', 0, 3);
};

/** Dashboard, doors, roof, posts and seats. */
export function buildDashboard() {
  const group = new THREE.Group();
  const parts = new Parts();
  parts.add('plastic', SOFT, shelf(TOP));
  parts.add('plastic', DARK, shelf(LOWER));
  trimBand(parts);
  seams(parts);
  instrumentHousing(parts);
  navigationHousing(parts);
  centre(parts);
  body(parts);
  for (const x of [-0.655, -0.05, 0.14, 0.655]) {
    const [px, py, pz] = bent(x, -0.436, 0.787);
    addVent(parts, px, py, pz);
  }
  for (const [x, z] of [[0.37, 0.62], [-0.37, 0.72], [-0.37, 1.62], [0.37, 1.62]]) seat(parts, x, z);
  parts.shade(openness);
  group.add(parts.build(true));

  // Soft shadows where parts stand on the dashboard
  const lying = (w: number, d: number, x: number, z: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2 + 0.08).translate(x, topAt(z) + 0.002, z);
  group.add(contactShadows([lying(0.42, 0.2, 0.045, -0.53), lying(0.5, 0.42, -0.37, -0.62)], 0.75));

  // A line of light below the metal band
  group.add(ambientLine(shelf([[-0.4395, 0.8362], [-0.4365, 0.8348], [-0.4395, 0.8334]])));
  const glow = shelf(LOWER.slice(0, 9).map(([z, y]): [number, number] => [z + 0.0008, y]));
  const { position } = glow.attributes;
  const reach = new Float32Array(position.count * 2);
  // Nine points from top to bottom in each column
  for (let k = 0; k < position.count; k++) reach[k * 2 + 1] = 1 - (k % 9) / 8;
  glow.setAttribute('uv', new THREE.BufferAttribute(reach, 2));
  group.add(ambientGlow(glow));
  for (const s of [-1, 1]) group.add(ambientLine(new THREE.BoxGeometry(0.0015, 0.002, 1.1).translate(s * 0.764, 0.9, 0.05)));

  const keys = buildKeys([
    { label: hazard, x: -0.035, y: 0, z: 0, w: 0.034, h: 0.019 },
    { label: parking, x: 0.005, y: 0, z: 0, w: 0.034, h: 0.019 },
    { label: 'A', x: 0.045, y: 0, z: 0, w: 0.034, h: 0.019 },
  ], 0.003);
  // On the front edge of the dashboard, below the map
  keys.position.set(0.045, 0.884, -0.4395);
  keys.rotation.x = -0.2;
  const lamp = new THREE.Mesh(plate(0.012, 0.0022, 0.0011), new THREE.MeshBasicMaterial({ color: '#2a0806', fog: false }));
  lamp.position.set(0.005, 0.0135, 0.0008);
  keys.add(lamp);
  group.add(keys);

  return {
    group,
    /** The red lamp above the key of the parking brake */
    showHandbrake(on: boolean) {
      lamp.material.color.set(on ? '#ff3b2f' : '#2a0806');
    },
  };
}
