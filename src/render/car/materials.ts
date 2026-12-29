import * as THREE from 'three/webgpu';
import { attribute, float, mix, positionLocal, texture, uv } from 'three/tsl';
import { onlySharedChanges } from '../sharedChanges';

/** Written by carModel.ts: roughness, metal, soft shadows */
const FINISH = attribute<'vec3'>('finish', 'vec3');

/** Soft shadows in the gaps of a body. All cars of one shape share it: three.js makes a shader again for each new node. */
const gaps = new WeakMap<THREE.Texture, THREE.Node<'float'>>();
function gapsOf(shade: THREE.Texture) {
  let node = gaps.get(shade);
  if (!node) gaps.set(shade, (node = mix(float(1), texture(shade, uv()).r, FINISH.z)));
  return node;
}

/** Shining paint. `shade` darkens the gaps of the body. With `below`, only what lies lower is drawn. */
export function carPaint(paint: string, shade: THREE.Texture | null = null, below?: number) {
  const material = new THREE.MeshPhysicalNodeMaterial({ color: paint, roughness: 0.42, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06 });
  if (shade) material.aoNode = gapsOf(shade);
  if (below !== undefined) material.maskNode = positionLocal.y.lessThan(below);
  onlySharedChanges(material);
  return material;
}

const DUST = new THREE.Color('#77705f');
/** The colour of a car that has not been washed for a while; `dirt` goes from 0 to 1. */
export const dusty = (paint: THREE.Color, dirt: number) => paint.lerp(DUST, dirt * 0.22);
/** Gives a painted body another colour. Dirt also takes the shine away. */
export function repaint(material: THREE.MeshPhysicalNodeMaterial, paint: string, dirt: number) {
  dusty(material.color.set(paint), dirt);
  material.roughness = 0.42 + 0.3 * dirt;
  material.clearcoat = 1 - 0.6 * dirt;
}

/** From near, the seats are visible through the windows. */
export const CAR_GLASS = new THREE.MeshStandardMaterial({ color: '#1a2329', roughness: 0.03, metalness: 0.7, transparent: true, opacity: 0.74, depthWrite: false });
export const FAR_GLASS = new THREE.MeshStandardMaterial({ color: '#33404a', roughness: 0.03, metalness: 0.85 });

/** Tyres, rims, plastic, chrome and seats in one material: colour and finish are written in the points. */
export const CAR_DETAILS = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
CAR_DETAILS.roughnessNode = FINISH.x;
CAR_DETAILS.metalnessNode = FINISH.y;
onlySharedChanges(CAR_DETAILS);

/** A lamp whose brightness changes. Its light is a usual property and no node, so all lamps share one shader. */
export function lampMaterial(off: string, on: string) {
  const material = new THREE.MeshStandardMaterial({ color: off, roughness: 0.15, emissive: on, emissiveIntensity: 0 });
  const level = {
    get value() {
      return material.emissiveIntensity;
    },
    set value(brightness: number) {
      material.emissiveIntensity = brightness;
    },
  };
  return { material, level };
}
