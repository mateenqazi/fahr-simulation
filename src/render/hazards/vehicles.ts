import * as THREE from 'three/webgpu';
import { SPECIAL_MODELS, type SpecialModel } from '../../core/car';
import type { CarLights } from '../car/body';
import { buildBody } from '../car/body';
import { lampMaterial } from '../car/materials';
import { LIVE } from '../conditions';
import { boxInMetres, merged, painted } from '../geometry';
import { canvasTexture, matt } from '../materials';
import type { CarLevels } from '../models/carModel';
import { once } from '../once';

type Lights = CarLights;
interface Shown {
  group: THREE.Group;
  update(steer: number, rolled: number, lights: Lights): void;
}

const coloured = () => once('special coloured', () => matt('#ffffff', { vertexColors: true, roughness: 0.55 }));
const windows = () => once('special windows', () => new THREE.MeshStandardMaterial({ color: '#16222b', roughness: 0.12, metalness: 0.4, envMapIntensity: 1.2 }));

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => painted(boxInMetres(w, h, d).translate(x, y, z), color);
const bar = (from: [number, number, number], to: [number, number, number], r: number, color: string) => {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = b.clone().sub(a);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
  return painted(new THREE.CylinderGeometry(r, r, way.length(), 8).applyQuaternion(turn).translate(...a.add(b).multiplyScalar(0.5).toArray()), color);
};

/** Lamps at the front, the back and both sides of a long vehicle */
function lamps(group: THREE.Group, width: number, length: number, height: number) {
  const [head, tail] = [lampMaterial('#c9d0d4', '#fff2d8'), lampMaterial('#5c0f0c', '#ff0a04')];
  const amber = [lampMaterial('#7a4a30', '#ff8a12'), lampMaterial('#7a4a30', '#ff8a12')];
  const lamp = (w: number, x: number, z: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, 0.05), material);
    mesh.position.set(x, height, z);
    group.add(mesh);
  };
  for (const side of [-1, 1]) {
    lamp(0.32, side * (width / 2 - 0.3), -length / 2 - 0.01, head.material);
    lamp(0.26, side * (width / 2 - 0.25), length / 2 + 0.01, tail.material);
    for (const end of [-1, 1]) lamp(0.13, side * (width / 2 - 0.07), end * (length / 2 + 0.01), amber[side > 0 ? 1 : 0].material);
  }
  return ({ braking, signal, blink, head: on, hazard }: Lights) => {
    head.level.value = on ? Math.max(1.5, LIVE.lamps.value * 5) : 0;
    tail.level.value = braking ? 2.2 : on ? 0.5 : 0;
    amber.forEach((a, k) => (a.level.value = blink && (hazard || signal === (k ? 1 : -1)) ? 5 : 0));
  };
}

function wheels(group: THREE.Group, places: readonly (readonly [number, number, boolean?])[], r: number, wide: number) {
  const tyre = once(`wheel ${r}`, () => new THREE.CylinderGeometry(r, r, wide, 20).rotateZ(Math.PI / 2));
  const list = places.map(([x, z, steers]) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    const wheel = new THREE.Mesh(tyre, once('tyre', () => matt('#191b1d')));
    const hub = new THREE.Mesh(once(`hub ${r}`, () => new THREE.BoxGeometry(wide + 0.02, r * 0.9, r * 0.35)), once('hub', () => matt('#8f979c', { metalness: 0.5, roughness: 0.4 })));
    wheel.castShadow = true;
    wheel.add(hub);
    pivot.add(wheel);
    group.add(pivot);
    return { pivot, wheel, steers };
  });
  return (steer: number, rolled: number) => {
    for (const { pivot, wheel, steers } of list) {
      wheel.rotation.x = -rolled / r;
      if (steers) pivot.rotation.y = -steer;
    }
  };
}

const lineSign = (text: string) => canvasTexture(512, 96, (c) => {
  c.fillStyle = '#0b0d0e';
  c.fillRect(0, 0, 512, 96);
  c.fillStyle = '#ffb52e';
  c.font = '700 62px system-ui, sans-serif';
  c.textBaseline = 'middle';
  c.fillText(text, 18, 52, 476);
});

