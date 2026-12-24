import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { net, painted, type Point } from '../geometry';
import { matt } from '../materials';
import { drawCluster, drawMap, makeScreen, type DashInfo } from './screens';
import { buildWindscreen } from './windscreen';

const DARK = '#1d2023';
const SOFT = '#2c3034';
const LIGHT = '#8d877c';
const METAL = '#9ba1a5';

/** Steering wheel turns for one turn of the front wheels */
const WHEEL_RATIO = 7;
const SCREEN_SECONDS = 1 / 12;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, tilt = 0) =>
  painted(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z).toNonIndexed(), color);
const tube = (points: Point[], radius: number, color: string, segments = 24) =>
  painted(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, radius, 10).toNonIndexed(),
    color,
  );
const round = (rx: number, ry: number, rz: number, x: number, y: number, z: number, color: string) =>
  painted(new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz).translate(x, y, z).toNonIndexed(), color);

/** A long part with the same outline from left to right; it bends away at the ends. */
function shelf(outline: [z: number, y: number][], wide: number, color: string, bend = 0.12) {
  const rows: Point[][] = [];
  for (let k = 0; k <= 16; k++) {
    const u = (k / 16) * 2 - 1;
    rows.push(outline.map(([z, y]): Point => [u * wide, y - 0.02 * u ** 4, z + bend * u ** 4]));
  }
  const g = net(rows).toNonIndexed();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return painted(g, color);
}

function vent(x: number) {
  const parts = [box(0.17, 0.075, 0.03, x, 0.8, -0.43, '#0c0d0e'), box(0.18, 0.006, 0.036, x, 0.84, -0.43, METAL), box(0.18, 0.006, 0.036, x, 0.76, -0.43, METAL)];
  for (let k = 0; k < 4; k++) parts.push(box(0.16, 0.005, 0.03, x, 0.775 + k * 0.017, -0.418, '#3b4044', 0.5));
  return parts;
}

function seat(x: number, z: number) {
  const cloth = '#34383c';
  return [
    round(0.24, 0.34, 0.09, x, 0.88, z, cloth),
    round(0.06, 0.3, 0.12, x - 0.2, 0.84, z - 0.04, SOFT),
    round(0.06, 0.3, 0.12, x + 0.2, 0.84, z - 0.04, SOFT),
    round(0.13, 0.085, 0.055, x, 1.27, z + 0.02, cloth),
    round(0.25, 0.1, 0.26, x, 0.5, z - 0.28, cloth),
  ];
}

/** Dashboard, doors, roof, posts and seats. */
function interior() {
  const parts = [
    shelf([[-1.06, 0.975], [-0.95, 0.968], [-0.8, 0.955], [-0.62, 0.945], [-0.5, 0.925], [-0.445, 0.885], [-0.44, 0.86]], 0.77, SOFT),
    shelf([[-0.44, 0.862], [-0.432, 0.85], [-0.432, 0.843], [-0.44, 0.835]], 0.765, METAL),
    shelf([[-0.44, 0.838], [-0.45, 0.75], [-0.48, 0.72], [-0.46, 0.66], [-0.47, 0.55], [-0.6, 0.42]], 0.765, DARK),
    ...[-0.66, -0.08, 0.13, 0.64].flatMap(vent),
    // The hood above the instruments
    shelf([[-0.7, 0.94], [-0.6, 1.03], [-0.5, 1.047], [-0.452, 1.042], [-0.455, 1.034], [-0.51, 1.03], [-0.52, 0.93]], 0.185, DARK, 0.05).translate(-0.37, 0, 0),
    // Frame of the map screen
    box(0.285, 0.18, 0.018, 0.03, 0.985, -0.5, '#0c0e10', -0.12),
    box(0.05, 0.1, 0.05, 0.03, 0.91, -0.53, DARK),
    // Switches and the middle part with the gear lever
    box(0.24, 0.045, 0.02, 0.03, 0.715, -0.462, '#0f1113'),
    box(0.24, 0.32, 0.75, 0.03, 0.42, -0.1, DARK),
    box(0.2, 0.01, 0.4, 0.03, 0.585, -0.2, '#3f4448'),
    tube([[0.03, 0.58, -0.22], [0.03, 0.66, -0.235], [0.03, 0.7, -0.24]], 0.012, METAL, 8),
    round(0.028, 0.036, 0.034, 0.03, 0.72, -0.24, '#121415'),
    box(0.17, 0.07, 0.34, 0.03, 0.62, 0.3, SOFT),
    ...seat(0.37, 0.62), ...seat(-0.37, 0.72), ...seat(-0.37, 1.62), ...seat(0.37, 1.62),
  ];
  for (let k = 0; k < 5; k++) parts.push(round(0.011, 0.011, 0.008, -0.06 + k * 0.045, 0.716, -0.45, k === 2 ? '#c64a34' : '#7b8286'));
  for (const s of [-1, 1]) {
    parts.push(
      // Doors
      box(0.07, 0.5, 2.5, s * 0.8, 0.68, 0.45, DARK),
      box(0.1, 0.03, 2.5, s * 0.79, 0.945, 0.45, SOFT),
      box(0.09, 0.06, 0.62, s * 0.74, 0.74, 0.02, SOFT),
      box(0.02, 0.024, 0.13, s * 0.745, 0.86, -0.18, METAL),
      // Posts beside the windscreen, and behind the front seats
      tube([[s * 0.785, 0.92, -1.02], [s * 0.72, 1.2, -0.62], [s * 0.655, 1.4, -0.28], [s * 0.64, 1.425, 0.1]], 0.03, LIGHT),
      tube([[s * 0.79, 0.93, 0.68], [s * 0.75, 1.18, 0.68], [s * 0.64, 1.42, 0.66]], 0.045, LIGHT),
      tube([[s * 0.8, 0.95, 1.95], [s * 0.73, 1.2, 1.75], [s * 0.62, 1.42, 1.5]], 0.06, LIGHT),
      tube([[s * 0.64, 1.425, 0.05], [s * 0.645, 1.43, 0.8], [s * 0.62, 1.42, 1.5]], 0.03, LIGHT),
      tube([[s * 0.625, 1.39, 0.35], [s * 0.6, 1.355, 0.43], [s * 0.6, 1.355, 0.55], [s * 0.625, 1.39, 0.63]], 0.011, SOFT, 14),
      // Sun visors
      box(0.38, 0.018, 0.15, s * 0.36, 1.425, -0.17, '#a09a8e', -0.12),
    );
  }
  const roof: Point[][] = [];
  for (let k = 0; k <= 8; k++) {
    const row: Point[] = [];
    for (let m = 0; m <= 8; m++) {
      const u = (m / 8) * 2 - 1;
      row.push([u * 0.66, 1.445 + 0.02 * (1 - u * u), -0.28 + (k / 8) * 1.8]);
    }
    roof.push(row);
  }
  const lining = net(roof).toNonIndexed();
  lining.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(lining.attributes.position.count * 2), 2));
  parts.push(painted(lining, '#a8a296'));
  return mergeGeometries(parts)!;
}

