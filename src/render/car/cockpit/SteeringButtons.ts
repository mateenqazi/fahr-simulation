import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { roundedShape } from '../../geometry';
import { canvasTexture } from '../../materials';
import { BRONZE, pad } from './Cabin';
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

// Smooth thumb rollers sit beside the backlit switches.
export function buildSteeringButtons(z: number) {
  const panels = new Parts(), keys: Key[] = [];
  for (const s of [-1, 1]) {
    panels.add('gloss', '#0d1318', pad(0.08, 0.043, 0.009, 0.004).translate(s * 0.107, 0, z));
    panels.add('aluminium', BRONZE, new THREE.CylinderGeometry(0.0075, 0.0075, 0.024, 24)
      .rotateZ(Math.PI / 2).translate(s * 0.126, 0, z + 0.005));
    const labels = s < 0 ? ['SET', 'RES'] : ['+', '−'];
    labels.forEach((label, i) => keys.push({ label, x: s * 0.091, y: 0.0095 - i * 0.019, z: z + 0.0045, w: 0.032, h: 0.016 }));
  }
  const group = panels.build();
  group.add(buildKeys(keys));
  return group;
}
