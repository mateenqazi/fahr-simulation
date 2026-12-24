import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { painted } from '../../geometry';
import { canvasTexture } from '../../materials';
import { makeNoise } from '../../surfaces/noise';
import { makeSurface, type Surface } from '../../surfaces/surface';

/** Everything in the car is made of one of these. */
export type Finish = 'leather' | 'plastic' | 'cloth' | 'chrome' | 'aluminium' | 'rubber' | 'gloss';

const FINISHES: Record<Finish, { roughness: number; metalness: number; grain?: () => Surface; bumps?: number }> = {
  leather: { roughness: 0.65, metalness: 0, grain: leather, bumps: 0.9 },
  plastic: { roughness: 0.85, metalness: 0, grain: softPlastic, bumps: 0.55 },
  cloth: { roughness: 0.95, metalness: 0, grain: cloth, bumps: 1 },
  chrome: { roughness: 0.25, metalness: 0.85 },
  aluminium: { roughness: 0.4, metalness: 0.75, grain: brushed, bumps: 0.35 },
  rubber: { roughness: 0.75, metalness: 0 },
  gloss: { roughness: 0.18, metalness: 0 },
};

const grey: [number, number, number] = [255, 255, 255];

/** Small cushions with folds between them */
function leather() {
  const cells = 26;
  const noise = makeNoise(71);
  return makeSurface(384, 0.07, (u, v) => {
    let [near, second] = [9, 9];
    const [cx, cy] = [Math.floor(u * cells), Math.floor(v * cells)];
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cy - 1; j <= cy + 1; j++) {
        const far = Math.hypot(i + 0.15 + 0.7 * noise(i, j, cells) - u * cells, j + 0.15 + 0.7 * noise(i + 9, j + 5, cells) - v * cells);
        if (far < near) [near, second] = [far, near];
        else if (far < second) second = far;
      }
    return { height: Math.min(1, (second - near) * 2.6) * 0.42, color: grey, rough: 0.65 };
  });
}

/** Fine irregular grain, as on the top of a dashboard */
function softPlastic() {
  const noise = makeNoise(72);
  return makeSurface(256, 0.06, (u, v) => ({ height: (noise(u * 46, v * 46, 46) + noise(u * 110, v * 110, 110) * 0.5) * 0.5, color: grey, rough: 0.85 }));
}

function cloth() {
  return makeSurface(128, 0.03, (u, v) => {
    const [x, y] = [u * 16, v * 16];
    const over = (Math.floor(x) + Math.floor(y)) % 2 === 0;
    return { height: Math.abs(Math.sin((over ? x : y) * Math.PI)) * 0.5, color: grey, rough: 0.95 };
  });
}

/** Very fine lines from left to right */
function brushed() {
  const noise = makeNoise(73);
  return makeSurface(256, 0.05, (u, v) => ({ height: noise(u * 4, v * 128, 128) * 0.12, color: grey, rough: 0.4 }));
}

const metres = (finish: Finish) => ({ leather: 0.07, plastic: 0.06, cloth: 0.03, aluminium: 0.05, chrome: 1, rubber: 1, gloss: 1 })[finish];

/** Gives each triangle a place in the picture from the side it looks to, so that grain has the same size everywhere. */
function boxMapped(g: THREE.BufferGeometry, size: number) {
  const { position } = g.attributes;
  const uv = new Float32Array(position.count * 2);
  const [a, b, c, normal] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let k = 0; k < position.count; k += 3) {
    [a, b, c].forEach((p, n) => p.fromBufferAttribute(position, k + n));
    normal.subVectors(b, a).cross(c.clone().sub(a));
    const [x, y, z] = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
    [a, b, c].forEach((p, n) => {
      const [s, t] = x > y && x > z ? [p.z, p.y] : y > z ? [p.x, p.z] : [p.x, p.y];
      uv.set([s / size, t / size], (k + n) * 2);
    });
  }
  return g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const made = new Map<Finish, THREE.Material>();
export function interiorMaterial(finish: Finish) {
  let material = made.get(finish);
  if (!material) {
    const { grain, bumps = 1, roughness, metalness } = FINISHES[finish];
    material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness, metalness, side: THREE.DoubleSide,
      ...(grain && { normalMap: grain().shape, normalScale: new THREE.Vector2(bumps, bumps) }),
    });
    made.set(finish, material);
  }
  return material;
}

/** Collects parts and makes one mesh for each material. */
export class Parts {
  private readonly lists = new Map<Finish, THREE.BufferGeometry[]>();

  add(finish: Finish, color: string, ...geometries: THREE.BufferGeometry[]) {
    const list = this.lists.get(finish) ?? [];
    this.lists.set(finish, list);
    for (const geometry of geometries) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      // Only these are the same in all parts.
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal'].includes(name)) g.deleteAttribute(name);
      list.push(painted(boxMapped(g, metres(finish)), color));
    }
    return this;
  }

  /** Makes places darker where little light arrives. `light` gives 0 to 1 for a point. */
  shade(light: (x: number, y: number, z: number) => number) {
    for (const list of this.lists.values())
      for (const { attributes: { position, color } } of list)
        for (let k = 0; k < position.count; k++) {
          const l = light(position.getX(k), position.getY(k), position.getZ(k));
          color.setXYZ(k, color.getX(k) * l, color.getY(k) * l, color.getZ(k) * l);
        }
    return this;
  }

  /** Large parts can keep the sun away from others. */
  build(shadows = false) {
    const group = new THREE.Group();
    for (const [finish, list] of this.lists) {
      const mesh = new THREE.Mesh(mergeGeometries(list), interiorMaterial(finish));
      mesh.receiveShadow = true;
      mesh.castShadow = shadows && ['plastic', 'leather', 'cloth'].includes(finish);
      group.add(mesh);
    }
    return group;
  }
}

let shadowPicture: THREE.Texture | undefined;
/** Soft dark spots where one part touches another. Each geometry is a flat plate with a picture place from 0 to 1. */
export function contactShadows(plates: THREE.BufferGeometry[], strength = 0.7) {
  shadowPicture ??= canvasTexture(128, 128, (c) => {
    const image = c.createImageData(128, 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 128; x++) {
        const edge = Math.min(x, y, 127 - x, 127 - y) / 40;
        const [dx, dy] = [Math.max(0, 40 - Math.min(x, 127 - x)) / 40, Math.max(0, 40 - Math.min(y, 127 - y)) / 40];
        const t = Math.max(0, Math.min(edge, 1, 1 - Math.hypot(dx, dy)));
        image.data[(y * 128 + x) * 4 + 3] = 255 * t * t * (3 - 2 * t);
      }
    c.putImageData(image, 0, 0);
  });
  const material = new THREE.MeshBasicMaterial({
    color: '#000000', map: shadowPicture, transparent: true, opacity: strength, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  return new THREE.Mesh(mergeGeometries(plates), material);
}