/** A long body with a row of windows, from a front at -z to a back at +z */
function coach(group: THREE.Group, w: number, l: number, h: number, floor: number, paint: string, trim: string, text: string) {
  const parts = [
    box(w, h - floor, l, 0, floor + (h - floor) / 2, 0, paint), box(w + 0.02, 0.22, l + 0.02, 0, floor + 0.13, 0, trim),
    box(w * 0.7, 0.24, l * 0.6, 0, h + 0.1, 0.4, '#c9cdce'),
    // Outside mirrors
    ...[-1, 1].map((s) => box(0.1, 0.36, 0.16, s * (w / 2 + 0.17), h - 1.05, -l / 2 + 0.1, '#1b1e20')),
  ];
  const [from, to] = [floor + 0.85, h - 0.42];
  const glass: THREE.BufferGeometry[] = [];
  const count = Math.round(l / 1.45);
  for (const s of [-1, 1]) for (let k = 0; k < count; k++)
    glass.push(new THREE.BoxGeometry(0.03, to - from, l / count - 0.12).translate(s * (w / 2 + 0.006), (from + to) / 2, -l / 2 + (k + 0.5) * (l / count)));
  glass.push(new THREE.BoxGeometry(w - 0.2, h - floor - 1.05, 0.03).translate(0, floor + 0.55 + (h - floor - 1.05) / 2, -l / 2 - 0.006));
  glass.push(new THREE.BoxGeometry(w - 0.5, 0.8, 0.03).translate(0, h - 0.95, l / 2 + 0.006));
  // Doors on the right side
  for (const z of [-l / 2 + 1.1, 0.6]) glass.push(new THREE.BoxGeometry(0.035, h - floor - 0.5, 1.15).translate(w / 2 + 0.012, floor + 0.16 + (h - floor - 0.5) / 2, z));
  group.add(merged(parts, coloured()), merged(glass, windows(), false));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.72, 0.27), once(`sign ${text}`, () => new THREE.MeshBasicMaterial({ map: lineSign(text) })));
  sign.position.set(0, h - 0.2, -l / 2 - 0.03);
  sign.rotation.y = Math.PI;
  group.add(sign);
}

function bus(): Shown {
  const group = new THREE.Group();
  const { width: w, length: l, wheelbase } = SPECIAL_MODELS.bus;
  coach(group, w, l, 2.98, 0.33, '#e9e7e0', '#1c6e67', '36  Stadtmitte');
  const front = -wheelbase / 2 - 0.25;
  const roll = wheels(group, [[-w / 2 + 0.16, front, true], [w / 2 - 0.16, front, true], [-w / 2 + 0.2, front + wheelbase], [w / 2 - 0.2, front + wheelbase]], 0.48, 0.3);
  const light = lamps(group, w, l, 0.78);
  return { group, update: (steer, rolled, lights) => (roll(steer, rolled), light(lights)) };
}

function tram(): Shown {
  const group = new THREE.Group();
  const { width: w, length: l } = SPECIAL_MODELS.tram;
  // Two cars with a joint between them
  const half = l / 2 - 0.35;
  for (const end of [-1, 1]) {
    const part = new THREE.Group();
    coach(part, w, half, 3.35, 0.32, '#1d7f86', '#e8e8e4', 'Straßenbahn');
    part.position.z = end * (half / 2 + 0.3);
    if (end > 0) part.rotation.y = Math.PI;
    group.add(part);
  }
  group.add(merged([
    box(w - 0.3, 2.7, 0.7, 0, 1.75, 0, '#22262a'),
    ...[-1, 1].flatMap((s) => [box(w - 0.5, 0.3, 2.1, 0, 0.2, s * 5.6, '#2a2d30')]),
    // Pantograph meets the overhead contact wire
    bar([0, 3.6, 1.6], [0, 4.3, 0.7], 0.03, '#3a3f43'), bar([0, 4.3, 0.7], [0, 5, 1.5], 0.03, '#3a3f43'), box(1.5, 0.05, 0.24, 0, 5.02, 1.5, '#3a3f43'),
  ], coloured()));
  const light = lamps(group, w, l, 0.75);
  return { group, update: (_steer, _rolled, lights) => light(lights) };
}

const SHIRTS = ['#c4452f', '#2f6db0', '#d9a21b', '#3d7c4a', '#7a4a86', '#d6d3cb', '#28323a'];

