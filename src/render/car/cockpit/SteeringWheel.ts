import * as THREE from 'three/webgpu';
import { net, type Point } from '../../geometry';
import { contactShadows, Parts } from './InteriorMaterials';
import { buildSteeringButtons } from './SteeringButtons';

const RADIUS = 0.186;
/** Half the thickness of the rim, along the radius and to the driver */
const RIM = { wide: 0.0135, deep: 0.0155 };
/** Angles of the thumb grips, counted from the right against the clock */
const GRIPS = [0.62, Math.PI - 0.62];
const STITCHES = 168;

/** A point on the leather. `a` goes around the wheel, `b` around the rim; 0 is outside, a quarter turn is the driver's side. */
function onRim(a: number, b: number, more = 0) {
  const grip = GRIPS.reduce((sum, g) => sum + Math.exp(-(((a - g) / 0.17) ** 2)), 0);
  const inside = Math.max(0, -Math.cos(b));
  const r = RADIUS + Math.cos(b) * (RIM.wide + more + grip * inside * 0.0065);
  const z = Math.sin(b) * (RIM.deep + more + grip * 0.0015);
  return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
}

function rim() {
  const rows: Point[][] = [];
  // It begins below, behind the spoke, so that nobody sees the joint.
  for (let k = 0; k <= 144; k++) {
    const a = ((k / 144) * 2 - 0.5) * Math.PI;
    rows.push(Array.from({ length: 21 }, (_, n) => onRim(a, ((n / 20) * 2 - 0.5) * Math.PI).toArray() as Point));
  }
  return net(rows);
}

/** White thread that crosses the joint of the leather on the inner side of the rim */
function stitching(parts: Parts) {
  const joint: Point[][] = [];
  const middle = 2.3;
  for (let k = 0; k <= 144; k++) {
    const a = ((k / 144) * 2 - 0.5) * Math.PI;
    joint.push([middle - 0.06, middle + 0.06].map((b) => onRim(a, b, 0.0003).toArray() as Point));
  }
  parts.add('leather', '#050505', net(joint));
  for (let k = 0; k < STITCHES; k++) {
    const a = ((k + 0.5) / STITCHES) * Math.PI * 2 - Math.PI / 2;
    const ends = [-1, 1].map((s) => onRim(a + s * 0.0072, middle + s * 0.26, 0.0005));
    const along = ends[1].clone().sub(ends[0]);
    const thread = new THREE.CapsuleGeometry(0.00075, along.length(), 2, 5);
    thread.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()));
    parts.add('cloth', '#e9e4d6', thread.translate(...ends[0].add(ends[1]).multiplyScalar(0.5).toArray()));
  }
}

const solid = (shape: THREE.Shape, depth: number, edge: number) =>
  new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: edge, bevelThickness: edge, bevelSegments: 4, curveSegments: 14 });

/** Wide arms to both sides that get narrower and bend towards the rim */
function sideSpoke(s: number) {
  const shape = new THREE.Shape();
  shape.moveTo(s * 0.03, 0.034);
  shape.bezierCurveTo(s * 0.08, 0.034, s * 0.13, 0.026, s * 0.182, 0.034);
  shape.lineTo(s * 0.186, -0.014);
  shape.bezierCurveTo(s * 0.15, -0.024, s * 0.09, -0.03, s * 0.03, -0.05);
  return solid(shape, 0.007, 0.003);
}

/** A metal strip below each arm */
function trimLine(s: number) {
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(s * 0.187, -0.0165, 0.004), new THREE.Vector3(s * 0.15, -0.0265, 0.006), new THREE.Vector3(s * 0.09, -0.0325, 0.007), new THREE.Vector3(s * 0.045, -0.05, 0.007),
  );
  return new THREE.TubeGeometry(curve, 24, 0.0024, 8);
}

/** Two metal arms downwards with an opening between them */
function lowerSpoke() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.034, -0.035);
  shape.bezierCurveTo(-0.03, -0.09, -0.032, -0.13, -0.046, -0.182);
  shape.lineTo(0.046, -0.182);
  shape.bezierCurveTo(0.032, -0.13, 0.03, -0.09, 0.034, -0.035);
  const hole = new THREE.Path();
  hole.moveTo(-0.014, -0.07);
  hole.bezierCurveTo(-0.014, -0.11, -0.017, -0.14, -0.026, -0.164);
  hole.lineTo(0.026, -0.164);
  hole.bezierCurveTo(0.017, -0.14, 0.014, -0.11, 0.014, -0.07);
  shape.holes.push(hole);
  return solid(shape, 0.005, 0.0025);
}

/** The cover of the airbag: a soft cushion, a little narrower below */
function airbagCover(size: number, height: number): THREE.BufferGeometry {
  const rows: Point[][] = [];
  const edge = (angle: number, share: number, z: number): Point => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const long = (Math.abs(cos) ** 3.2 + Math.abs(sin) ** 3.2) ** (-1 / 3.2);
    const y = sin * long * 0.052 * size * share;
    return [cos * long * 0.064 * size * share * (1 + y * 2.4), y - 0.005, z];
  };
  for (let k = 0; k <= 14; k++) {
    const t = k / 14;
    // The last rows go down behind the edge.
    const [share, z] = t < 0.86 ? [t / 0.86, height * (1 - 0.55 * (t / 0.86) ** 5)] : [1, height * 0.45 * (1 - (t - 0.86) / 0.14) - 0.004 * ((t - 0.86) / 0.14)];
    rows.push(Array.from({ length: 65 }, (_, n) => edge((n / 64) * Math.PI * 2, Math.max(0.001, share), z)));
  }
  return net(rows);
}

function emblem(parts: Parts, z: number) {
  parts.add('chrome', '#d5d9dc', new THREE.TorusGeometry(0.0145, 0.0014, 10, 40).translate(0, 0, z));
  // A road that goes to the horizon
  for (const s of [-1, 1])
    parts.add('chrome', '#d5d9dc', new THREE.BoxGeometry(0.0016, 0.021, 0.0012).rotateZ(s * 0.3).translate(s * 0.0062, 0, z));
  for (const y of [-0.006, 0.0025]) parts.add('chrome', '#d5d9dc', new THREE.BoxGeometry(0.0014, 0.005, 0.0012).translate(0, y, z));
}

/** Rim, arms, cushion and keys. The driver's side is +z. */
export function buildSteeringWheel() {
  const group = new THREE.Group();
  const parts = new Parts();
  parts.add('leather', '#1b1d1f', rim());
  stitching(parts);
  for (const s of [-1, 1]) {
    parts.add('plastic', '#1e2022', sideSpoke(s).translate(0, 0, -0.004));
    parts.add('aluminium', '#c3c8cc', trimLine(s));
  }
  parts.add('aluminium', '#aab0b5', lowerSpoke().translate(0, 0, -0.005));
  // A thin gap around the cushion
  parts.add('gloss', '#020202', airbagCover(1.045, 0.0125));
  parts.add('leather', '#222528', airbagCover(1, 0.0245));
  emblem(parts, 0.0252);
  group.add(parts.build(), buildSteeringButtons(0.0064));
  const below = new THREE.PlaneGeometry(0.165, 0.14).translate(0, -0.008, 0.0062);
  group.add(contactShadows([below], 0.5));
  return group;
}
