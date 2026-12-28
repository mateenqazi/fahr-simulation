import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { painted } from '../../geometry';

/** Window size in metres, without the frame */
export const WINDOW = { w: 1.05, h: 1.45 };

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

/** Frame, bars and sill. The wall is at z = 0 and the street at +z. */
export function windowFrame() {
  const { w, h } = WINDOW;
  const white = '#f4f2ec';
  const stone = '#cfcac0';
  return mergeGeometries([
    box(0.07, h, 0.1, -w / 2 + 0.035, 0, 0.02, white),
    box(0.07, h, 0.1, w / 2 - 0.035, 0, 0.02, white),
    box(w, 0.07, 0.1, 0, h / 2 - 0.035, 0.02, white),
    box(w, 0.07, 0.1, 0, -h / 2 + 0.035, 0.02, white),
    box(0.07, h, 0.08, 0, 0, 0.02, white),
    box(w, 0.05, 0.07, 0, h * 0.2, 0.02, white),
    // Stone around the window, and the sill
    box(0.13, h + 0.24, 0.07, -w / 2 - 0.06, 0, 0.035, stone),
    box(0.13, h + 0.24, 0.07, w / 2 + 0.06, 0, 0.035, stone),
    box(w + 0.32, 0.16, 0.09, 0, h / 2 + 0.08, 0.045, stone),
    box(w + 0.36, 0.08, 0.2, 0, -h / 2 - 0.05, 0.1, stone),
  ])!;
}

/** The usual window since the fifties: one wide pane beside a small one, without stone around it */
export function plainFrame(color = '#f6f5f1') {
  const { w, h } = WINDOW;
  return mergeGeometries([
    ...[-1, 1].map((s) => box(0.08, h, 0.08, s * (w / 2 - 0.04), 0, 0.02, color)),
    ...[-1, 1].map((s) => box(w, 0.08, 0.08, 0, s * (h / 2 - 0.04), 0.02, color)),
    box(0.07, h, 0.07, w * 0.12, 0, 0.02, color),
    box(w + 0.16, 0.05, 0.16, 0, -h / 2 - 0.03, 0.07, color === '#f6f5f1' ? '#b9b7b0' : '#4a4e52'),
  ])!;
}

/** Glass between slim posts, as on new blocks of flats */
export function glassBalcony() {
  const [w, d, h] = [3, 1.5, 1.05];
  const parts = [box(w, 0.2, d, 0, -0.1, d / 2, '#e4e4e1'), box(w, 0.05, 0.05, 0, h, d - 0.04, '#5a5f63')];
  parts.push(box(w - 0.1, h - 0.15, 0.02, 0, h / 2, d - 0.04, '#a9bcc2'));
  for (const s of [-1, 1]) parts.push(box(0.02, h - 0.15, d - 0.1, s * (w / 2 - 0.03), h / 2, d / 2, '#a9bcc2'), box(0.05, 0.05, d, s * (w / 2 - 0.03), h, d / 2, '#5a5f63'));
  return mergeGeometries(parts)!;
}

export function shutters() {
  const { w, h } = WINDOW;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * (w / 2 + 0.42);
    parts.push(box(0.56, h + 0.1, 0.05, x, 0, 0.05, '#ffffff'));
    for (let k = 0; k < 9; k++) parts.push(box(0.44, 0.05, 0.03, x, -h / 2 + 0.16 + k * 0.145, 0.085, '#d8d8d8'));
  }
  return mergeGeometries(parts)!;
}

/** A balcony with a floor and a railing of bars. */
export function balcony() {
  const [w, d, h] = [2.5, 1.05, 1];
  const parts = [box(w, 0.14, d, 0, -0.07, d / 2, '#c9c5bc')];
  const iron = '#33373a';
  parts.push(box(w, 0.05, 0.05, 0, h, d - 0.04, iron));
  for (const s of [-1, 1]) parts.push(box(0.05, 0.05, d, s * (w / 2 - 0.03), h, d / 2, iron));
  for (let x = -w / 2 + 0.03; x <= w / 2; x += 0.122) parts.push(box(0.02, h, 0.02, x, h / 2, d - 0.04, iron));
  for (const s of [-1, 1]) for (let z = 0.1; z < d; z += 0.13) parts.push(box(0.02, h, 0.02, s * (w / 2 - 0.03), h / 2, z, iron));
  return mergeGeometries(parts)!;
}

/** A door with panels, a stone frame, a small roof and one step. */
export function door() {
  return mergeGeometries([
    box(1.05, 2.15, 0.08, 0, 1.2, 0.02, '#ffffff'),
    box(0.36, 0.7, 0.04, -0.24, 0.72, 0.07, '#cccccc'),
    box(0.36, 0.7, 0.04, 0.24, 0.72, 0.07, '#cccccc'),
  ])!;
}

export function doorFrame() {
  const stone = '#c4bfb4';
  return mergeGeometries([
    box(0.16, 2.35, 0.16, -0.62, 1.2, 0.05, stone),
    box(0.16, 2.35, 0.16, 0.62, 1.2, 0.05, stone),
    box(1.5, 0.2, 0.2, 0, 2.42, 0.07, stone),
    box(1.8, 0.09, 0.85, 0, 2.62, 0.4, '#4a4d50'),
    box(1.6, 0.14, 0.7, 0, 0.09, 0.35, '#a9a59c'),
    box(0.03, 0.14, 0.06, 0.4, 1.15, 0.09, '#d8c27a'),
  ])!;
}
