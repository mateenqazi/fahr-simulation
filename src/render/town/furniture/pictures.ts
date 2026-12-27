import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture } from '../../materials';
import { once } from '../../once';

/** Signs throw light back, so they stay readable at night. */
const shown = (map: THREE.Texture, glow = 0.16) =>
  new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: glow, roughness: 0.55, alphaTest: 0.5 });

function letter(c: CanvasRenderingContext2D, text: string, size: number, color: string) {
  c.fillStyle = color;
  c.font = `700 ${size}px Arial, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 128, 128 + size * 0.06);
}

/** Zeichen 224: a green H on yellow */
export const stopSign = () => once('furniture stop sign', () => shown(canvasTexture(256, 256, (c) => {
  for (const [r, color] of [[126, '#0a7a45'], [106, '#ffd800']] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(128, 128, r, 0, 7);
    c.fill();
  }
  letter(c, 'H', 158, '#0a7a45');
})));

/** They have a lamp inside. */
export const metroSign = (isSuburban: boolean) => once(`furniture metro sign ${isSuburban}`, () => shown(canvasTexture(256, 256, (c) => {
  c.fillStyle = isSuburban ? '#13853f' : '#0b4ea2';
  c.fillRect(0, 0, 256, 256);
  letter(c, isSuburban ? 'S' : 'U', 196, '#ffffff');
}), 0.4));

/** Made-up events in quiet colours */
const POSTERS = [['Sommer-', 'konzert', '#b8432f', '#f7e6c4'], ['Flohmarkt', 'am Fluss', '#2e5e73', '#f2efe4'], ['Theater', 'im Hof', '#d9a441', '#2a2620'], ['Lange Nacht', 'der Bücher', '#3f3a5c', '#efe3d0'], ['Stadtlauf', 'im Mai', '#4b7a4d', '#fbf7e8'], ['Jazz', 'im Park', '#1f2c36', '#e8b33c']] as const;
export const posters = () => once('furniture posters', () => shown(canvasTexture(768, 512, (c) => {
  c.textAlign = 'center';
  POSTERS.forEach(([first, second, ground, ink], n) => {
    const x = n * 128;
    c.fillStyle = '#d6d1c4';
    c.fillRect(x, 0, 128, 512);
    for (const [y, h, isSmall] of n % 2 ? [[8, 312, false], [330, 174, true]] as const : [[8, 174, true], [192, 312, false]] as const) {
      const [paper, print] = isSmall ? [ink, ground] : [ground, ink];
      c.fillStyle = paper;
      c.fillRect(x + 4, y, 120, h);
      c.fillStyle = print;
      c.beginPath();
      if (!isSmall) c.arc(x + 64, y + 100, 38, 0, 7);
      c.fill();
      c.font = '700 20px Arial, sans-serif';
      c.fillText(first, x + 64, y + h - (isSmall ? 100 : 118), 110);
      c.fillText(second, x + 64, y + h - (isSmall ? 74 : 92), 110);
      for (let k = 0; k < 3; k++) c.fillRect(x + 28, y + h - 52 + k * 13, 72, 3);
    }
  });
}), 0));

export const clockFace = () => once('furniture clock', () => shown(canvasTexture(128, 128, (c) => {
  c.translate(64, 64);
  c.fillStyle = '#f8f6ec';
  c.beginPath();
  c.arc(0, 0, 62, 0, 7);
  c.fill();
  c.fillStyle = '#191919';
  const hand = (turn: number, wide: number, from: number, to: number) => {
    c.save();
    c.rotate(turn);
    c.fillRect(-wide / 2, -to, wide, to - from);
    c.restore();
  };
  for (let k = 0; k < 12; k++) hand((k * Math.PI) / 6, k % 3 ? 4 : 7, 44, 58);
  hand((10.15 * Math.PI) / 6, 7, -6, 32);
  hand((9 * Math.PI) / 30, 5, -8, 48);
}), 0.3));

const LOOKS = {
  stop: { ground: '#f7f6ec', ink: '#17221d', edge: '#0a7a45' },
  metro: { ground: '#0b4ea2', ink: '#ffffff', edge: '#ffffff' },
  memorial: { ground: '#4a3b28', ink: '#ecd9ac', edge: '#8a7148' },
  fuel: { ground: '#f4f4ef', ink: '#20282d', edge: '#3f5564' },
  price: { ground: '#111614', ink: '#ffd45a', edge: '#111614' },
} as const;
export interface Plate {
  text: string;
  look: keyof typeof LOOKS;
  w: number;
  h: number;
  place: THREE.Matrix4;
  /** Can it be read from behind? */
  both?: boolean;
}

/** Pixels of one text in the picture */
const CELL = { w: 384, h: 56, columns: 2 };

/** All names of a square in one picture and one mesh */
export function platesOf(plates: readonly Plate[]) {
  const cells = new Map<string, number>();
  const looks: Plate[] = [];
  for (const p of plates) if (!cells.has(p.look + p.text)) {
    cells.set(p.look + p.text, looks.length);
    looks.push(p);
  }
  const rows = Math.ceil(looks.length / CELL.columns);
  const map = canvasTexture(CELL.w * CELL.columns, CELL.h * rows, (c) => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 38px Arial, sans-serif';
    looks.forEach(({ text, look, w, h }, n) => {
      const [x, y] = [(n % CELL.columns) * CELL.w, Math.floor(n / CELL.columns) * CELL.h];
      const { ground, ink, edge } = LOOKS[look];
      c.fillStyle = edge;
      c.fillRect(x, y, CELL.w, CELL.h);
      c.fillStyle = ground;
      c.fillRect(x + 4, y + 4, CELL.w - 8, CELL.h - 8);
      c.fillStyle = ink;
      c.save();
      c.translate(x + CELL.w / 2, y + CELL.h / 2 + 3);
      // The cell is stretched to the plate; the letters keep their shape, or become a little narrower.
      const stretch = CELL.w / CELL.h / (w / h);
      c.scale(Math.min(stretch, (CELL.w - 28) / c.measureText(text).width), 1);
      c.fillText(text, 0, 0);
      c.restore();
    });
  });
  map.anisotropy = 16;
  const shapes = plates.map(({ text, look, w, h, place, both }) => {
    const n = cells.get(look + text)!;
    // The pole goes between the two sides.
    const front = new THREE.PlaneGeometry(w, h).translate(0, 0, both ? 0.06 : 0.02);
    const sides = both ? [front, new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(0, 0, -0.06)] : [front];
    const [u, v] = [(n % CELL.columns) / CELL.columns, 1 - (Math.floor(n / CELL.columns) + 1) / rows];
    for (const { attributes: { uv } } of sides) for (let k = 0; k < uv.count; k++) uv.setXY(k, u + uv.getX(k) / CELL.columns, v + uv.getY(k) / rows);
    return mergeGeometries(sides)!.applyMatrix4(place);
  });
  const material = shown(map, 0.2);
  const mesh = new THREE.Mesh(mergeGeometries(shapes)!, material);
  mesh.receiveShadow = true;
  mesh.userData.own = [map, material];
  return mesh;
}
