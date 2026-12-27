import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { texture, uv } from 'three/tsl';
import { seeded } from '../../../core/random';
import type { ShopKind } from '../../../core/town';
import { LIVE } from '../../conditions';
import { instanced, painted } from '../../geometry';
import { canvasTexture, matt } from '../../materials';
import { once, onceShape } from '../../once';
import { shopFrame } from '../houses/shops';

/** What is behind the glass */
const ROOMS = ['bread', 'tables', 'goods', 'clothes', 'desk', 'paper'] as const;
type Room = (typeof ROOMS)[number];

interface Look {
  /** The word on the small sign across the pavement */
  word: string;
  colors: readonly string[];
  room: Room;
  awning?: boolean;
}
const LOOKS: Record<ShopKind, Look> = {
  bakery: { word: 'Bäckerei', colors: ['#7a4524', '#8c5a2b', '#5d3a22'], room: 'bread', awning: true },
  cafe: { word: 'Café', colors: ['#33475e', '#5a3d33', '#2f5148'], room: 'tables', awning: true },
  pharmacy: { word: 'Apotheke', colors: ['#b3202a'], room: 'desk' },
  supermarket: { word: 'Markt', colors: ['#2f6b3b', '#a8322a', '#1f4f82'], room: 'goods' },
  kiosk: { word: 'Kiosk', colors: ['#2a5d86', '#8a3a2c', '#3b6b4a'], room: 'goods' },
  food: { word: 'Lebensmittel', colors: ['#35613b', '#744323'], room: 'bread', awning: true },
  restaurant: { word: 'Restaurant', colors: ['#5b2723', '#2d3f36', '#3a3230', '#7a5a22'], room: 'tables' },
  bar: { word: 'Bar', colors: ['#26262c', '#3b2a3f', '#2c3a30'], room: 'tables' },
  bank: { word: 'Bank', colors: ['#1d3f66', '#a02a2a', '#2e4a3c'], room: 'desk' },
  post: { word: 'Post', colors: ['#d6a400'], room: 'desk' },
  hairdresser: { word: 'Friseur', colors: ['#3f3b46', '#6b4a5a', '#38535a'], room: 'desk' },
  florist: { word: 'Blumen', colors: ['#25564a', '#48692f'], room: 'goods', awning: true },
  books: { word: 'Bücher', colors: ['#36475b', '#6a3b2c'], room: 'goods' },
  chemist: { word: 'Optik', colors: ['#385553', '#2f4a74'], room: 'desk' },
  clothes: { word: 'Mode', colors: ['#2b2b2e', '#5a4a40', '#41505c'], room: 'clothes' },
  hotel: { word: 'Hotel', colors: ['#4a3a24', '#26374a'], room: 'desk' },
  cinema: { word: 'Kino', colors: ['#6b1f28'], room: 'desk' },
  empty: { word: '', colors: ['#6f7376'], room: 'paper' },
  shop: { word: '', colors: ['#44505c', '#5c4a3c', '#3c5a4e', '#5a3f52'], room: 'goods' },
};

/** Metres: the window, and the board above it */
const GLASS = { w: 5, h: 1.94, y: 1.55 };
const BOARD = { h: 0.56, y: 3.28 };
/** The small sign that sticks out, so that a driver can read it along the street */
const FLAG = { w: 0.95, h: 0.42, out: 0.68, y: 3.92 };
/** Pixels of one name in the picture */
const CELL = { w: 512, h: 64, columns: 4 };
/** Metres to the driver from which shops are drawn, and up to which the picture with their names is kept */
const SEEN = { from: 230, names: 210, forget: 330 };

interface Entry {
  kind: ShopKind;
  name: string;
  /** Its place on the wall; x is along it, z is away from it. It is `width` metres wide. */
  place: THREE.Matrix4;
  width: number;
  color: string;
}

