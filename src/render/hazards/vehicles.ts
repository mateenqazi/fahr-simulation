import * as THREE from 'three/webgpu';
import { SPECIAL_MODELS, TRAM_PARTS, type SpecialModel } from '../../core/car';
import type { Pose } from '../../core/town';
import { DOOR_WIDTH, DOORS, tramDoors } from '../../core/transit/doors';
import type { CarLights } from '../car/body';
import { buildBody } from '../car/body';
import { lampMaterial } from '../car/materials';
import { LIVE } from '../conditions';
import { boxInMetres, merged, painted } from '../geometry';
import { matt } from '../materials';
import type { CarLevels } from '../models/carModel';
import { once } from '../once';

type Lights = CarLights & {
  /** 0 shut, 1 open: the doors of a bus or tram */
  doors?: number;
  /** Line and destination */
  sign?: string;
};
interface Shown {
  group: THREE.Group;
  update(steer: number, rolled: number, lights: Lights): void;
  /** Puts the parts of a vehicle that bends to their places; `whole` is where the group is. */
  bend?(whole: Pose, parts: readonly Pose[]): void;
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

/** Lamps at the front, the back and both sides of a long vehicle. If it bends, `rear` is its last part, as long as the first one. */
function lamps(group: THREE.Group, width: number, length: number, height: number, rear = group) {
  const [head, tail] = [lampMaterial('#c9d0d4', '#fff2d8'), lampMaterial('#5c0f0c', '#ff0a04')];
  const amber = [lampMaterial('#7a4a30', '#ff8a12'), lampMaterial('#7a4a30', '#ff8a12')];
  const lamp = (to: THREE.Group, w: number, x: number, z: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, 0.05), material);
    mesh.position.set(x, height, z);
    to.add(mesh);
  };
  for (const side of [-1, 1]) {
    lamp(group, 0.32, side * (width / 2 - 0.3), -length / 2 - 0.01, head.material);
    lamp(rear, 0.26, side * (width / 2 - 0.25), length / 2 + 0.01, tail.material);
    for (const end of [-1, 1]) lamp(end < 0 ? group : rear, 0.13, side * (width / 2 - 0.07), end * (length / 2 + 0.01), amber[side > 0 ? 1 : 0].material);
  }
  return ({ braking, signal, blink, head: on, hazard }: Lights) => {
    head.level.value = on ? Math.max(1.5, LIVE.lamps.value * 5) : 0;
    tail.level.value = braking ? 1.6 : on ? 0.4 : 0;
    amber.forEach((a, k) => (a.level.value = blink && (hazard || signal === (k ? 1 : -1)) ? 2 : 0));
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

/** A sign with bright letters that can change, as one vehicle runs on several lines during a drive */
function lineSign(wide: number, high: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * high) / wide);
  const c = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshBasicMaterial({ map: texture }));
  let shown: string | null = null;
  return {
    mesh,
    show(text: string) {
      if (text === shown) return;
      shown = text;
      c.fillStyle = '#0b0d0e';
      c.fillRect(0, 0, 512, canvas.height);
      c.fillStyle = '#ffb52e';
      c.font = `700 ${Math.round(canvas.height * 0.66)}px system-ui, sans-serif`;
      c.textBaseline = 'middle';
      c.fillText(text, 14, canvas.height * 0.54, 484);
      texture.needsUpdate = true;
    },
  };
}

/**
 * The doors on the right side of a stiff body: a dark opening, and in front of it two leaves that move out and to the sides. They belong to
 * the body, so that they stay at their place when a tram stands in a bend.
 */
function sideDoors(group: THREE.Group, places: readonly number[], width: number, floor: number, high: number) {
  const opening = once(`door opening ${high}`, () => new THREE.BoxGeometry(0.02, high, DOOR_WIDTH + 0.06));
  const leaf = once(`door leaf ${high}`, () => new THREE.BoxGeometry(0.045, high, DOOR_WIDTH / 2 + 0.02));
  const dark = once('door inside', () => matt('#0c1013', { roughness: 0.95 }));
  const y = floor + high / 2 + 0.04;
  const leaves = places.flatMap((z) => {
    const back = new THREE.Mesh(opening, dark);
    back.position.set(width / 2 + 0.014, y, z);
    group.add(back);
    return [-1, 1].map((side) => {
      const mesh = new THREE.Mesh(leaf, windows());
      group.add(mesh);
      return { mesh, z, side };
    });
  });
  let shown = -1;
  return (open: number) => {
    if (open === shown) return;
    shown = open;
    // First a little outwards, then along the wall
    const out = Math.min(1, open * 5), along = Math.max(0, open - 0.2) / 0.8;
    for (const { mesh, z, side } of leaves) mesh.position.set(width / 2 + 0.03 + out * 0.07, y, z + side * (DOOR_WIDTH / 4 + (along * DOOR_WIDTH) / 2));
  };
}