function cyclist(n: number): Shown {
  const group = new THREE.Group();
  const frame = ['#22384a', '#7c1f1b', '#2b2d2f', '#4f6b3a'][n % 4];
  const shirt = SHIRTS[n % SHIRTS.length];
  const [back, front, r] = [0.52, -0.54, 0.34];
  const hip: [number, number, number] = [0, 0.98, 0.2];
  group.add(merged([
    bar([0, r, back], [0, 0.36, 0.06], 0.018, frame), bar([0, 0.36, 0.06], [0, 0.88, 0.22], 0.02, frame), bar([0, 0.36, 0.06], [0, 0.8, -0.36], 0.022, frame),
    bar([0, 0.8, 0.2], [0, 0.82, -0.36], 0.02, frame), bar([0, r, back], [0, 0.8, 0.2], 0.014, frame), bar([0, r, front], [0, 1, -0.38], 0.018, '#3a3f43'),
    bar([-0.28, 1.02, -0.36], [0.28, 1.02, -0.36], 0.015, '#25282b'), box(0.15, 0.06, 0.26, 0, 0.92, 0.24, '#1c1e20'),
    // The rider: back, arms, head and helmet
    painted(new THREE.CapsuleGeometry(0.155, 0.36, 6, 12).rotateX(-0.42).translate(0, 1.24, 0.08), shirt),
    ...[-1, 1].flatMap((s) => [bar([s * 0.17, 1.42, -0.03], [s * 0.25, 1.2, -0.2], 0.045, shirt), bar([s * 0.25, 1.2, -0.2], [s * 0.24, 1.04, -0.35], 0.036, '#c99a7c')]),
    painted(new THREE.SphereGeometry(0.105, 14, 12).translate(0, 1.66, -0.1), '#c99a7c'),
    painted(new THREE.SphereGeometry(0.13, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 0.9, 1.2).translate(0, 1.69, -0.09), n % 3 ? '#f2f2ee' : '#22262a'),
  ], coloured()));
  const rim = once('bicycle wheel', () => new THREE.TorusGeometry(r - 0.02, 0.02, 8, 28).rotateY(Math.PI / 2));
  const spokes = once('spokes', () => new THREE.BoxGeometry(0.006, 2 * r - 0.06, 0.012));
  const turning = [back, front].map((z) => {
    const wheel = new THREE.Group();
    wheel.position.set(0, r, z);
    wheel.add(new THREE.Mesh(rim, once('tyre', () => matt('#191b1d'))));
    for (let k = 0; k < 4; k++) {
      const s = new THREE.Mesh(spokes, once('spoke', () => matt('#a9b0b4', { metalness: 0.6, roughness: 0.4 })));
      s.rotation.x = (k * Math.PI) / 4;
      wheel.add(s);
    }
    group.add(wheel);
    return wheel;
  });
  const trousers = once(`trousers ${n % 3}`, () => matt(['#2a3442', '#5a5348', '#1f2326'][n % 3]));
  const limb = once('limb', () => new THREE.CapsuleGeometry(0.062, 0.36, 4, 10));
  const legs = [-1, 1].map((side) => {
    const [thigh, shin] = [new THREE.Mesh(limb, trousers), new THREE.Mesh(limb, trousers)];
    thigh.castShadow = shin.castShadow = true;
    group.add(thigh, shin);
    return { side, thigh, shin };
  });
  const tail = lampMaterial('#5c0f0c', '#ff0a04');
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.03), tail.material);
  lamp.position.set(0, 0.74, 0.34);
  group.add(lamp);
  const up = new THREE.Vector3(0, 1, 0);
  const between = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
  };
  return {
    group,
    update(steer, rolled, { head }) {
      turning.forEach((w) => (w.rotation.x = -rolled / r));
      turning[1].rotation.y = -steer;
      tail.level.value = head ? 2 : 0.4;
      for (const { side, thigh, shin } of legs) {
        const angle = -rolled / 0.85 + (side > 0 ? Math.PI : 0);
        const foot = new THREE.Vector3(side * 0.11, 0.38 + Math.cos(angle) * 0.17, 0.06 + Math.sin(angle) * 0.17);
        const top = new THREE.Vector3(side * 0.09, hip[1], hip[2]);
        // The knee lies in front of the line from hip to foot.
        const line = foot.clone().sub(top);
        const out = Math.sqrt(Math.max(0.0025, 0.43 ** 2 - (line.length() / 2) ** 2));
        const knee = top.clone().add(foot).multiplyScalar(0.5).add(new THREE.Vector3(0, line.z, -line.y).normalize().multiplyScalar(-out));
        between(thigh, top, knee);
        between(shin, knee, foot);
      }
    },
  };
}

function ambulance(models: CarLevels): Shown {
  const body = buildBody(models.van, '#f4f3ee');
  const blue = lampMaterial('#1c3f8a', '#2f7bff');
  const { width: w, length: l } = SPECIAL_MODELS.ambulance;
  const beacons = [-0.5, 0.5].map((x) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.17, 14), blue.material);
    mesh.position.set(x, 2.52, -l * 0.18);
    body.group.add(mesh);
    return mesh;
  });
  const stripes = [-1, 1].map((s) => box(0.012, 0.3, l * 0.72, s * (w / 2 + 0.012), 0.98, 0.35, '#d3202a'));
  body.group.add(merged(stripes, coloured(), false));
  return {
    group: body.group,
    update(steer, rolled, lights) {
      body.update(steer, rolled, lights);
      // Two short flashes, then a pause
      const t = (performance.now() / 1000) % 0.8;
      const on = t < 0.1 || (t > 0.2 && t < 0.3);
      blue.level.value = on ? 9 : 0.3;
      beacons.forEach((b) => (b.rotation.y = t * 8));
    },
  };
}

export function buildSpecial(model: SpecialModel, models: CarLevels, n: number): Shown {
  switch (model) {
    case 'bus': return bus();
    case 'tram': return tram();
    case 'cyclist': return cyclist(n);
    case 'ambulance': return ambulance(models);
  }
}
