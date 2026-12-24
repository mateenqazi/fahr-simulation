import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plate, roundedShape } from '../../geometry';
import { canvasTexture } from '../../materials';
import { labelMaterial } from './InteriorLighting';
import { contactShadows, Parts } from './InteriorMaterials';

type Draw = (c: CanvasRenderingContext2D) => void;

export interface Key {
  /** A word, or a drawing around the point 0, 0 with a height of about 60 */
  label: string | Draw;
  x: number;
  y: number;
  /** Where the key lies on its panel */
  z: number;
  w: number;
  h: number;
}

const COLUMNS = 4;
const CELL = { w: 192, h: 112 };

/** Rubber keys with round edges, a soft shadow around them, and labels that shine at night */
export function buildKeys(keys: Key[], height = 0.0028) {
  const group = new THREE.Group();
  const rows = Math.ceil(keys.length / COLUMNS);
  const picture = canvasTexture(COLUMNS * CELL.w, rows * CELL.h, (c) => {
    c.fillStyle = c.strokeStyle = '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = c.lineCap = 'round';
    c.lineWidth = 9;
    keys.forEach(({ label }, n) => {
      c.save();
      c.translate(((n % COLUMNS) + 0.5) * CELL.w, (Math.floor(n / COLUMNS) + 0.5) * CELL.h);
      c.font = '700 62px system-ui, sans-serif';
      if (typeof label === 'string') c.fillText(label, 0, 4, CELL.w - 16);
      else label(c);
      c.restore();
    });
  });
  const caps = new Parts();
  const labels: THREE.BufferGeometry[] = [];
  const shadows: THREE.BufferGeometry[] = [];
  keys.forEach(({ x, y, z, w, h }, n) => {
    const cap = new THREE.ExtrudeGeometry(roundedShape(w - 0.002, h - 0.002, h * 0.24), {
      depth: height - 0.001, bevelEnabled: true, bevelSize: 0.001, bevelThickness: 0.001, bevelSegments: 3, curveSegments: 5,
    });
    caps.add('rubber', '#24272a', cap.translate(x, y, z));
    // The largest cell-shaped place on the key
    const wide = Math.min(w, (h * CELL.w) / CELL.h) * 0.94;
    const label = new THREE.PlaneGeometry(wide, (wide * CELL.h) / CELL.w).translate(x, y, z + height + 0.0002);
    const { uv } = label.attributes;
    for (let k = 0; k < uv.count; k++)
      uv.setXY(k, ((n % COLUMNS) + uv.getX(k)) / COLUMNS, 1 - (Math.floor(n / COLUMNS) + 1 - uv.getY(k)) / rows);
    labels.push(label);
    shadows.push(new THREE.PlaneGeometry(w * 1.45, h * 1.7).translate(x, y - h * 0.08, z + 0.0003));
  });
  group.add(contactShadows(shadows, 0.85), caps.build(), new THREE.Mesh(mergeGeometries(labels), labelMaterial(picture)));
  return group;
}

/** A double triangle with a line: the next (1) or the previous (-1) song */
const skip = (side: 1 | -1): Draw => (c) => {
  for (const x of [-22, 4]) {
    c.beginPath();
    c.moveTo(side * (x - 8), -22);
    c.lineTo(side * (x + 18), 0);
    c.lineTo(side * (x - 8), 22);
    c.fill();
  }
  c.fillRect(side > 0 ? 24 : -32, -22, 8, 44);
};

const PANEL = { x: 0.113, y: 0.002, w: 0.07, h: 0.043 };

/** Two panels with four keys each, sunk into the spokes */
export function buildSteeringButtons(z: number) {
  const group = new THREE.Group();
  const panels = new Parts();
  const keys: Key[] = [];
  const labels: Record<string, (string | Draw)[]> = { left: ['RES', '+', 'SET', '−'], right: ['VOL +', skip(1), 'VOL −', skip(-1)] };
  const around: THREE.BufferGeometry[] = [];
  for (const [side, s] of [['left', -1], ['right', 1]] as const) {
    panels.add('gloss', '#0a0b0c', plate(PANEL.w, PANEL.h, 0.009).translate(s * PANEL.x, PANEL.y, z));
    const ring = roundedShape(PANEL.w + 0.004, PANEL.h + 0.004, 0.011);
    ring.holes.push(new THREE.Path(roundedShape(PANEL.w, PANEL.h, 0.009).getPoints(6)));
    // The edge stands higher than the panel: it looks sunk.
    panels.add('chrome', '#8f959a', new THREE.ExtrudeGeometry(ring, { depth: 0.0012, bevelEnabled: false, curveSegments: 6 }).translate(s * PANEL.x, PANEL.y, z));
    around.push(new THREE.PlaneGeometry(PANEL.w * 1.22, PANEL.h * 1.35).translate(s * PANEL.x, PANEL.y - 0.001, z - 0.0004));
    labels[side].forEach((label, n) =>
      keys.push({ label, x: s * PANEL.x + (n % 2 ? 0.0165 : -0.0165), y: PANEL.y + (n < 2 ? 0.0098 : -0.0098), z: z + 0.0002, w: 0.031, h: 0.0175 }));
  }
  group.add(contactShadows(around, 0.6), panels.build(), buildKeys(keys));
  return group;
}
