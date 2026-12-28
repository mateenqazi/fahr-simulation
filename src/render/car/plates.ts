import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { CAR_MODELS, type VehicleModel } from '../../core/car';
import type { Dent } from '../../core/car/damage';
import { seeded } from '../../core/random';
import { LIVE } from '../conditions';
import { canvasTexture } from '../materials';
import { once } from '../once';
import { crush } from './dents';

/**
 * Made-up number plates.
 *
 * They must never be the plate of a real car. German plates have the groups of Anlage 1 FZV, for example "AA 1 - AA 99" and
 * "AA 100 - AA 999": the number begins with 1 and is written without zeros in front. Here, every number begins with 0, as in
 * "F KT 042", so it belongs to none of these groups. The regulation does not mention zeros in front; that they are never issued
 * follows from its list, it is not written there as a sentence of its own.
 *
 * Vowels and Q are left out, so that no words appear, and some pairs besides. The seals of the state and of the inspection are
 * only grey dots.
 */
const LETTERS = 'BCDFGHJKLMNPRSTVWXYZ';
/** Pairs that authorities refuse or that one can read as something else, together with the letter F, too */
const REFUSED = new Set(['SS', 'HJ', 'KZ', 'NS', 'SD', 'HH', 'CK', 'KK', 'KKK', 'TZ', 'BD', 'SM', 'TX', 'NPD', 'GIFT', 'HUND']);
/** Where the cars come from. The shares are estimates: mostly Frankfurt, many from the towns around it, some from far away. */
const DISTRICTS: readonly (readonly [string, number])[] = [
  ['F', 62], ['OF', 7], ['HG', 5], ['MTK', 5], ['HU', 3], ['GG', 3], ['FB', 3], ['MZ', 2], ['WI', 2], ['DA', 2],
  ['B', 1], ['M', 1], ['K', 1], ['HH', 0.7], ['S', 0.8], ['N', 0.5], ['GI', 0.5], ['AB', 0.5],
];
/** The part of cars with an E at the end (electric and plug-in cars); an estimate */
const ELECTRIC = 0.07;
/** No German plate has more characters. */
const LONGEST = 8;

/** District, letters and number of a plate; the same seed always gives the same one. */
export function plateOf(seed: number): string {
  const random = seeded(seed ^ 0x5f3759df);
  const one = (list: string) => list[Math.floor(random() * list.length)];
  let rest = random() * DISTRICTS.reduce((sum, [, share]) => sum + share, 0);
  const [district] = DISTRICTS.find(([, share]) => (rest -= share) < 0) ?? DISTRICTS[0];
  let letters: string;
  do letters = one(LETTERS) + (random() < 0.88 ? one(LETTERS) : ''); while (REFUSED.has(letters) || REFUSED.has(district + letters));
  const electric = random() < ELECTRIC ? 'E' : '';
  const room = LONGEST - district.length - letters.length - electric.length;
  // Short plates are rare here: there are few of them, and two equal ones could stand in one street.
  const digits = Math.min(room, letters.length < 2 || random() < 0.85 ? 4 : 3);
  let number: string;
  // Some numbers are used as signs of the far right.
  do number = '0' + Array.from({ length: digits - 1 }, () => one('0123456789')).join(''); while (/^0+$|18$|28$|88/.test(number));
  return `${district} ${letters} ${number}${electric}`;
}

/** Metres of a plate */
export const PLATE = { width: 0.52, height: 0.11 };
/** One picture holds all signs; a plate is a row of them. */
const SIGNS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'eu', 'seal', 'blank', 'end'];
const ATLAS = { columns: 10, rows: 4, width: 96, height: 192, edge: 8 };
/** Widths in metres: of a letter, of the blue strip, of the dots and of the right edge */
const WIDE = { sign: 0.0465, eu: 0.047, seal: 0.04, end: 0.008 };

export interface Tile { sign: number; from: number; to: number }
/** Puts the signs of a plate side by side, from its left edge at 0 to `PLATE.width`. */
export function tilesOf(plate: string): Tile[] {
  const [district, letters, number] = plate.split(' ');
  const signs = [...district, ...letters, ...number].length;
  const gap = (PLATE.width - WIDE.eu - WIDE.seal - WIDE.end - signs * WIDE.sign) / 3;
  const row: [string, number][] = [
    ['eu', WIDE.eu], ['blank', gap], ...[...district].map((s): [string, number] => [s, WIDE.sign]), ['seal', WIDE.seal],
    ...[...letters].map((s): [string, number] => [s, WIDE.sign]), ['blank', gap], ...[...number].map((s): [string, number] => [s, WIDE.sign]), ['blank', gap], ['end', WIDE.end],
  ];
  let at = 0;
  return row.map(([sign, wide]) => ({ sign: SIGNS.indexOf(sign), from: at, to: (at += wide) }));
}
/** The blue strip, the dots, three gaps, the right edge and the characters */
const TILES = 6 + LONGEST;

