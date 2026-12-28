import type { Site } from './amenities';
import * as THREE from 'three/webgpu';
import { nameAtEnd, nameAtStart, isInside, type Block, type Landmark, type Point } from '../../core/town';
import { sidesOf, type Side } from './blocks/plan';
import { instanced } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { once, onceShape } from '../once';
import { eachApproach, hasRoom } from './approaches';
import type { Part } from './part';

/** Metres. The signs are a little larger than real ones, because a screen shows less than the eye sees. */
const PLATE = { h: 0.39, letter: 0.157, most: 2.95 };
const BOARD = { h: 0.62, letter: 0.3, most: 9 };
/** On a wide building, the board is so many times larger. */
const LARGE = 1.5;
/** A building may stand so far away from the road. */
const FROM_ROAD = 90;
/** Pixels of one name in the picture */
const CELL = { w: 384, h: 48, columns: 2 };

type Look = 'street' | 'board' | 'bus' | 'entrance';
interface Plate {
  text: string;
  look: Look;
  w: number;
  h: number;
  place: THREE.Matrix4;
  /** Can it be read from behind? */
  both: boolean;
}

/** Short as on real signs: "Mainzer Landstr." */
export const shortName = (name: string) => name.replace(/straße(?=$|\s)/, 'str.').replace(/Straße(?=$|\s)/, 'Str.');

/** At the corner before each junction: the name of the street that crosses, and of this one */
function streetPlates(part: Part) {
  const plates: Plate[] = [];
  const poles: THREE.Matrix4[] = [];
  eachApproach(part, (link, at) => {
    const { arms, reach } = link.to;
    if (arms.length < 3 || !hasRoom(link, reach + 1)) return;
    const own = nameAtEnd(link);
    const here = arms.findIndex((arm) => arm.in === link);
    // First the street on the right: the sign stands there.
    const others = arms.map((_, k) => arms[(here + arms.length - k) % arms.length].out).map(nameAtStart).filter((name) => name && name !== own);
    const cross = others[0];
    if (!cross) return;
    const corner = at(-reach + 0.2, link.road.half + 2.3);
    poles.push(new THREE.Matrix4().makeTranslation(corner.x, 0, corner.z));
    const add = (name: string, y: number, turn: number) => {
      const text = shortName(name);
      const w = Math.min(PLATE.most, 0.3 + text.length * PLATE.letter);
      plates.push({ text, look: 'street', w, h: PLATE.h, both: true, place: new THREE.Matrix4().makeRotationY(-corner.heading + turn).setPosition(corner.x, y, corner.z) });
    };
    add(cross, 3.12, 0);
    if (own) add(own, 2.68, Math.PI / 2);
  });
  return { plates, poles };
}

/** The best side of a building that stands back from the road: wide, and looking to it */
function towardsRoad(sides: Side[], { town: { network } }: Part) {
  let best: { side: Side; score: number } | null = null;
  for (const side of sides) {
    if (side.width < 4 || !side.bays.length) continue;
    const middle = { x: (side.from.x + side.to.x) / 2, z: (side.from.z + side.to.z) / 2 };
    const { road, along, far } = network.locate(middle);
    const { x, z } = road.path.pose(Math.min(road.path.length, Math.max(0, along)));
    if (far > FROM_ROAD) continue;
    const looks = ((x - middle.x) * side.out.x + (z - middle.z) * side.out.z) / (far || 1);
    const score = (looks * Math.min(side.width, 30)) / (far + 15);
    if (looks > 0.3 && (!best || score > best.score)) best = { side, score };
  }
  return best?.side;
}

/** The name of a public building above its entrance */
function boardOn(block: Block, { name }: Landmark, part: Part): Plate | null {
  const sides = sidesOf(block, part.town);
  const side = sides.find((s) => s.isFront) ?? towardsRoad(sides, part);
  if (!side || block.height < 4.7) return null;
  const scale = side.width > 18 ? LARGE : 1;
  const w = Math.min(BOARD.most * scale, side.width * 0.85, (0.5 + name.length * BOARD.letter) * scale);
  // Too narrow to be read
  if (w < name.length * 0.13) return null;
  const middle = side.width / 2;
  // In a monument, the first windows end higher.
  const y = block.grand ? 1.7 : 3.5;
  const at: Point = { x: side.from.x + side.along.x * middle + side.out.x * 0.2, z: side.from.z + side.along.z * middle + side.out.z * 0.2 };
  return { text: name, look: 'board', w, h: BOARD.h * scale, both: false, place: new THREE.Matrix4().makeRotationY(Math.atan2(side.out.x, side.out.z)).setPosition(at.x, y, at.z) };
}

function boards(part: Part) {
  if (!part.square) return [];
  const { size } = part.town.squares!;
  const middle = { x: part.square.x + size / 2, z: part.square.z + size / 2 };
  return part.town.landmarksNear(middle, size).flatMap((mark) => {
    if (mark.kind === 'park' || mark.kind === 'tramStop') return [];
    const block = part.blocks.find((b) => b.kind !== 'shed' && isInside(mark, b.outline));
    return (block && boardOn(block, mark, part)) ?? [];
  });
}

