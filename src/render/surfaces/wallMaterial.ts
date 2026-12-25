import * as THREE from 'three/webgpu';
import { float, normalMap, positionWorld, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { LIVE } from '../conditions';
import type { Surface } from './surface';

/** A material for walls, roofs and trunks. The geometry gives the texture place in metres and, as vertex colour, the paint. */
export function wallMaterial(surface: Surface, options: { bumps?: number; side?: THREE.Side; facade?: boolean } = {}) {
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: options.side ?? THREE.FrontSide });
  const at = uv().div(surface.metres);
  const shape = texture(surface.shape, at);
  const strength = options.bumps ?? 1;
  material.colorNode = texture(surface.color, at).rgb.mul(float(1).sub(LIVE.wet.mul(0.22)));
  material.roughnessNode = shape.a.mul(float(1).sub(LIVE.wet.mul(0.35)));
  material.normalNode = normalMap(vec3(shape.r, shape.g, shape.b), float(strength) as never);
  // Soft contact darkening where the wall meets the pavement, even beyond the shadow map.
  if (options.facade) material.aoNode = smoothstep(0, 2.5, positionWorld.y).mul(0.35).add(0.65);
  return material;
}
