import * as THREE from 'three/webgpu';
import { net, plate, roundedShape, type Point } from '../../geometry';
import { addVent } from './AirVents';
import { addCabin, BRONZE, CHARCOAL, INK, pad, pipe, STONE } from './Cabin';
import { CLUSTER } from './InstrumentCluster';
import { ambientGlow, ambientLine } from './InteriorLighting';
import { Parts } from './InteriorMaterials';
import { NAVIGATION } from './NavigationScreen';
import { buildKeys } from './SteeringButtons';

export const CLUSTER_AT = { x: -0.37, y: 0.938, z: -0.447, tilt: -0.29, turn: 0 };
export const NAVIGATION_AT = { x: 0.045, y: 0.97, z: -0.42, tilt: -0.2, turn: -0.29 };

// The fascia sweeps around the corners to meet the door cards. Dimensions are in metres.
const curve = (x: number) => 0.123 * (x / 0.776) ** 4;
const point = (x: number, y: number, z: number): Point => [x, y + curve(x) * 0.12, z + curve(x)];
function fascia(...section: [number, number][]) {
  return net(Array.from({ length: 65 }, (_, i) => section.map(([y, z]) => point((i / 32 - 1) * 0.776, y, z))));
}

function display(parts: Parts, { w, h }: typeof CLUSTER, { x, y, z, tilt, turn }: typeof CLUSTER_AT) {
  const layer = (margin: number, depth: number, front: number) => {
    const shape = roundedShape(w + margin * 2, h + margin * 2, 0.01 + margin);
    return new THREE.ExtrudeGeometry(shape, { depth, bevelSize: 0.001, bevelThickness: 0.001, bevelSegments: 3, curveSegments: 10 })
      .translate(0, 0, front - depth).rotateX(tilt).rotateY(turn).translate(x, y, z);
  };
  parts.add('plastic', '#14212b', layer(0.009, 0.032, -0.006));
  parts.add('aluminium', '#b9ada0', layer(0.008, 0.004, -0.004));
  parts.add('gloss', '#05090c', layer(0.0065, 0.004, -0.0013));
  parts.add('rubber', CHARCOAL, pad(w * 0.7, 0.074, 0.052, 0.015).rotateY(turn).translate(x, y - h / 2 - 0.009, z - 0.041));
}

/** A rotary control with machined edge, a black centre and a fixed index mark. */
function dial(parts: Parts, x: number, y: number, z: number) {
  const disk = (r: number, d: number) => new THREE.CylinderGeometry(r, r, d, 48).rotateX(Math.PI / 2);
  parts.add('rubber', CHARCOAL, disk(0.029, 0.016).translate(x, y, z));
  parts.add('aluminium', BRONZE, disk(0.024, 0.02).translate(x, y, z + 0.013));
  parts.add('plastic', INK, disk(0.0206, 0.004).translate(x, y, z + 0.023));
  for (let i = 0; i < 36; i++) {
    const a = i * Math.PI / 18;
    parts.add('aluminium', '#75665a', new THREE.BoxGeometry(0.0013, 0.0015, 0.015)
      .translate(0, 0.0237, 0.013).rotateZ(a).translate(x, y, z));
  }
  parts.add('cloth', '#e3ecec', pad(0.0025, 0.008, 0.001).translate(x, y + 0.014, z + 0.025));
}