const hashOf = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Looks into six kinds of shop, side by side in one picture */
function roomPicture() {
  const [w, h] = [512, 200];
  return canvasTexture(w * 2, h * 3, (c) => {
    ROOMS.forEach((room, n) => {
      const random = seeded(41 + n);
      c.save();
      c.translate((n % 2) * w, Math.floor(n / 2) * h);
      c.beginPath();
      c.rect(0, 0, w, h);
      c.clip();
      const wall = c.createLinearGradient(0, 0, 0, h);
      const [top, middle, floor] = room === 'desk' ? ['#8d9499', '#c5cacb', '#6d7072'] : room === 'clothes' ? ['#8c8378', '#cfc6b8', '#6a5f52'] : room === 'paper' ? ['#5c5a55', '#77746c', '#4b4945'] : ['#6b5a45', '#a08a68', '#4b3d2e'];
      wall.addColorStop(0, top);
      wall.addColorStop(0.7, middle);
      wall.addColorStop(1, floor);
      c.fillStyle = wall;
      c.fillRect(0, 0, w, h);
      if (room === 'bread' || room === 'goods')
        for (const y of [66, 112, 156]) {
          for (let x = 10; x < w - 14; ) {
            const [bw, bh] = room === 'bread' ? [24 + random() * 22, 13 + random() * 9] : [9 + random() * 20, 15 + random() * 24];
            c.fillStyle = room === 'bread' ? `hsl(${26 + random() * 12} ${52 + random() * 18}% ${34 + random() * 24}%)` : `hsl(${random() * 360} ${35 + random() * 35}% ${34 + random() * 32}%)`;
            c.beginPath();
            if (room === 'bread') c.ellipse(x + bw / 2, y - bh / 2, bw / 2, bh / 2, 0, 0, 7);
            else c.rect(x, y - bh, bw, bh);
            c.fill();
            x += bw + 3 + random() * 6;
          }
          c.fillStyle = '#3a2c1f';
          c.fillRect(4, y, w - 8, 5);
        }
      if (room === 'tables')
        for (let x = 46; x < w; x += 92) {
          c.fillStyle = '#2c211a';
          c.fillRect(x - 24, 138, 48, 6);
          c.fillRect(x - 3, 144, 6, 46);
          for (const s of [-1, 1]) {
            c.fillRect(x + s * 34 - 3, 116, 6, 74);
            c.fillRect(x + s * 26 - 10, 152, 20, 5);
          }
          c.fillStyle = '#e9e2d0';
          c.fillRect(x - 9, 128, 7, 10);
          c.fillRect(x + 5, 130, 6, 8);
        }
      if (room === 'clothes')
        for (let x = 24; x < w - 30; x += 15 + random() * 6) {
          c.fillStyle = `hsl(${random() * 360} ${12 + random() * 30}% ${22 + random() * 48}%)`;
          c.beginPath();
          c.moveTo(x, 70);
          c.lineTo(x + 12, 70);
          c.lineTo(x + 17, 124 + random() * 34);
          c.lineTo(x - 5, 124 + random() * 34);
          c.fill();
        }
      if (room === 'desk') {
        c.fillStyle = '#59503f';
        c.fillRect(90, 128, 320, 72);
        c.fillStyle = '#e8e6df';
        c.fillRect(84, 120, 332, 10);
        for (const x of [130, 300]) {
          c.fillStyle = '#20282d';
          c.fillRect(x, 86, 44, 28);
        }
      }
      if (room === 'paper') {
        c.fillStyle = '#b9b1a0';
        for (let x = 0; x < w; x += 128) c.fillRect(x + 4, 6, 120, h - 12);
      } else
        for (const x of [90, 256, 420]) {
          const lamp = c.createRadialGradient(x, 10, 2, x, 10, 64);
          lamp.addColorStop(0, 'rgba(255,238,200,.95)');
          lamp.addColorStop(1, 'rgba(255,220,150,0)');
          c.fillStyle = lamp;
          c.fillRect(x - 64, 0, 128, 80);
        }
      c.restore();
    });
  });
}

