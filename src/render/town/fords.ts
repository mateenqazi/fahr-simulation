import { texture } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FORD, FORD_LINE, kerbBeside, lightAt, mayWalk, PAVEMENT, type Ford, type Pose, type Town } from '../../core/town';
import { signGlow } from '../car/headlight';
import { instanced } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import { paintMaterial } from './markings';
import type { Part } from './part';
import { roadsideInstances } from './roadside';
import { LAMP_OFF, LAMP_ON, poleAndBox, SHOWS } from './trafficLights';

const DASH = { long: 0.5, gap: 0.25, wide: 0.12 };
/** Narrow, so that a bus in its lane still passes */
const ISLAND = { wide: 0.9, long: 2.4, high: 0.12, inside: FORD / 2 + 0.1 };
/** The width of the widest vehicle */
const BUS = 2.55;
const MAN = { red: 0, green: 1 };

/** A standing and a walking person, white on black: the colour of the lamp comes on top. */
const manFace = (walks: boolean) =>
  canvasTexture(64, 64, (c) => {
    c.fillStyle = '#000000';
    c.fillRect(0, 0, 64, 64);
    c.strokeStyle = c.fillStyle = '#ffffff';
    c.lineCap = 'round';
    c.beginPath();
    c.arc(32, 12, 6, 0, 7);
    c.fill();
    c.lineWidth = 9;
    const lines = walks ? [[32, 22, 31, 38], [31, 38, 20, 57], [31, 38, 43, 56]] : [[32, 23, 32, 40], [29, 40, 29, 58], [35, 40, 35, 58]];
    const arms = walks ? [[32, 24, 20, 35], [32, 24, 45, 33]] : [[27, 24, 24, 40], [37, 24, 40, 40]];
    for (const [list, width] of [[lines, 9], [arms, 5]] as const) for (const [a, b, d, e] of list) {
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(a, b);
      c.lineTo(d, e);
      c.stroke();
    }
  });
/** Sign 222: pass on the right */
const passFace = () =>
  canvasTexture(128, 128, (c) => {
    for (const [r, colour] of [[63, '#ffffff'], [60, '#1d5fae']] as const) {
      c.beginPath();
      c.arc(64, 64, r, 0, 7);
      c.fillStyle = colour;
      c.fill();
    }
    c.strokeStyle = '#ffffff';
    c.lineWidth = 13;
    c.beginPath();
    c.moveTo(38, 36);
    c.lineTo(86, 86);
    c.moveTo(88, 50);
    c.lineTo(88, 89);
    c.lineTo(49, 89);
    c.stroke();
  });

const manPole = () => mergeGeometries([new THREE.CylinderGeometry(0.05, 0.05, 2.8, 8).translate(0, 1.4, 0), new THREE.BoxGeometry(0.28, 0.58, 0.2).translate(0, 2.45, 0.08)])!;