export function buildDashboard() {
  const group = new THREE.Group(), parts = new Parts();
  addCabin(parts, group);
  // Broad landing pads close the joint with the pillars and surround the demister slots.
  for (const s of [-1, 1]) {
    parts.add('plastic', INK, pad(0.147, 0.091, 0.42, 0.036).rotateX(0.09).translate(s * 0.748, 0.921, -0.86));
    for (let i = 0; i < 5; i++) parts.add('rubber', '#0a1013',
      pad(0.0045, 0.006, 0.136, 0.002).rotateX(0.09).translate(s * (0.694 + i * 0.01), 0.961, -0.779));
  }
  parts.add('leather', INK, fascia([0.967,-1.16], [0.962,-1.02], [0.928,-0.743], [0.899,-0.54],
    [0.892,-0.488], [0.884,-0.455], [0.873,-0.436], [0.857,-0.429], [0.845,-0.434], [0.837,-0.458]));
  parts.add('plastic', CHARCOAL, fascia([0.852,-0.476], [0.849,-0.446], [0.801,-0.445], [0.774,-0.464],
    [0.639,-0.486], [0.517,-0.531], [0.338,-0.782], [0.288,-0.868]));
  parts.add('leather', STONE, fascia([0.834,-0.451], [0.828,-0.437], [0.815,-0.429], [0.782,-0.426],
    [0.738,-0.437], [0.72,-0.447], [0.707,-0.476], [0.701,-0.499]));
  parts.add('aluminium', BRONZE, fascia([0.852,-0.434], [0.848,-0.428], [0.843,-0.428], [0.841,-0.434]));
  group.add(ambientLine(fascia([0.84,-0.433], [0.837,-0.433])));
  const glow = fascia([0.832,-0.438], [0.815,-0.428], [0.782,-0.425]);
  const uv = Array.from({ length: glow.attributes.position.count }, (_, i) => [0, 1 - i % 3 / 2]).flat();
  glow.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  group.add(ambientGlow(glow));
  // Double topstitching along the rolled lip.
  for (const z of [-0.491, -0.497]) {
    const seam = Array.from({ length: 40 }, (_, i) => point((i / 39 - 0.5) * 1.53, 0.893 + (-z - 0.491) * 0.14, z));
    parts.add('cloth', '#a99076', pipe(seam, 0.0007, 80));
  }
  display(parts, CLUSTER, CLUSTER_AT);
  display(parts, NAVIGATION, NAVIGATION_AT);
  for (const s of [-1, 1]) {
    addVent(parts, s * 0.644, 0.782, -0.424 + curve(0.644), 0.154, -s * 0.34);
    addVent(parts, 0.045 + s * 0.097, 0.781, -0.417, 0.137);
    dial(parts, 0.045 + s * 0.112, 0.69, -0.423);
  }
  parts.add('plastic', CHARCOAL, pad(0.057, 0.061, 0.039, 0.011).translate(0.045, 0.781, -0.427));
  parts.add('plastic', INK, pad(0.319, 0.089, 0.07, 0.022).translate(0.045, 0.688, -0.463));
  parts.add('leather', INK, pad(0.242, 0.29, 0.86, 0.043).translate(0, 0.448, -0.022),
    pad(0.205, 0.096, 0.356, 0.038).translate(0, 0.605, 0.257));
  parts.add('gloss', CHARCOAL, pad(0.203, 0.028, 0.399, 0.013).translate(0, 0.592, -0.162));
  parts.add('aluminium', BRONZE, pad(0.052, 0.052, 0.092, 0.017).translate(-0.034, 0.629, -0.167));
  parts.add('leather', INK, pad(0.057, 0.035, 0.104, 0.015).translate(-0.034, 0.661, -0.167));
  parts.shade((x, y, z) => THREE.MathUtils.clamp(0.48 + (y - 0.54) * 0.99 - Math.abs(x) * 0.065 - Math.max(0, z) * 0.09, 0.3, 0.97));
  group.add(parts.build(true));
  const keys = buildKeys([
    { label: (c) => { c.strokeStyle = '#ff7056'; c.beginPath(); c.moveTo(0, -32); c.lineTo(34, 25); c.lineTo(-34, 25); c.closePath(); c.stroke(); }, x: 0, y: 0.091, z: 0.017, w: 0.041, h: 0.034 },
    ...['AUTO', 'A/C', '(P)'].map((label, i) => ({ label, x: (i - 1) * 0.048, y: 0, z: 0, w: 0.044, h: 0.028 })),
  ]);
  keys.position.set(0.045, 0.69, -0.424);
  const lamp = new THREE.Mesh(plate(0.015, 0.003, 0.001), new THREE.MeshBasicMaterial({ fog: false }));
  lamp.position.set(0.048, 0.018, 0.001);
  keys.add(lamp);
  group.add(keys);
  return { group, showHandbrake(on: boolean) { lamp.material.color.set(on ? '#ff4c3a' : '#290f10'); } };
}