const WORDS = [...new Set(Object.values(LOOKS).map((l) => l.word).filter(Boolean))];
const flagRows = Math.ceil(WORDS.length / 2);
/** All words for the small signs; a pharmacy has a red cross. */
const flagPicture = () =>
  canvasTexture(512, 112 * flagRows, (c) => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    WORDS.forEach((word, n) => {
      const [x, y] = [(n % 2) * 256, Math.floor(n / 2) * 112];
      const isPharmacy = word === LOOKS.pharmacy.word;
      const [back] = Object.values(LOOKS).find((l) => l.word === word)!.colors;
      c.fillStyle = isPharmacy ? '#ffffff' : back;
      c.fillRect(x, y, 256, 112);
      c.fillStyle = isPharmacy ? '#c8202c' : '#fbf6ea';
      if (isPharmacy) {
        c.fillRect(x + 113, y + 12, 30, 46);
        c.fillRect(x + 105, y + 20, 46, 30);
      }
      c.font = `700 ${isPharmacy ? 34 : 46}px system-ui, sans-serif`;
      c.fillText(word, x + 128, y + (isPharmacy ? 84 : 58), 232);
    });
  });

/** Glows a little in the dark, as a sign or a lit room does */
function lit(map: THREE.Texture, day: number, night: number, roughness: number) {
  const material = new THREE.MeshStandardNodeMaterial({ map, roughness });
  material.emissiveNode = texture(map, uv()).rgb.mul(LIVE.lamps.mul(night).add(day));
  return material;
}

/** A flat piece with a cut-out of a larger picture; u, v, w and h go from 0 to 1 and begin at the lower left. */
function piece(width: number, height: number, [u, v, w, h]: readonly [number, number, number, number]) {
  const g = new THREE.PlaneGeometry(width, height);
  const at = g.attributes.uv;
  for (let k = 0; k < at.count; k++) at.setXY(k, u + at.getX(k) * w, v + at.getY(k) * h);
  return g;
}

/** Stripes in two shades; the colour of the shop comes on top. */
function awning() {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 12; k++) {
    const x = ((k + 0.5) / 12 - 0.5) * GLASS.w;
    const shade = k % 2 ? '#ffffff' : '#b9b9b9';
    parts.push(painted(new THREE.BoxGeometry(GLASS.w / 12, 0.03, 1.1).rotateX(0.38).translate(x, 2.95, 0.62), shade));
    parts.push(painted(new THREE.BoxGeometry(GLASS.w / 12, 0.2, 0.02).translate(x, 2.65, 1.13), shade));
  }
  return mergeGeometries(parts)!;
}

/** The shopfronts of one part of the city. Their windows and boards are drawn near the driver; the names only when they can be read. */
export class Storefronts {
  private readonly entries: Entry[] = [];
  private readonly group = new THREE.Group();
  private names: THREE.Mesh | null = null;

  /** `place` is on the ground, in the middle of the shop. `high` makes it lower for a low ground floor. */
  add(kind: ShopKind, name: string, place: THREE.Matrix4, width: number, high = 1) {
    const { colors } = LOOKS[kind];
    this.entries.push({ kind, name, width, color: colors[hashOf(name || String(place.elements[12])) % colors.length], place: place.clone().scale(new THREE.Vector3(1, high, 1)) });
  }

  get count() {
    return this.entries.length;
  }