/** A long body with a row of windows, from a front at -z to a back at +z */
function coach(group: THREE.Group, w: number, l: number, h: number, floor: number, paint: string, trim: string) {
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
  group.add(merged(parts, coloured()), merged(glass, windows(), false));
  const doors = sideDoors(group, DOORS.bus.map((d) => d.z), w, floor, h - floor - 0.45);
  const signs = [lineSign(w * 0.72, 0.27), lineSign(1.5, 0.2)];
  signs[0].mesh.position.set(0, h - 0.2, -l / 2 - 0.03);
  signs[0].mesh.rotation.y = Math.PI;
  // Beside the front door, for those who wait
  signs[1].mesh.position.set(w / 2 + 0.03, h - 0.24, -l / 2 + 2.9);
  signs[1].mesh.rotation.y = Math.PI / 2;
  group.add(...signs.map((s) => s.mesh));
  return { doors, sign: (text: string) => signs.forEach((s) => s.show(text)) };
}

/** Our own simple shape. Without a timetable, it shows no line. */
function bus(): Shown {
  const group = new THREE.Group();
  const { width: w, length: l, wheelbase } = SPECIAL_MODELS.bus;
  const { doors, sign } = coach(group, w, l, 2.98, 0.33, '#e9e7e0', '#1c6e67');
  const front = -wheelbase / 2 - 0.25;
  const roll = wheels(group, [[-w / 2 + 0.16, front, true], [w / 2 - 0.16, front, true], [-w / 2 + 0.2, front + wheelbase], [w / 2 - 0.2, front + wheelbase]], 0.48, 0.3);
  const light = lamps(group, w, l, 0.78);
  return { group, update: (steer, rolled, lights) => (roll(steer, rolled), light(lights), doors(lights.doors ?? 0), sign(lights.sign ?? 'Stadtbus')) };
}

/** Turquoise like the trams of Frankfurt. The operator names its colour, but no value for it: this one is estimated. */
const TRAM = { paint: '#1a8c98', roof: '#d9dcdb', skirt: '#33393d', floor: 0.3, top: 3.4 };

