import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { addressesOf, isInside, type Address, type AddressBook, type Block, type Point, type Shop, type Town } from '../../core/town';
import { LIVE } from '../conditions';
import { canvasTexture } from '../materials';
import { once } from '../once';
import { sidesOf, type Side } from './blocks/plan';
import { shopfrontsOf, shopsByBlock, type Shopfront } from './blocks/shopPlan';
import { replacesBlock } from './landmarks';
import type { Part } from './part';

/** Metres. Real plates are about half as large; a screen shows less than the eye sees. */
const PLATE = { h: 0.3, letter: 0.145, end: 0.045, y: 2.2, out: 0.09 };
/** In front of the frame of a shop, where the whole wall is one */
const SHOP_OUT = 0.24;
/** Metres from a plate to the end of the wall */
const EDGE = 0.12;
/** The plates are made in squares of this size, nearer than the first and gone behind the second distance. */
const CELL = 100;
const SEEN = { from: 70, forget: 120 };
/** Milliseconds for one picture while plates are made */
const BUDGET = 0.7;

const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyzHC-½ ';
/** Pixels of one letter in the picture; the last place has an empty plate, whose ends are the ends of all plates. */
const GLYPH = { w: 64, h: 128, columns: 16, rows: 3 };
const EMPTY = GLYPH.columns * GLYPH.rows - 1;

/** A plate on a wall */
export interface NumberPlate {
  text: string;
  /** The middle of the plate and the direction in which it looks */
  at: Point;
  y: number;
  out: Point;
  width: number;
  street: string;
}

/** One plate for all numbers of a house: "12" and "14" become "12-14". */
export function plateTexts(houses: Iterable<Address>): { text: string; house: Address }[] {
  const places = new Map<string, Address[]>();
  for (const a of houses) {
    const key = `${a.street} ${a.x} ${a.z}`;
    places.set(key, [...(places.get(key) ?? []), a]);
  }
  return [...places.values()].map((list) => ({ text: list.length > 1 ? `${list[0].number}-${list[list.length - 1].number}` : list[0].number, house: list[0] }))
    .filter(({ text }) => [...text].every((c) => LETTERS.includes(c)));
}

const onWall = ({ from, along, out }: Side, s: number, more: number): Point => ({ x: from.x + along.x * s + out.x * more, z: from.z + along.z * s + out.z * more });

/** The wall that looks to the street of the address. A corner house has its door there, although another street may be nearer. */
function wallFor(house: Address, sides: readonly Side[], town: Town, width: number) {
  let best: { side: Side; far: number } | null = null;
  const walls = sides.filter((s) => s.width > width + 2 * EDGE);
  const roads = [...town.network.roadsNear(house, 90)].filter((r) => r.name === house.street);
  for (const side of walls) {
    const [near, step] = [onWall(side, side.width / 2, 0.6), onWall(side, side.width / 2, 2.6)];
    if (town.hitsBuilding(near)) continue;
    for (const { path } of roads) {
      const [a, b] = [path.project(near).far, path.project(step).far];
      // A short wall of a corner is a little nearer than the long one, but nobody hangs the number there.
      const far = a - Math.min(side.width, 12) * 0.4;
      if (a - b > 0.8 && (!best || far < best.far)) best = { side, far };
    }
  }
  // Without cars, the street is not on the map of the game; then the door decides.
  return best?.side ?? walls.find((s) => s.isFront) ?? null;
}