  build(scene: THREE.Object3D) {
    const { entries, group } = this;
    if (!entries.length) return;
    const wide = entries.map(({ place, width }) => place.clone().scale(new THREE.Vector3(width / GLASS.w, 1, 1)));
    const tint = (mesh: THREE.InstancedMesh, list: readonly Entry[]) => {
      list.forEach(({ color }, n) => mesh.setColorAt(n, new THREE.Color(color)));
      return mesh;
    };
    const wood = once('store paint', () => matt('#ffffff', { vertexColors: true, roughness: 0.55 }));
    group.add(tint(instanced(onceShape('shop frame', () => shopFrame(GLASS.w, '#ffffff')), wood, wide, false), entries));
    const board = onceShape('shop board', () => painted(new THREE.BoxGeometry(GLASS.w, BOARD.h, 0.1).translate(0, BOARD.y, 0.07), '#ffffff'));
    group.add(tint(instanced(board, wood, wide, false), entries));
    const shaded = entries.map((e, n) => ({ e, n })).filter(({ e }) => LOOKS[e.kind].awning && hashOf(e.name) % 3);
    if (shaded.length) group.add(tint(instanced(onceShape('shop awning', awning), wood, shaded.map(({ n }) => wide[n])), shaded.map(({ e }) => e)));

    const rooms = entries.map(({ kind }, n) => {
      const k = ROOMS.indexOf(LOOKS[kind].room);
      return piece(GLASS.w, GLASS.h, [(k % 2) / 2, 1 - (Math.floor(k / 2) + 1) / 3, 1 / 2, 1 / 3]).translate(0, GLASS.y, 0.045).applyMatrix4(wide[n]);
    });
    group.add(new THREE.Mesh(mergeGeometries(rooms)!, once('shop rooms', () => lit(roomPicture(), 0.25, 0.75, 0.18))));

    const flags = entries.flatMap(({ kind, place, width }) => {
      const k = WORDS.indexOf(LOOKS[kind].word);
      if (k < 0) return [];
      const cut = [(k % 2) / 2, 1 - (Math.floor(k / 2) + 1) / flagRows, 1 / 2, 1 / flagRows] as const;
      const x = width / 2 - 0.1;
      return [1, -1].map((s) => piece(FLAG.w, FLAG.h, cut).rotateY((s * Math.PI) / 2).translate(x + s * 0.03, FLAG.y, FLAG.out).applyMatrix4(place));
    });
    if (flags.length) group.add(new THREE.Mesh(mergeGeometries(flags)!, once('shop flags', () => lit(flagPicture(), 0.12, 0.6, 0.5))));
    group.visible = false;
    scene.add(group);
  }

  /** `far` is the distance of the driver to this part of the city. */
  show(far: number) {
    if (!this.entries.length) return;
    this.group.visible = far < SEEN.from + (this.group.visible ? 20 : 0);
    if (!this.names && far < SEEN.names) this.write();
    else if (this.names && far > SEEN.forget) this.forget();
  }

  /** Real names in plain letters, without logos */
  private write() {
    const named = this.entries.filter((e) => e.name);
    if (!named.length || this.names) return;
    const rows = Math.ceil(named.length / CELL.columns);
    const map = canvasTexture(CELL.w * CELL.columns, CELL.h * rows, (c) => {
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      named.forEach(({ name, color, width }, n) => {
        const [x, y] = [(n % CELL.columns) * CELL.w, Math.floor(n / CELL.columns) * CELL.h];
        c.fillStyle = color;
        c.fillRect(x, y, CELL.w, CELL.h);
        c.fillStyle = '#fbf6ea';
        c.font = '600 42px system-ui, sans-serif';
        // The board of a wide shop is longer than the picture of its name: the letters keep their shape.
        const shape = CELL.w / width / (CELL.h / BOARD.h);
        const room = CELL.w - 28;
        c.save();
        c.translate(x + CELL.w / 2, y + CELL.h / 2 + 2);
        c.scale(Math.min(shape, room / c.measureText(name).width), 1);
        c.fillText(name, 0, 0);
        c.restore();
      });
    });
    map.anisotropy = 16;
    const boards = named.map(({ place, width }, n) =>
      piece(width, BOARD.h, [(n % CELL.columns) / CELL.columns, 1 - (Math.floor(n / CELL.columns) + 1) / rows, 1 / CELL.columns, 1 / rows]).translate(0, BOARD.y, 0.13).applyMatrix4(place));
    const material = lit(map, 0.1, 0.55, 0.5);
    this.names = new THREE.Mesh(mergeGeometries(boards)!, material);
    this.names.userData.own = [map, material];
    this.names.matrixAutoUpdate = false;
    this.group.add(this.names);
  }

  private forget() {
    const { names } = this;
    if (!names) return;
    this.names = null;
    names.removeFromParent();
    names.geometry.dispose();
    for (const own of names.userData.own as { dispose(): void }[]) own.dispose();
  }
}