/** One stiff part of the tram, with a slanting nose where its driver sits. The shape is our own, not a model of a real type. */
function tramPart(long: number, nose: -1 | 0 | 1) {
  const group = new THREE.Group();
  const { width: w } = SPECIAL_MODELS.tram;
  const { paint, roof, skirt, floor, top } = TRAM;
  // Between two parts, there is a joint.
  const ends = [-1, 1].map((end) => end * (long / 2 - (end === nose ? 0 : 0.25)));
  /** A side view, from the back to the front, as wide as the tram */
  const across = (points: [z: number, y: number][], wide: number) => {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    return new THREE.ExtrudeGeometry(shape, { depth: wide, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(wide / 2, 0, 0);
  };
  // The nose leans back above the lamps.
  const [low, high] = [1.15, top - 0.25];
  const lean = 0.75;
  const at = (k: 0 | 1, y: number) => ends[k] - (nose === (k ? 1 : -1) ? nose * lean * Math.max(0, (y - low) / (high - low)) : 0);
  const heights = [floor, low, high, top];
  const side: [number, number][] = [...heights.map((y): [number, number] => [at(0, Math.min(y, high)), y]), ...[...heights].reverse().map((y): [number, number] => [at(1, Math.min(y, high)), y])];
  const middle = (ends[0] + ends[1]) / 2, body = ends[1] - ends[0];
  const from = nose < 0 ? ends[0] + 1.6 : ends[0] + 0.35, to = nose > 0 ? ends[1] - 1.6 : ends[1] - 0.35;
  const parts = [
    painted(across(side, w), paint),
    box(w + 0.02, 0.2, body - 0.1, 0, floor + 0.1, middle, skirt),
    box(w * 0.78, 0.3, body - (nose ? 2 : 0.6), 0, top + 0.13, middle - nose * 0.6, roof),
    box(w - 0.6, 0.24, 1.9, 0, 0.2, nose * 1.4, '#2a2d30'),
  ];
  // The bellows belong to the middle part.
  if (!nose) for (const end of ends) parts.push(box(w - 0.25, top - 0.55, 0.62, 0, floor + (top - 0.4) / 2, end + Math.sign(end) * 0.22, '#22262a'));
  const glass: THREE.BufferGeometry[] = [];
  const doors = tramDoors(long, nose);
  const count = Math.round((to - from) / 1.4);
  for (const s of [-1, 1]) for (let k = 0; k < count; k++) {
    const z = from + ((k + 0.5) * (to - from)) / count;
    if (s < 0 || doors.every((d) => Math.abs(d - z) > 1.2)) glass.push(new THREE.BoxGeometry(0.03, 1.25, (to - from) / count - 0.08).translate(s * (w / 2 + 0.006), 2.05, z));
  }
  if (nose) {
    const [a, b] = [low + 0.12, high - 0.1];
    const pane = new THREE.BoxGeometry(w - 0.24, Math.hypot(b - a, (lean * (b - a)) / (high - low)), 0.03);
    pane.rotateX(-nose * Math.atan2(lean, high - low)).translate(0, (a + b) / 2, (at(nose < 0 ? 0 : 1, a) + at(nose < 0 ? 0 : 1, b)) / 2 + nose * 0.012);
    glass.push(pane);
    parts.push(...[-1, 1].map((s) => box(0.08, 0.3, 0.14, s * (w / 2 + 0.14), 2.3, ends[nose < 0 ? 0 : 1] - nose * 0.75, '#1b1e20')));
  }
  if (!nose) parts.push(
    // The pantograph meets the overhead contact wire.
    bar([0, top + 0.25, 0.9], [0, 4.4, 0.1], 0.03, '#3a3f43'), bar([0, 4.4, 0.1], [0, 5, 0.8], 0.03, '#3a3f43'), box(1.5, 0.05, 0.24, 0, 5.02, 0.8, '#3a3f43'),
  );
  group.add(merged(parts, coloured()), merged(glass, windows(), false));
  // Double doors, only on the right side: there the platforms are.
  const move = sideDoors(group, doors, w, floor, 2.2);
  const sign = nose ? lineSign(w * 0.62, 0.23) : lineSign(1.8, 0.2);
  if (nose) {
    sign.mesh.position.set(0, top - 0.13, at(nose < 0 ? 0 : 1, high) + nose * 0.02);
    if (nose < 0) sign.mesh.rotation.y = Math.PI;
  } else {
    sign.mesh.position.set(w / 2 + 0.03, 2.9, middle);
    sign.mesh.rotation.y = Math.PI / 2;
  }
  group.add(sign.mesh);
  return { group, doors: move, sign: sign.show };
}

function tram(): Shown {
  const group = new THREE.Group();
  const { width: w } = SPECIAL_MODELS.tram;
  const last = TRAM_PARTS.length - 1;
  const built = TRAM_PARTS.map((long, k) => tramPart(long, k === 0 ? -1 : k === last ? 1 : 0));
  const parts = built.map((b) => b.group);
  // Until somebody bends it, it stands on a straight track.
  let z = -SPECIAL_MODELS.tram.length / 2;
  parts.forEach((part, k) => {
    part.name = `tram part ${k}`;
    part.position.z = z + TRAM_PARTS[k] / 2;
    z += TRAM_PARTS[k];
  });
  group.add(...parts);
  const light = lamps(parts[0], w, TRAM_PARTS[0], 0.75, parts[last]);
  return {
    group,
    update(_steer, _rolled, lights) {
      light(lights);
      for (const { doors, sign } of built) {
        doors(lights.doors ?? 0);
        sign(lights.sign ?? 'Straßenbahn');
      }
    },
    bend(whole, places) {
      const [cos, sin] = [Math.cos(whole.heading), Math.sin(whole.heading)];
      places.forEach((p, k) => {
        const [dx, dz] = [p.x - whole.x, p.z - whole.z];
        parts[k].position.set(dx * cos + dz * sin, 0, dz * cos - dx * sin);
        parts[k].rotation.y = whole.heading - p.heading;
      });
    },
  };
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
