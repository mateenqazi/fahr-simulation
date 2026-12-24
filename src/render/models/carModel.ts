import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarModel } from '../../core/car';
import type { LoadModel } from './load';

/** How many levels of detail each car has, from fine to coarse. */
const LEVELS: Record<CarModel, number> = { hatchback: 3, sedan: 2, estate: 3, suv: 3, van: 3 };

/** The parts of a car that need their own material. Everything else goes to `details`. */
const PARTS = ['paint', 'glass', 'details', 'front', 'rear', 'left', 'right'] as const;
export type CarPart = (typeof PARTS)[number];

export interface CarWheel {
  geometry: THREE.BufferGeometry;
  position: THREE.Vector3;
  steers: boolean;
}

export interface CarLevel {
  parts: Partial<Record<CarPart, THREE.BufferGeometry>>;
  wheels: CarWheel[];
  /** Soft shadows in the gaps of the body */
  shade: THREE.Texture | null;
}

/** The files look to +z, the game to -z. */
const TURN = new THREE.Matrix4().makeRotationY(Math.PI);

function partOf(material: string): CarPart {
  if (/^paint/.test(material)) return 'paint';
  if (/^glass/.test(material)) return 'glass';
  if (/^(light_front|projector)/.test(material)) return 'front';
  if (/^(light_rear|lamp_red|lens_red)/.test(material)) return 'rear';
  return 'details';
}

/** Unpacks a geometry, moves it to its place, and writes the look of the material into its points. */
function bake(mesh: THREE.Mesh, material: THREE.MeshStandardMaterial, place: THREE.Matrix4) {
  const { position, normal, uv, uv1 } = mesh.geometry.attributes;
  const { aoMap } = material;
  const count = position.count;
  const out = new THREE.BufferGeometry();
  const copy = (from: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, size: number) => {
    const data = new Float32Array(count * size);
    if (from) for (let k = 0; k < count; k++) for (let c = 0; c < size; c++) data[k * size + c] = from.getComponent(k, c);
    return new THREE.BufferAttribute(data, size);
  };
  out.setAttribute('position', copy(position, 3));
  out.setAttribute('normal', copy(normal, 3));
  out.setAttribute('uv', copy(aoMap?.channel === 1 ? uv1 : uv, 2));
  out.setAttribute('color', copy(undefined, 3));
  // Roughness, metal, and 1 where the picture with the soft shadows belongs
  out.setAttribute('finish', copy(undefined, 3));
  const { r, g, b } = material.color;
  for (let k = 0; k < count; k++) {
    out.attributes.color.setXYZ(k, r, g, b);
    out.attributes.finish.setXYZ(k, material.roughness, material.metalness, aoMap ? 1 : 0);
  }
  out.setIndex(mesh.geometry.index!.clone());
  return out.applyMatrix4(place);
}

/** Cuts the outer end of the lamps off: it becomes the turn signal of that side. */
function splitLamps(lamps: THREE.BufferGeometry) {
  lamps.computeBoundingBox();
  const edge = lamps.boundingBox!.max.x;
  const { position } = lamps.attributes;
  let inner = edge;
  for (let k = 0; k < position.count; k++) inner = Math.min(inner, Math.abs(position.getX(k)));
  const border = edge - Math.min(0.13, (edge - inner) * 0.4);
  const index = lamps.index!.array;
  const lists: Record<'middle' | 'left' | 'right', number[]> = { middle: [], left: [], right: [] };
  for (let k = 0; k < index.length; k += 3) {
    const x = (position.getX(index[k]) + position.getX(index[k + 1]) + position.getX(index[k + 2])) / 3;
    const list = Math.abs(x) < border ? lists.middle : x < 0 ? lists.left : lists.right;
    list.push(index[k], index[k + 1], index[k + 2]);
  }
  const part = (list: number[]) => lamps.clone().setIndex(list);
  return { middle: part(lists.middle), left: part(lists.left), right: part(lists.right) };
}

function readLevel(scene: THREE.Object3D): CarLevel {
  scene.updateMatrixWorld(true);
  const lists: Record<CarPart, THREE.BufferGeometry[]> =
    { paint: [], glass: [], details: [], front: [], rear: [], left: [], right: [] };
  const wheels = new Map<THREE.Object3D, THREE.BufferGeometry[]>();
  let shade: THREE.Texture | null = null;
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.MeshStandardMaterial;
    let pivot: THREE.Object3D | null = o;
    while (pivot && !/^wheel_[FR][LR]$/.test(pivot.name)) pivot = pivot.parent;
    if (pivot) {
      const place = pivot.matrixWorld.clone().invert().multiply(o.matrixWorld);
      wheels.set(pivot, [...(wheels.get(pivot) ?? []), bake(o, material, TURN.clone().multiply(place))]);
      return;
    }
    const part = partOf(material.name);
    if (part === 'paint') shade ??= material.aoMap;
    lists[part].push(bake(o, material, TURN.clone().multiply(o.matrixWorld)));
  });
  for (const lamp of ['front', 'rear'] as const) {
    if (!lists[lamp].length) continue;
    const { middle, left, right } = splitLamps(mergeGeometries(lists[lamp])!);
    lists[lamp] = [middle];
    lists.left.push(left);
    lists.right.push(right);
  }
  const parts: CarLevel['parts'] = {};
  for (const part of PARTS) if (lists[part].length) parts[part] = mergeGeometries(lists[part])!;
  return {
    parts,
    shade,
    wheels: [...wheels].map(([pivot, list]) => ({
      geometry: mergeGeometries(list)!,
      position: new THREE.Vector3().setFromMatrixPosition(pivot.matrixWorld).applyMatrix4(TURN),
      steers: pivot.name.startsWith('wheel_F'),
    })),
  };
}

export type CarLevels = Record<CarModel, CarLevel[]>;

export async function loadCars(load: LoadModel): Promise<CarLevels> {
  const entries = await Promise.all(
    (Object.keys(LEVELS) as CarModel[]).map(async (model) => {
      const files = Array.from({ length: LEVELS[model] }, (_, n) => load(`cars/${model}-${n}.glb`));
      return [model, (await Promise.all(files)).map((f) => readLevel(f.scene))] as const;
    }),
  );
  return Object.fromEntries(entries) as CarLevels;
}