/** Between the door and the next window; beside a shop, at the end of the wall */
function placeOn(side: Side, { style }: Block, fronts: readonly Shopfront[], width: number, town: Town, taken: readonly Point[]) {
  const [first, last] = [width / 2 + EDGE, side.width - width / 2 - EDGE];
  const { bays } = side;
  const own = fronts.filter((f) => f.side === side);
  const isShop = (s: number, space: number) => own.some((f) => Math.abs(f.s - s) < f.width / 2 + space);
  const doors = bays.filter((s) => !isShop(s, 0.75));
  const door = side.isFront && doors.length ? doors[style % doors.length] : side.width / 2;
  const gap = Math.min(side.width, ...bays.slice(1).map((s, k) => s - bays[k])) / 2;
  const isFree = (s: number) => !town.hitsBuilding(onWall(side, s, 0.6)) && !taken.some((p) => Math.hypot(p.x - onWall(side, s, 0).x, p.z - onWall(side, s, 0).z) < width + 0.3);
  const spots = [...bays.flatMap((s) => [s + gap, s - gap]), first, last].map((s) => Math.min(last, Math.max(first, s))).filter(isFree);
  const beside = spots.filter((s) => !isShop(s, width / 2 + 0.16)).sort((a, b) => Math.abs(a - door) - Math.abs(b - door));
  if (beside.length) return { s: beside[0], out: PLATE.out };
  // The end that is farther away from the middle of a shop
  const ends = [first, last].filter(isFree).sort((a, b) => Number(isShop(a, 0)) - Number(isShop(b, 0)));
  return ends.length ? { s: ends[0], out: SHOP_OUT } : null;
}

/** The plates of one building */
export function platesOn(block: Block, houses: Iterable<Address>, shops: readonly Shop[], town: Town): NumberPlate[] {
  const texts = plateTexts(houses);
  if (!texts.length || block.height < 2.4) return [];
  const sides = sidesOf(block, town);
  const fronts = shops.length ? shopfrontsOf(shops, sides, town) : [];
  const plates: NumberPlate[] = [];
  const taken: Point[] = [];
  for (const { text, house } of texts) {
    const width = 2 * PLATE.end + text.length * PLATE.letter;
    const side = wallFor(house, sides, town, width);
    const place = side && placeOn(side, block, fronts, width, town, taken);
    if (!place) continue;
    taken.push(onWall(side, place.s, 0));
    plates.push({ text, at: onWall(side, place.s, place.out), y: Math.min(PLATE.y, block.height - 0.3), out: side.out, width, street: house.street });
  }
  return plates;
}

/** White letters on blue enamel. Only the letters are in the picture, so it is the same one for the whole city and never has to be drawn again. */
const letters = () => {
  const { w, h, columns, rows } = GLYPH;
  const map = canvasTexture(w * columns, h * rows, (c) => {
    c.fillStyle = '#123c86';
    c.fillRect(0, 0, w * columns, h * rows);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 92px "Arial Narrow", Arial, system-ui, sans-serif';
    c.fillStyle = '#ffffff';
    for (let n = 0; n < columns * rows; n++) {
      const [x, y] = [(n % columns) * w, Math.floor(n / columns) * h];
      // The white line above and below goes on from letter to letter.
      if (n !== EMPTY) for (const at of [9, h - 14]) c.fillRect(x, y + at, w, 5);
      if (n < LETTERS.length) c.fillText(LETTERS[n], x + w / 2, y + h / 2 + 5, w - 8);
    }
    c.strokeStyle = '#ffffff';
    c.lineWidth = 5;
    c.strokeRect((columns - 1) * w + 8, (rows - 1) * h + 11.5, w - 16, h - 23);
  });
  map.anisotropy = 16;
  return map;
};

/** Enamel shines a little; near the lamps of the street, the number stays readable. */
const enamel = () => {
  const map = letters();
  const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.35 });
  material.emissiveNode = texture(map, uv()).rgb.mul(LIVE.lamps.mul(0.22).add(0.06));
  return material;
};