function steeringWheel() {
  const rim = (r: number, thick: number, color: string) => painted(new THREE.TorusGeometry(r, thick, 14, 56).toNonIndexed(), color);
  return mergeGeometries([
    rim(0.188, 0.0135, '#17191b'),
    round(0.066, 0.056, 0.024, 0, -0.004, 0.004, '#1a1c1e'),
    painted(new THREE.TorusGeometry(0.019, 0.0028, 8, 24).translate(0, 0, 0.028).toNonIndexed(), METAL),
    tube([[-0.176, 0.012, 0], [-0.11, 0.008, -0.006], [-0.05, 0, 0]], 0.0135, '#25282b', 10),
    tube([[0.176, 0.012, 0], [0.11, 0.008, -0.006], [0.05, 0, 0]], 0.0135, '#25282b', 10),
    tube([[0, -0.176, 0], [0, -0.11, -0.006], [0, -0.05, 0]], 0.0125, METAL, 10),
    ...[-1, 1].flatMap((s) => [0, 1, 2].map((k) => round(0.0075, 0.0075, 0.004, s * (0.084 + k * 0.021), 0.009, 0.014, '#8b9296'))),
  ])!;
}

/** What the driver sees from the seat. */
export function buildCockpit() {
  const group = new THREE.Group();
  const material = matt('#ffffff', { vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
  const shape = new THREE.Mesh(interior(), material);
  shape.receiveShadow = true;
  group.add(shape);

  const cluster = makeScreen(768, 256, 0.25, 1.1);
  cluster.mesh.position.set(-0.37, 0.968, -0.478);
  cluster.mesh.rotation.x = -0.28;
  const map = makeScreen(640, 384, 0.262, 0.9);
  map.mesh.position.set(0.03, 0.986, -0.489);
  map.mesh.rotation.x = -0.12;
  group.add(cluster.mesh, map.mesh);

  const column = new THREE.Group();
  column.position.set(-0.37, 0.9, -0.29);
  column.rotation.x = -0.42;
  const wheel = new THREE.Mesh(steeringWheel(), material);
  const stalk = (s: number) => {
    const mesh = new THREE.Mesh(tube([[s * 0.03, 0, 0], [s * 0.1, 0.012, 0], [s * 0.165, 0.022, 0.004]], 0.0075, '#101213', 8), material);
    mesh.position.z = -0.055;
    column.add(mesh);
    return mesh;
  };
  const signalStalk = stalk(-1);
  const wiperStalk = stalk(1);
  column.add(wheel, new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.22, 16).rotateX(Math.PI / 2).translate(0, -0.01, -0.13), matt(DARK)));
  group.add(column);

  const windscreen = buildWindscreen();
  group.add(windscreen.group);
  let nextDrawing = 0;

  return {
    group,
    update(info: DashInfo, steer: number, dt: number) {
      wheel.rotation.z = -steer * WHEEL_RATIO;
      signalStalk.rotation.z += (info.signal * 0.16 - signalStalk.rotation.z) * Math.min(1, dt * 14);
      wiperStalk.rotation.z = info.wipers ? -0.14 : 0;
      windscreen.update(info.weather === 'rain', info.wipers);
      nextDrawing -= dt;
      if (nextDrawing > 0) return;
      nextDrawing = SCREEN_SECONDS;
      drawCluster(cluster.context, info);
      drawMap(map.context, info);
      cluster.done();
      map.done();
    },
  };
}
