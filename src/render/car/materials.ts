import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, positionLocal, texture, uniform, uv } from 'three/tsl';
import { LIVE } from '../conditions';

/** Written by carModel.ts: roughness, metal, soft shadows */
const FINISH = attribute<'vec3'>('finish', 'vec3');

/** Shining paint. `shade` darkens the gaps of the body. With `below`, only what lies lower is drawn. */
export function carPaint(paint: string, shade: THREE.Texture | null = null, below?: number) {
  const material = new THREE.MeshPhysicalNodeMaterial({ color: paint, roughness: 0.42, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06 });
  if (shade) material.aoNode = mix(float(1), texture(shade, uv()).r, FINISH.z);
  if (below !== undefined) material.maskNode = positionLocal.y.lessThan(below);
  return material;
}

/** From near, the seats are visible through the windows. */
export const CAR_GLASS = new THREE.MeshStandardMaterial({ color: '#1a2329', roughness: 0.03, metalness: 0.7, transparent: true, opacity: 0.74, depthWrite: false });
export const FAR_GLASS = new THREE.MeshStandardMaterial({ color: '#33404a', roughness: 0.03, metalness: 0.85 });

/** Tyres, rims, plastic, chrome and seats in one material: colour and finish are written in the points. */
export const CAR_DETAILS = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
CAR_DETAILS.roughnessNode = FINISH.x;
CAR_DETAILS.metalnessNode = FINISH.y;

/** A lamp whose brightness changes. */
export function lampMaterial(off: string, on: string) {
  const material = new THREE.MeshStandardNodeMaterial({ color: off, roughness: 0.15 });
  const level = uniform(0);
  material.emissiveNode = color(on).mul(level);
  return { material, level };
}

/** Headlights are the same for all cars: they follow the time of day. */
export const HEADLIGHT = new THREE.MeshStandardNodeMaterial({ color: '#c9d0d4', roughness: 0.06, metalness: 0.5 });
HEADLIGHT.emissiveNode = color('#fff2d8').mul(LIVE.lamps.mul(5));
