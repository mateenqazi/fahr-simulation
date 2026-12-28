import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { BAYS, flowOf, PARKING_FLAGS, PAVEMENT, standsOnRoad, type BayRow, type ParkingSection, type Road } from '../../core/town';
import { instanced, merged } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import { groundMaterial } from '../surfaces/groundMaterial';
import { surface } from '../surfaces/library';
import { isTight } from './approaches';
import { flatShape, spotOn } from './cobbles';
import type { Part } from './part';

/** Width of the white lines, and metres of the lowered kerb on the road and behind its edge */
const LINE = 0.12;
const RAMP = { road: 0.16, back: 0.24 };
/** Metres behind a junction before the first sign, where the signs with names and limits stand, and from the kerb */
const SIGN = { first: 9, beside: 0.7, least: 20 };

type Ground = 'bay' | 'pavement' | 'road';
/** Marked places have dark blocks, places on the pavement its slabs, and places that are really on the road have asphalt. */
const groundOf = ({ section: { kind }, isAdapted }: BayRow): Ground => (isAdapted ? 'road' : kind === 'street_side' ? 'bay' : 'pavement');
const GROUNDS: Record<Ground, () => THREE.Material> = {
  bay: () => groundMaterial(surface('blocks'), { puddles: 0.8, isAlong: true, tint: '#b9b6b0' }),
  pavement: () => groundMaterial(surface('paving'), { puddles: 0.6, tint: '#d6d3cc' }),
  road: () => groundMaterial(surface('asphalt'), { puddles: 1 }),
};
const groundFor = (name: Ground) => once(`parking ${name}`, () => Object.assign(GROUNDS[name](), { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
export const parkingMaterials = () => (Object.keys(GROUNDS) as Ground[]).map(groundFor);

type SignName = 'parking' | 'noStopping' | 'noParking';
const FACES: Record<SignName, (c: CanvasRenderingContext2D) => void> = {
  /** Zeichen 314 */
  parking(c) {
    c.fillStyle = '#ffffff';
    c.fillRect(4, 4, 248, 248);
    c.fillStyle = '#14559c';
    c.fillRect(12, 12, 232, 232);
    c.fillStyle = '#ffffff';
    c.font = 'bold 210px Arial';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('P', 132, 138);
  },
  noStopping: (c) => ban(c, 2),
  noParking: (c) => ban(c, 1),
};
/** Zeichen 283 with two red bars, and 286 with one, from the upper left to the lower right */
function ban(c: CanvasRenderingContext2D, bars: number) {
  for (const [r, color] of [[126, '#ffffff'], [122, '#c1121c'], [98, '#14559c']] as const) {
    c.beginPath();
    c.arc(128, 128, r, 0, 7);
    c.fillStyle = color;
    c.fill();
  }
  c.strokeStyle = '#c1121c';
  c.lineWidth = 24;
  for (const side of [1, -1].slice(0, bars)) {
    c.beginPath();
    c.moveTo(128 - side * 74, 54);
    c.lineTo(128 + side * 74, 202);
    c.stroke();
  }
}
const faceOf = (name: SignName) =>
  once(`parking sign ${name}`, () => {
    const map = canvasTexture(256, 256, FACES[name]);
    return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.5, alphaTest: 0.5, alphaToCoverage: true });
  });
const backOf = (name: SignName) =>
  once(`parking sign back ${name}`, () => {
    const material = new THREE.MeshStandardNodeMaterial({ alphaTest: 0.5, side: THREE.BackSide, color: '#83888c', metalness: 0.45, roughness: 0.65 });
    material.opacityNode = texture(faceOf(name).map!).a;
    return material;
  });

/** Where the sign of a section stands, in metres along the road, for a driver who comes to its beginning; null without a sign */
export function signOf(road: Road, side: 1 | -1, section: ParkingSection, rows: readonly BayRow[]): { name: SignName; along: number } | null {
  const { path, links } = road;
  const flow = flowOf(road, side);
  const mine = rows.filter((row) => row.section === section);
  if (mine.length) {
    // Only marked places that everybody may use
    if (section.kind !== 'street_side' || section.flags & PARKING_FLAGS.PRIVATE) return null;
    return { name: 'parking', along: flow > 0 ? Math.min(...mine.map((r) => r.from)) - 0.5 : Math.max(...mine.map((r) => r.to)) + 0.5 };
  }
  const isStop = section.flags & PARKING_FLAGS.NO_STOPPING;
  if ((!isStop && !(section.flags & PARKING_FLAGS.NO_PARKING)) || road.closed) return null;
  const [first, last] = [Math.max(section.from, links[0].from.reach + SIGN.first), Math.min(section.to, path.length - links[0].to.reach - SIGN.first)];
  if (last - first < SIGN.least) return null;
  return { name: isStop ? 'noStopping' : 'noParking', along: flow > 0 ? first : last };
}

/** Places for cars behind the kerb with their ground, lines and signs, only where the map has them */
export function addParkingBays(scene: THREE.Object3D, part: Part) {
  const { town, roads, owns } = part;
  const { tags } = town;
  if (!tags) return;
  const faces: Record<Ground, Parameters<typeof flatShape>[0][number][]> = { bay: [], pavement: [], road: [] };
  const lines: typeof faces.bay = [];
  const signs: Record<SignName, THREE.Matrix4[]> = { parking: [], noStopping: [], noParking: [] };
  const isHere = (road: Road, metres: number) => !owns || owns(road, metres);
  for (const road of roads) {
    const { path, half } = road;
    const rows = town.bayRowsOn(road);
    for (const row of rows) {
      const { side, from, lean, count, orientation } = row;
      const { deep, long } = BAYS[orientation];
      const ground = faces[groundOf(row)];
      const spot = (along: number, back: number, y = PAVEMENT) => spotOn(path, along + (lean * Math.max(0, back)) / deep, side * (half + back), y);
      for (let k = 0; k < count; k++) {
        const [a, b] = [from + k * long, from + (k + 1) * long];
        if (!isHere(road, (a + b) / 2)) continue;
        // The kerb is lowered: a short slope instead of its edge
        ground.push([spot(a, -RAMP.road, 0.005), spot(b, -RAMP.road, 0.005), spot(b, RAMP.back), spot(a, RAMP.back)], [spot(a, RAMP.back), spot(b, RAMP.back), spot(b, deep), spot(a, deep)]);
        if (row.section.kind !== 'street_side') continue;
        // Between two places, and at both ends of the row
        for (const s of k === count - 1 ? [a, b] : [a]) {
          const wide = LINE / 2 / Math.sin(BAYS[orientation].angle || Math.PI / 2);
          lines.push([spot(s - wide, RAMP.back, PAVEMENT + 0.006), spot(s + wide, RAMP.back, PAVEMENT + 0.006), spot(s + wide, deep, PAVEMENT + 0.006), spot(s - wide, deep, PAVEMENT + 0.006)]);
        }
      }
    }
    for (const side of [1, -1] as const)
      for (const section of tags.parkingOf(road, side)) {
        if (standsOnRoad(road, section) && !section.flags) continue;
        const sign = signOf(road, side, section, rows);
        if (!sign || !isHere(road, sign.along)) continue;
        const p = path.beside(sign.along, side * (half + SIGN.beside));
        if (isTight(town, p, 0.3)) continue;
        signs[sign.name].push(new THREE.Matrix4().makeRotationY(-p.heading + (flowOf(road, side) > 0 ? 0 : Math.PI)).setPosition(p.x, 0, p.z));
      }
  }
  for (const [name, list] of Object.entries(faces) as [Ground, typeof faces.bay][]) if (list.length) scene.add(merged([flatShape(list)], groundFor(name), false));
  if (lines.length) scene.add(merged([flatShape(lines)], once('parking lines', () => matt('#d6d4cc', { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), false));
  const poles = Object.values(signs).flat();
  if (!poles.length) return;
  scene.add(instanced(onceShape('parking sign pole', () => new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8).translate(0, 1.3, 0)), once('sign metal', () => matt('#8d9296', { metalness: 0.7, roughness: 0.45 })), poles));
  const front = onceShape('parking sign front', () => new THREE.PlaneGeometry(0.62, 0.62).translate(0, 2.28, 0.05));
  for (const [name, places] of Object.entries(signs) as [SignName, THREE.Matrix4[]][])
    if (places.length) scene.add(instanced(front, backOf(name), places, false), instanced(front, faceOf(name), places));
}