/** Trams and trains need the middle of the road. */
const hasTracks = ({ town }: Part, ford: Ford) => {
  for (const { kind, a, b } of town.details?.lines.near(ford, 8) ?? []) {
    if (kind === 'cycle') continue;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.min(1, Math.max(0, ((ford.x - a.x) * dx + (ford.z - a.z) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(a.x + dx * t - ford.x, a.z + dz * t - ford.z) < 5) return true;
  }
  return false;
};

/** Half of the width of a plate with ribs, along the kerb and away from it, and its distance from the edge of the road */
const PLATE = { wide: (FORD - 0.4) / 2, deep: 0.3, behind: 0.6 };
/** The place of a plate for blind people on one side of a crossing: along the kerb, also around a corner. Null where there is no room for it. */
export function plateFor({ network }: Town, { road, metres }: Ford, side: number): Pose | null {
  const kerb = kerbBeside(network, road, metres, side);
  if (!kerb) return null;
  const [sin, cos] = [Math.sin(kerb.heading), Math.cos(kerb.heading)];
  const at = (along: number, behind: number) => ({ x: kerb.x + sin * along + cos * behind, z: kerb.z - cos * along + sin * behind });
  const { wide, deep, behind } = PLATE;
  // The kerb bends away from a long plate: then it lies a little farther back.
  for (const more of [0, 0.15, 0.3, 0.45]) {
    const isFree = [-1, 0, 1].every((a) => [-1, 1].every((b) => !network.onRoad(at(a * wide, behind + more + b * deep))));
    if (isFree) return { ...at(0, behind + more), heading: kerb.heading + Math.PI / 2 };
  }
  return null;
}

/** Crossings between broken lines, with their lights and islands. Returns a function that switches the lamps. */
export function addFords(scene: THREE.Object3D, part: Part) {
  const { town } = part;
  if (!town.fords) return () => {};
  const place = ({ x, z, heading }: Pose, y = 0) => new THREE.Matrix4().makeRotationY(-heading).setPosition(x, y, z);
  const paint: THREE.Matrix4[] = [], plates: THREE.Matrix4[] = [], islands: THREE.Matrix4[] = [], signs: THREE.Matrix4[] = [];
  const line = (p: Pose, wide: number, long: number) => paint.push(place(p, 0.012).scale(new THREE.Vector3(wide, 1, long)));
  const men: { ford: Ford; at: THREE.Matrix4 }[] = [];
  const cars: { ford: Ford; at: THREE.Matrix4 }[] = [];
  for (const road of part.roads) for (const ford of town.fords.along(road)) {
    if (part.owns && !part.owns(road, ford.metres)) continue;
    const { path, half, links } = road;
    const { metres } = ford;
    for (const side of [-1, 1]) {
      for (let right = -half + 0.3; right < half - 0.2; right += DASH.long + DASH.gap) line(path.beside(metres + (side * FORD) / 2, right + DASH.long / 2), DASH.long, DASH.wide);
      const across = (right: number, along = metres): Pose => {
        const p = path.beside(along, side * right);
        // Looks over the road
        return { ...p, heading: p.heading + (side * Math.PI) / 2 };
      };
      if (ford.isTactile) {
        const plate = plateFor(town, ford, side);
        if (plate) plates.push(place(plate, PAVEMENT + 0.006));
      }
      if (!ford.hasLights) continue;
      // At a junction, the pole stands on the side of the waiting cars, away from the corner.
      const outer = ford.node === road.links[0].from ? 1 : -1;
      men.push({ ford, at: place(across(half + 0.75, metres + outer * (FORD / 2 + 0.2))) });
    }
    if (ford.hasLights && !ford.node) for (const link of links) {
      if (link.closed) continue;
      const stop = (link === links[0] ? metres : path.length - metres) - FORD_LINE;
      const [middle, wide] = road.oneway ? [0, 2 * half - 0.6] : [half / 2, half - 0.3];
      line(link.path.beside(stop - 0.25, middle), wide, 0.5);
      cars.push({ ford, at: place(link.path.beside(stop + 0.5, half + 0.75)) });
    }
    // Beside a painted cycle lane, cars drive closer to the middle: then a bus would touch the island.
    const hasRoom = links.every((l) => l.closed || Math.min(...l.lanes.map(Math.abs)) - BUS / 2 > ISLAND.wide / 2);
    if (ford.hasIsland && hasRoom && !hasTracks(part, ford)) for (const side of [-1, 1]) {
      islands.push(place(path.beside(metres + side * (ISLAND.inside + ISLAND.long / 2), 0)));
      // Each driver sees the sign on the end where they arrive.
      const p = path.beside(metres + side * (ISLAND.inside + ISLAND.long - 0.4), 0);
      signs.push(place({ ...p, heading: p.heading + (side > 0 ? Math.PI : 0) }));
    }
  }
  const flat = () => onceShape('flat', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  if (paint.length) scene.add(instanced(flat(), paintMaterial(), paint, false));
  if (plates.length) scene.add(instanced(onceShape('tactile plate', () => new THREE.PlaneGeometry(FORD - 0.4, 0.6).rotateX(-Math.PI / 2)), once('tactile', () => matt('#d6d3c8', { roughness: 0.9 })), plates, false));
  const dark = () => once('light pole material', () => matt('#24282b', { roughness: 0.6, side: THREE.DoubleSide }));
  if (islands.length) {
    scene.add(instanced(onceShape('island', () => new THREE.BoxGeometry(ISLAND.wide, ISLAND.high, ISLAND.long).translate(0, ISLAND.high / 2, 0)), once('island material', () => matt('#b3afa6', { roughness: 0.9 })), islands));
    const poles = instanced(onceShape('island pole', () => new THREE.CylinderGeometry(0.035, 0.035, 1.5, 8).translate(0, 0.75, 0)), once('island pole material', () => matt('#8f959a', { roughness: 0.5 })), signs);
    const discs = instanced(onceShape('pass right', () => new THREE.CircleGeometry(0.3, 28).translate(0, 1.35, 0.045)), once('pass right material', () => {
      const map = passFace();
      const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.5 });
      material.emissiveNode = texture(map).rgb.mul(signGlow());
      return material;
    }), signs, false);
    scene.add(poles, discs);
    if (part.objects) roadsideInstances(part.objects, 'signal', signs, [[poles, signs], [discs, signs]]);
  }
  const lampAt = (at: THREE.Matrix4, y: number, z: number) => at.clone().multiply(new THREE.Matrix4().makeTranslation(0, y, z));
  const switches: ((time: number) => void)[] = [];
  /** Sets the colours of all lamps on one pole, but only when something changes. */
  const switched = (list: readonly { ford: Ford }[], state: (ford: Ford, time: number) => string, show: (state: string, k: number) => void) => {
    const shown: string[] = [];
    switches.push((time) => list.forEach(({ ford }, k) => {
      const now = state(ford, time);
      if (now === shown[k]) return;
      shown[k] = now;
      show(now, k);
    }));
  };
  if (men.length) {
    const places = men.map((m) => m.at);
    const poles = instanced(onceShape('man pole', manPole), dark(), places);
    const heads = [MAN.red, MAN.green].map((n) => {
      const at = places.map((p) => lampAt(p, 2.58 - n * 0.27, 0.185));
      const mesh = instanced(onceShape('man lamp', () => new THREE.PlaneGeometry(0.22, 0.22)), once(`man ${n}`, () => new THREE.MeshBasicMaterial({ map: manFace(n === MAN.green) })), at, false);
      return { mesh, at };
    });
    scene.add(poles, ...heads.map((h) => h.mesh));
    if (part.objects) roadsideInstances(part.objects, 'signal', places, [[poles, places], ...heads.map(({ mesh, at }): [THREE.InstancedMesh, THREE.Matrix4[]] => [mesh, at])]);
    switched(men, (ford, time) => (mayWalk(ford, time) ? 'green' : 'red'), (now, k) => {
      heads.forEach(({ mesh }, n) => {
        const lamp = n === MAN.red ? 0 : 2;
        mesh.setColorAt(k, ((now === 'red') === (n === MAN.red) ? LAMP_ON : LAMP_OFF)[lamp]);
        mesh.instanceColor!.needsUpdate = true;
      });
    });
  }
  if (cars.length) {
    const places = cars.map((c) => c.at);
    const lampPlaces = places.flatMap((p) => [0, 1, 2].map((n) => lampAt(p, 3.07 - n * 0.32, 0.235)));
    const poles = instanced(onceShape('light pole', poleAndBox), dark(), places);
    const lamps = instanced(onceShape('lamp', () => new THREE.CircleGeometry(0.12, 20)), once('lamp colour', () => new THREE.MeshBasicMaterial()), lampPlaces, false);
    scene.add(poles, lamps);
    if (part.objects) roadsideInstances(part.objects, 'signal', places, [[poles, places], [lamps, lampPlaces]]);
    switched(cars, lightAt, (now, k) => {
      SHOWS[now as keyof typeof SHOWS].forEach((on, n) => lamps.setColorAt(k * 3 + n, (on ? LAMP_ON : LAMP_OFF)[n]));
      lamps.instanceColor!.needsUpdate = true;
    });
  }
  return (time: number) => switches.forEach((set) => set(time));
}