/** All names of a part in one picture */
function picture(texts: [string, Look][], rows: number) {
  const map = canvasTexture(CELL.w * CELL.columns, CELL.h * rows, (c) => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    texts.forEach(([text, look], n) => {
      const [x, y] = [(n % CELL.columns) * CELL.w, Math.floor(n / CELL.columns) * CELL.h];
      const transit = look === 'bus' || look === 'entrance';
      c.fillStyle = look === 'bus' ? '#006d50' : look === 'entrance' ? '#194477' : look === 'street' ? '#17479e' : '#f3f1ea';
      c.fillRect(x, y, CELL.w, CELL.h);
      c.strokeStyle = look === 'street' || transit ? '#ffffff' : '#5b564d';
      c.lineWidth = 3;
      c.strokeRect(x + 4, y + 4, CELL.w - 8, CELL.h - 8);
      c.fillStyle = look === 'street' || transit ? '#ffffff' : '#25221d';
      c.font = '700 33px system-ui, sans-serif';
      // Every name fills its cell; the plate then has the right width for it.
      const wide = c.measureText(text).width;
      c.save();
      c.translate(x + CELL.w / 2, y + CELL.h / 2 + 2);
      c.scale((CELL.w - 40) / wide, 1);
      c.fillText(text, 0, 0);
      c.restore();
    });
  });
  map.anisotropy = 16;
  return map;
}

function shapeOf({ w, h, place, both }: Plate, n: number, rows: number) {
  const front = new THREE.PlaneGeometry(w, h).translate(0, 0, 0.02);
  const sides = both ? [front, new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(0, 0, -0.02)] : [front];
  const u = (n % CELL.columns) / CELL.columns;
  const v = 1 - (Math.floor(n / CELL.columns) + 1) / rows;
  for (const { attributes: { uv } } of sides) for (let k = 0; k < uv.count; k++) uv.setXY(k, u + uv.getX(k) / CELL.columns, v + uv.getY(k) / rows);
  return mergeGeometries(sides)!.applyMatrix4(place);
}

/** Real street names at the junctions, and the names of public buildings */
export function addNames(group: THREE.Object3D, part: Part, sites: Site[] = []) {
  const { plates, poles } = streetPlates(part);
  const stops: THREE.Matrix4[] = [];
  for (const { kind, name, x, z, yaw } of sites) {
    if (kind !== 'bus' && kind !== 'entrance') continue;
    const turn = yaw + Math.PI/2;
    const text = kind === 'bus' ? name || 'Bus' : name ? 'Bahn · ' + name : 'Bahn';
    poles.push(new THREE.Matrix4().makeTranslation(x, 0, z));
    plates.push({ text, look: kind, both: true, w: Math.min(2.6, .75 + text.length*.09), h: .36,
      place: new THREE.Matrix4().makeRotationY(turn).setPosition(x, kind === 'bus' ? 2.45 : 3.08, z) });
    if (kind === 'bus') stops.push(new THREE.Matrix4().makeRotationY(turn).setPosition(x, 3.02, z));
    part.objects?.push({ kind: 'fixture', x, z, radius: .06, tilt() {} });
  }
  if (stops.length) {
    const disk = onceShape('bus stop disk', () => new THREE.CircleGeometry(.33, 24));
    const symbol = once('bus stop symbol', () => matt('#fff', { side: THREE.DoubleSide, map: canvasTexture(128,128,c => {
      c.fillStyle = '#006c41';
      c.fillRect(0,0,128,128);
      c.fillStyle = '#ffe246';
      c.beginPath();
      c.arc(64,64,55,0,Math.PI*2);
      c.fill();
      c.fillStyle = '#006c41';
      c.textAlign = 'center';
      c.font = 'bold 88px sans-serif';
      c.fillText('H',64,95);
    }) }));
    group.add(instanced(disk, symbol, stops, false));
  }
  const all = [...plates, ...boards(part)];
  if (!all.length) return;
  const cells = new Map<string, number>();
  const texts: [string, Look][] = [];
  for (const { text, look } of all) {
    const key = look + text;
    if (cells.has(key)) continue;
    cells.set(key, texts.length);
    texts.push([text, look]);
  }
  const rows = Math.ceil(texts.length / CELL.columns);
  const map = picture(texts, rows);
  // The signs throw light back, so they stay readable at night.
  const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.55 });
  const mesh = new THREE.Mesh(mergeGeometries(all.map((p) => shapeOf(p, cells.get(p.look + p.text)!, rows)))!, material);
  mesh.receiveShadow = true;
  mesh.userData.own = [map, material];
  const pole = onceShape('name pole', () => new THREE.CylinderGeometry(0.035, 0.035, 3.25, 8).translate(0, 1.625, 0));
  group.add(mesh, instanced(pole, once('sign metal', () => matt('#8d9296', { metalness: 0.7, roughness: 0.45 })), poles));
}
