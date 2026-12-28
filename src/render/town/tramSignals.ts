import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tramExit, tramLinks } from '../../core/hazards';
import { cycleBand, lightState, turnInto, type Light, type Link, type Pose, type Turn } from '../../core/town';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach, isTight } from './approaches';
import type { Part } from './part';
import { roadsideInstances } from './roadside';

/** What a tram driver sees: a lying bar, a dot, or a bar in the direction of the way */
export type TramSignal = 'stop' | 'prepare' | Turn;

/**
 * The trams of the simulator obey the program of the light for cars: they start only at green, and one that cannot stop
 * any more passes at yellow. So the signal shows the bar for driving, then the dot, and otherwise the lying bar.
 */
export function tramSignal(light: Light, turn: Turn = 'straight'): TramSignal {
  if (light === 'green') return turn;
  return light === 'yellow' ? 'prepare' : 'stop';
}

/** The approaches at lights over which a tram really drives, with its turn */
export function tramTurn(part: Pick<Part, 'town'>, link: Link): Turn | null {
  if (link.arrival.control !== 'light' || !tramLinks(part.town).has(link)) return null;
  const exit = tramExit(link);
  return exit && turnInto(link, exit);
}

/** Metres before the edge of the junction: on the side of the waiting cars, away from the crossing for people */
export const BEFORE = 0.3;
/** Metres from the kerb to the poles beside the one for cars. A cycle track lies between 0.95 and 2.15 metres. */
const SLOTS = [1.4, 2.5, 3.1, 3.7];
const IN_TRACK = [0.8, 2.3];

/** Places for more poles at a stop line, from the kerb outwards. Not on a cycle track and not in a house. */
export function polesBeside({ town }: Pick<Part, 'town'>, link: Link, at: (along: number, right: number) => Pose): Pose[] {
  const track = cycleBand(link)?.isTrack;
  return SLOTS.filter((d) => !track || d < IN_TRACK[0] || d > IN_TRACK[1])
    .map((d) => at(-link.to.reach - BEFORE, link.road.half + d))
    .filter((p) => !isTight(town, p, 0.3) && !town.network.onRoad(p));
}

const matrixAt = ({ x, z, heading }: Pose) => new THREE.Matrix4().makeRotationY(-heading).setPosition(x, 0, z);
const HIGH = { stop: 2.98, prepare: 2.7, go: 2.42 };
const ON = new THREE.Color('#ffffff').multiplyScalar(1.7);
const OFF = new THREE.Color('#1b1d1f');

/** Black boxes with white bars for the trams, beside the lights for cars. Returns a function that switches them. */
export function addTramSignals(scene: THREE.Object3D, part: Part) {
  const found: { link: Link; turn: Turn; at: THREE.Matrix4 }[] = [];
  eachApproach(part, (link, at) => {
    const turn = tramTurn(part, link);
    const [place] = turn ? polesBeside(part, link, at) : [];
    if (place) found.push({ link, turn: turn!, at: matrixAt(place) });
  });
  if (!found.length) return () => {};
  const places = found.map((f) => f.at);
  const pole = instanced(onceShape('tram signal pole', () => mergeGeometries([
    new THREE.CylinderGeometry(0.05, 0.05, 3.2, 8).translate(0, 1.6, 0), new THREE.BoxGeometry(0.32, 0.94, 0.2).translate(0, 2.7, 0.08),
  ])!), once('tram signal box', () => matt('#101214', { roughness: 0.6 })), places);
  const lamp = () => once('tram lamp', () => new THREE.MeshBasicMaterial());
  const lampAt = (at: THREE.Matrix4, y: number, angle = 0) => at.clone().multiply(new THREE.Matrix4().makeRotationZ(angle).setPosition(0, y, 0.187));
  const bar = onceShape('tram bar', () => new THREE.PlaneGeometry(0.055, 0.22));
  const lean = { left: Math.PI / 4, straight: 0, right: -Math.PI / 4 };
  const lamps = [
    { shape: bar, at: places.map((p) => lampAt(p, HIGH.stop, Math.PI / 2)), shows: (s: TramSignal) => s === 'stop' },
    { shape: onceShape('tram dot', () => new THREE.CircleGeometry(0.05, 16)), at: places.map((p) => lampAt(p, HIGH.prepare)), shows: (s: TramSignal) => s === 'prepare' },
    { shape: bar, at: found.map(({ at, turn }) => lampAt(at, HIGH.go, lean[turn])), shows: (s: TramSignal) => s !== 'stop' && s !== 'prepare' },
  ].map((l) => ({ ...l, mesh: instanced(l.shape, lamp(), l.at, false) }));
  scene.add(pole, ...lamps.map((l) => l.mesh));
  if (part.objects) roadsideInstances(part.objects, 'signal', places, [[pole, places], ...lamps.map(({ mesh, at }): [THREE.InstancedMesh, THREE.Matrix4[]] => [mesh, at])]);
  const shown: (TramSignal | null)[] = found.map(() => null);
  return (time: number) => found.forEach(({ link, turn }, k) => {
    const signal = tramSignal(lightState(link.arrival, time), turn);
    if (signal === shown[k]) return;
    shown[k] = signal;
    for (const { mesh, shows } of lamps) {
      mesh.setColorAt(k, shows(signal) ? ON : OFF);
      mesh.instanceColor!.needsUpdate = true;
    }
  });
}