function drawSigns(c: CanvasRenderingContext2D) {
  const { columns, width, height, edge } = ATLAS;
  SIGNS.forEach((sign, n) => {
    const [x, y] = [(n % columns) * width, Math.floor(n / columns) * height];
    c.save();
    c.beginPath();
    c.rect(x, y, width, height);
    c.clip();
    c.fillStyle = '#f3f3ee';
    c.fillRect(x, y, width, height);
    // The black line around the plate. The picture is a little larger than the sign, so that neighbours do not shine through.
    const [top, tall] = [y + edge, height - 2 * edge];
    c.fillStyle = '#15171a';
    c.fillRect(x, y, width, edge + 5);
    c.fillRect(x, top + tall - 5, width, edge + 5);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    if (sign === 'eu') {
      c.fillStyle = '#123f9c';
      c.fillRect(x, y, width, height);
      c.fillStyle = '#ffd83d';
      for (let k = 0; k < 12; k++) {
        const angle = (k * Math.PI) / 6;
        c.beginPath();
        c.arc(x + width / 2 + Math.cos(angle) * 25, top + 52 + Math.sin(angle) * 25, 4.2, 0, 7);
        c.fill();
      }
      c.fillStyle = '#ffffff';
      c.font = '700 62px Arial, sans-serif';
      c.fillText('D', x + width / 2, top + tall - 18);
    } else if (sign === 'seal') {
      c.fillStyle = '#a9aeb2';
      for (const middle of [0.3, 0.7]) {
        c.beginPath();
        // The picture is stretched to the size of the sign, so the round dots are drawn a little too wide.
        c.ellipse(x + width / 2, top + tall * middle, 28, 22, 0, 0, 7);
        c.fill();
      }
    } else if (sign === 'end') c.fillRect(x + width - edge - 34, y, edge + 34, height);
    else if (sign !== 'blank') {
      // All letters are 75 mm high and nearly equally wide, as on a real plate.
      c.font = '600 160px "DIN Alternate", "Arial Narrow", Arial, sans-serif';
      const box = c.measureText(sign);
      const [wide, high] = [box.actualBoundingBoxLeft + box.actualBoundingBoxRight, box.actualBoundingBoxAscent + box.actualBoundingBoxDescent];
      const [sx, sy] = [Math.min(1.5, (width - 2 * edge - 12) / wide), (tall * 0.68) / high];
      c.translate(x + width / 2, top + tall / 2);
      c.scale(sx, sy);
      c.fillText(sign, (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2, (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
    }
    c.restore();
  });
}

const material = () => once('plates', () => {
  const m = new THREE.MeshStandardNodeMaterial({ color: '#c4c4c4', roughness: 0.6 });
  // Tests have no page to draw on.
  if (typeof document === 'undefined') return m;
  const map = canvasTexture(ATLAS.columns * ATLAS.width, ATLAS.rows * ATLAS.height, drawSigns);
  m.map = map;
  // The small lamp above a plate, and headlights that it sends back
  m.emissiveNode = texture(map).rgb.mul(LIVE.lamps).mul(0.12);
  return m;
});

/** Where a plate hangs: height, metres in front of or behind the middle of the car, and how far its upper edge leans back */
interface Spot { y: number; z: number; lean: number }
/** Measured on the 3D models: flat places and holders for plates, in front of the simpler shapes for far cars, too */
const HATCHBACK = { front: { y: 0.53, z: 2.054, lean: 0 }, rear: { y: 0.75, z: 2.028, lean: 0.2 } };
export const SPOTS: Partial<Record<VehicleModel, Record<'front' | 'rear', Spot>>> = {
  hatchback: HATCHBACK,
  sedan: { front: { y: 0.476, z: 2.43, lean: 0 }, rear: { y: 0.626, z: 2.448, lean: 0 } },
  estate: { front: { y: 0.53, z: 2.354, lean: 0 }, rear: { y: 0.75, z: 2.333, lean: 0.18 } },
  suv: { front: { y: 0.55, z: 2.331, lean: 0 }, rear: { y: 0.875, z: 2.313, lean: 0.12 } },
  van: { front: { y: 0.5, z: 2.981, lean: 0 }, rear: { y: 0.75, z: 2.944, lean: 0 } },
  ambulance: { front: { y: 0.5, z: 2.981, lean: 0 }, rear: { y: 0.75, z: 2.944, lean: 0 } },
  bus: { front: { y: 0.67, z: 5.922, lean: 0 }, rear: { y: 0.67, z: 5.922, lean: 0 } },
};

interface Placed {
  x: number;
  z: number;
  heading: number;
  /** Metres above the road, for a parking place behind the kerb */
  up?: number;
}

/** Many plates in one mesh: one drawing call for all of them. */
export class Plates {
  readonly mesh: THREE.Mesh;
  private used = 0;
  private readonly rows = new Map<string, Tile[]>();
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;

  constructor(private readonly most: number, isMoving = true) {
    const points = most * TILES * 4;
    const list = (size: number) => {
      const attribute = new THREE.BufferAttribute(new Float32Array(points * size), size);
      if (isMoving) attribute.setUsage(THREE.DynamicDrawUsage);
      return attribute;
    };
    [this.position, this.normal, this.uv] = [list(3), list(3), list(2)];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.position).setAttribute('normal', this.normal).setAttribute('uv', this.uv);
    geometry.setIndex(Array.from({ length: most * TILES }, (_, k) => [0, 1, 2, 2, 1, 3].map((n) => k * 4 + n)).flat());
    this.mesh = new THREE.Mesh(geometry, material());
    this.mesh.receiveShadow = true;
    // The plates are all around the driver.
    this.mesh.frustumCulled = false;
    this.begin();
    this.end();
  }

  begin() {
    this.used = 0;
  }

  /** Hangs the plate on the front and rear of a car. With `eye`, only on the side that can be seen from there. */
  put(plate: string, model: VehicleModel, car: Placed, dents?: readonly Dent[], eye?: { x: number; z: number }) {
    const spots = SPOTS[model];
    if (!spots) return;
    let row = this.rows.get(plate);
    if (!row) {
      // The city has many cars; those seen long ago are forgotten.
      if (this.rows.size > 400) this.rows.clear();
      this.rows.set(plate, (row = tilesOf(plate)));
    }
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    for (const [end, spot] of [[-1, spots.front], [1, spots.rear]] as const) {
      if (this.used >= this.most) return;
      if (eye && ((eye.x - car.x) * -sin + (eye.z - car.z) * cos) * end < spot.z) continue;
      this.write(row, end, spot, car, cos, sin, dents);
    }
  }

  private write(row: readonly Tile[], end: -1 | 1, { y, z, lean }: Spot, car: Placed, cos: number, sin: number, dents?: readonly Dent[]) {
    const { columns, rows, width, height, edge } = ATLAS;
    let at = this.used++ * TILES * 4;
    const slope = Math.hypot(1, lean);
    for (let n = 0; n < TILES; n++) {
      // Rows with fewer characters end in tiles without size.
      const tile = row[n] ?? { sign: 0, from: PLATE.width, to: PLATE.width };
      const [column, line] = [tile.sign % columns, Math.floor(tile.sign / columns)];
      for (let corner = 0; corner < 4; corner++, at++) {
        const [right, up] = [corner & 1, corner >> 1];
        // Seen from outside, the text runs to the right: along +x behind the car, along -x in front of it.
        let lx = ((right ? tile.to : tile.from) - PLATE.width / 2) * end;
        let ly = y + ((up - 0.5) * PLATE.height) / slope;
        let lz = end * (z - (ly - y) * lean);
        if (dents) [lx, ly, lz] = crush(lx, ly, lz, dents);
        this.position.setXYZ(at, car.x + lx * cos - lz * sin, ly + (car.up ?? 0), car.z + lx * sin + lz * cos);
        this.normal.setXYZ(at, (-sin * end) / slope, lean / slope, (cos * end) / slope);
        this.uv.setXY(at, (column * width + edge + right * (width - 2 * edge)) / (columns * width), 1 - (line * height + edge + (1 - up) * (height - 2 * edge)) / (rows * height));
      }
    }
  }

  end() {
    // The mesh is always drawn, because it tells from where one looks. Without plates, that is one sign without size.
    if (!this.used) this.position.array.fill(0, 0, 12);
    this.mesh.geometry.setDrawRange(0, Math.max(1, this.used * TILES) * 6);
    for (const attribute of [this.position, this.normal, this.uv]) attribute.needsUpdate = true;
  }
}

/** The two plates of one car, as a part of its body */
export function platesFor(model: keyof typeof CAR_MODELS, plate: string) {
  const plates = new Plates(2, false);
  plates.begin();
  plates.put(plate, model, { x: 0, z: 0, heading: 0 });
  plates.end();
  plates.mesh.frustumCulled = true;
  return plates.mesh;
}