/** All plates of a cell in one shape: each has two ends and its letters between them. */
export function plateShape(plates: readonly NumberPlate[]) {
  const [position, normal, uvs, index]: number[][] = [[], [], [], []];
  const { w, h, columns, rows } = GLYPH;
  for (const { text, at, y, out, width } of plates) {
    // To the right for somebody who looks at the wall
    const [rx, rz] = [out.z, -out.x];
    let x = -width / 2;
    const add = (wide: number, cell: number, from = 0, to = w) => {
      const k = position.length / 3;
      const [u, v] = [(cell % columns) * w, Math.floor(cell / columns) * h];
      for (const [px, top, pu] of [[x, 0, from], [x + wide, 0, to], [x + wide, 1, to], [x, 1, from]]) {
        position.push(at.x + rx * px, y + (top - 0.5) * PLATE.h, at.z + rz * px);
        normal.push(out.x, 0, out.z);
        uvs.push((u + pu) / (w * columns), 1 - (v + (top ? 0 : h)) / (h * rows));
      }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
      x += wide;
    };
    const end = (PLATE.end / PLATE.letter) * w;
    add(PLATE.end, EMPTY, 0, end);
    for (const c of text) add(PLATE.letter, LETTERS.indexOf(c));
    add(PLATE.end, EMPTY, w - end, w);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shape.setIndex(index);
  return shape;
}

interface Cell {
  x: number;
  z: number;
  blocks: Block[];
  work: Iterator<void> | null;
  mesh: THREE.Mesh | null;
  isReady: boolean;
}

/** The houses of the book that stand in this building */
export function housesIn(block: Block, book: AddressBook): Address[] {
  const [xs, zs] = [block.outline.map((p) => p.x), block.outline.map((p) => p.z)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const middle = { x: (left + right) / 2, z: (top + bottom) / 2 };
  return [...book.near(middle, Math.hypot(right - left, bottom - top) / 2 + 0.1)].filter((a) => isInside(a, block.outline));
}

/**
 * The real numbers on the houses. They are made near the driver, in small steps, and thrown away behind him.
 * The list of the numbers may arrive long after the houses; until then, there are none.
 */
export function addHouseNumbers(group: THREE.Object3D, { town, blocks, square }: Part): (x: number, z: number) => void {
  if (!square || !town.squares) return () => {};
  const cells = new Map<string, Cell>();
  let shops: Map<Block, Shop[]> | null = null;

  function* make(cell: Cell, book: AddressBook): Generator<void> {
    if (!shops) {
      shops = town.life ? shopsByBlock(town, blocks, square!).inside : new Map();
      yield;
    }
    const plates: NumberPlate[] = [];
    for (const block of cell.blocks) {
      // Towers and landmarks have their own walls.
      if (block.tower || replacesBlock(town, block)) continue;
      const houses = housesIn(block, book);
      if (houses.length) plates.push(...platesOn(block, houses, shops.get(block) ?? [], town));
      yield;
    }
    if (!plates.length) return;
    cell.mesh = new THREE.Mesh(plateShape(plates), once('house numbers', enamel));
    cell.mesh.name = 'house numbers';
    cell.mesh.matrixAutoUpdate = false;
    cell.mesh.receiveShadow = true;
    group.add(cell.mesh);
  }

  const forget = (cell: Cell) => {
    cell.work = null;
    cell.isReady = false;
    cell.mesh?.removeFromParent();
    cell.mesh?.geometry.dispose();
    // The renderer keeps its own record of each mesh.
    cell.mesh?.dispatchEvent({ type: 'dispose' } as never);
    cell.mesh = null;
  };

  return (x, z) => {
    const book = addressesOf(town);
    if (!book || book.isEmpty) return;
    if (!cells.size)
      for (const block of blocks) {
        const [i, j] = [Math.floor(block.outline[0].x / CELL), Math.floor(block.outline[0].z / CELL)];
        const cell = cells.get(`${i} ${j}`) ?? { x: i * CELL, z: j * CELL, blocks: [], work: null, mesh: null, isReady: false };
        cell.blocks.push(block);
        cells.set(`${i} ${j}`, cell);
      }
    const until = performance.now() + BUDGET;
    for (const cell of cells.values()) {
      const far = Math.hypot(Math.max(0, cell.x - x, x - cell.x - CELL), Math.max(0, cell.z - z, z - cell.z - CELL));
      if (far > SEEN.forget) {
        if (cell.work || cell.isReady) forget(cell);
        continue;
      }
      if (cell.isReady || far > SEEN.from) continue;
      cell.work ??= make(cell, book);
      while (performance.now() < until)
        if (cell.work.next().done) {
          cell.work = null;
          cell.isReady = true;
          break;
        }
    }
  };
}
