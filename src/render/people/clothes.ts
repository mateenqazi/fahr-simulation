import * as THREE from 'three/webgpu';
import { luminance, mix, positionGeometry, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';

/** Colours of jacket and trousers; null keeps the original. */
export type Outfit = [jacket: string | null, trousers: string | null];

export const OUTFITS: Outfit[] = [
  [null, null], [null, null], [null, null],
  ['#7d2f2a', '#3a4048'], ['#c08a35', '#2c3a52'], ['#33506b', '#6d665c'],
  ['#4a6b52', '#23262b'], ['#d6d2c8', '#4b3f36'], ['#5a4468', '#8a8274'],
  ['#1f2428', '#5c6b7c'], ['#a65a3c', '#2b2b2e'], ['#8fa3ad', '#3d4436'],
];

/** The heights of trousers and jacket as parts of the body height. */
const TROUSERS = [0.045, 0.468];
const JACKET = [0.472, 0.85];
/** The arms hang away from the body in the file. From here on, as part of the width, are sleeves and then hands. */
const SLEEVES = 0.37;
const HANDS = 0.755;

const made = new WeakMap<THREE.BufferGeometry, Map<Outfit, THREE.Material>>();
/** The clothes for one figure. Everybody with the same figure and outfit shares them: making them for each new person stops the picture for a moment. */
export function dress(source: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry, outfit: Outfit) {
  let known = made.get(geometry);
  if (!known) made.set(geometry, (known = new Map()));
  let material = known.get(outfit);
  if (!material) known.set(outfit, (material = sew(source, geometry, outfit)));
  return material;
}

/**
 * The original clothes with their folds and seams, in other colours. Skin, hair and shoes stay. The colours and sizes are
 * uniforms: as fixed numbers, each person would need a shader of their own, and each takes a graphics card about 0.2 seconds.
 */
function sew(source: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry, [jacket, trousers]: Outfit) {
  const material = new THREE.MeshStandardNodeMaterial();
  material.map = source.map;
  material.normalMap = source.normalMap;
  material.normalScale = source.normalScale;
  material.roughnessMap = source.roughnessMap;
  material.metalness = 0;
  if (!source.map || (!jacket && !trousers)) return material;

  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const height = positionGeometry.y.sub(uniform(min.y)).div(uniform(max.y - min.y));
  const side = positionGeometry.x.sub(uniform((min.x + max.x) / 2)).abs().div(uniform((max.x - min.x) / 2));
  const beyond = (edge: number) => smoothstep(edge - 0.01, edge + 0.01, side);
  const between = ([from, to]: number[]) => smoothstep(from - 0.004, from + 0.004, height).mul(smoothstep(to + 0.004, to - 0.004, height));
  const picture = texture(source.map, uv()).rgb;
  const folds = luminance(picture).mul(1.6).add(0.5);
  const paint = (below: THREE.Node<'vec3'>, tint: string, where: THREE.Node<'float'>): THREE.Node<'vec3'> =>
    mix(below, uniform(new THREE.Color(tint)).mul(folds), where);
  let result: THREE.Node<'vec3'> = vec3(picture);
  if (jacket) result = paint(result, jacket, between(JACKET).max(beyond(SLEEVES)).mul(beyond(HANDS).oneMinus()));
  if (trousers) result = paint(result, trousers, between(TROUSERS).mul(beyond(SLEEVES).oneMinus()));
  material.colorNode = result;
  return material;
}
