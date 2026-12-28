import { isPaved, surfaceFeatures } from '../../core/town/roadSurface';
import * as THREE from 'three/webgpu';
import { seeded } from '../../core/random';
import { placeOn, type Road } from '../../core/town';
import { instanced } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import type { Part } from './part';

const SIZE = 256;

/** Thin dark lines that branch, as in old tar. */
const crack = () =>
  canvasTexture(SIZE, SIZE, (c) => {
    const random = seeded(9);
    c.strokeStyle = '#17181a';
    const line = (x: number, y: number, angle: number, width: number, steps: number) => {
      for (let k = 0; k < steps; k++) {
        angle += (random() - 0.5) * 0.7;
        const [nx, ny] = [x + Math.cos(angle) * 9, y + Math.sin(angle) * 9];
        c.lineWidth = width * (1 - k / steps) + 0.6;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(nx, ny);
        c.stroke();
        [x, y] = [nx, ny];
        if (random() < 0.12 && width > 1.4) line(x, y, angle + (random() - 0.5) * 2, width * 0.6, steps * 0.4);
      }
    };
    line(12, 120, 0.1, 2.2, 26);
    line(40, 200, -0.7, 1.4, 14);
  });

/** A repaired rectangle with a seam of fresh tar. */
const patch = () =>
  canvasTexture(SIZE, SIZE, (c) => {
    c.fillStyle = 'rgba(34,35,38,.62)';
    c.fillRect(10, 10, 236, 236);
    c.strokeStyle = 'rgba(16,16,18,.9)';
    c.lineWidth = 7;
    c.strokeRect(10, 10, 236, 236);
  });

const manhole = () =>
  canvasTexture(SIZE, SIZE, (c) => {
    const disc = (r: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(128, 128, r, 0, 7);
      c.fill();
    };
    disc(126, '#7f7d78');
    disc(106, '#1b1c1d');
    disc(101, '#54524f');
    c.fillStyle = '#302f2e';
    for (let x = 48; x <= 208; x += 20)
      for (let y = 48; y <= 208; y += 20) if (Math.hypot(x - 128, y - 128) < 84) c.fillRect(x - 6, y - 6, 12, 12);
  });

const drain = () =>
  canvasTexture(SIZE, SIZE, (c) => {
    c.fillStyle = '#4a4947';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#0e0e0f';
    for (let y = 22; y < 230; y += 30) c.fillRect(24, y, 208, 15);
  });

/** The kerb of a street goes to the side before a roundabout. */

/** Cracks, repairs, manholes and drains: small things that make a road look used. */
export function addRoadDetails(scene: THREE.Object3D, part: Part) {
  const random = seeded(77 + part.seed);
  const lists = { crack: [], patch: [], manhole: [], drain: [] } as Record<string, THREE.Matrix4[]>;
  const put = (kind: string, road: Road, metres: number, side: number, w: number, d: number, turn: number) => {
    if (part.owns && !part.owns(road, metres)) return;
    // Stones do not crack like tar.
    if (isPaved(part.town.tags?.surfaceAt(road, metres))) return;
    const { x, z, across } = placeOn(road, metres);
    lists[kind].push(
      new THREE.Matrix4().makeRotationY(turn).scale(new THREE.Vector3(w, 1, d)).setPosition(x + across.x * side, 0.006, z + across.z * side),
    );
  };
  for (const road of part.roads) {
    const { path, links } = road;
    const [start, end] = [links[0].from.reach + 5, path.length - links[0].to.reach - 5];
    if (end - start < 20) continue;
    const zebra = part.crossings.find((c) => c.road === road);
    const place = () => {
      const s = start + random() * (end - start);
      return zebra && Math.abs(s - zebra.metres) < 6 ? s + 12 : s;
    };
    for (let k = 0; k < 4; k++) put('crack', road, place(), (random() - 0.5) * 6, 1.6 + random() * 2, 1.6 + random() * 2, random() * 6);
    for (const f of surfaceFeatures(road, part.town)) {
      // A long road touches several squares; only one of them draws each thing.
      if (part.owns && !part.owns(road, f.metres)) continue;
      lists[f.kind].push(new THREE.Matrix4().makeRotationY(f.turn).scale(new THREE.Vector3(f.w, 1, f.d)).setPosition(f.x, 0.006, f.z));
    }
  }
  const flat = onceShape('flat', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const add = (kind: string, map: () => THREE.Texture, more: THREE.MeshStandardMaterialParameters) =>
    scene.add(instanced(flat, once(kind, () => matt('#ffffff', { map: map(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, ...more })), lists[kind], false));
  add('crack', crack, { transparent: true, opacity: 0.55, depthWrite: false, roughness: 0.9 });
  add('patch', patch, { transparent: true, depthWrite: false, roughness: 0.85 });
  add('manhole', manhole, { alphaTest: 0.5, roughness: 0.5, metalness: 0.5 });
  add('drain', drain, { roughness: 0.5, metalness: 0.5 });
}
