import * as THREE from 'three/webgpu';
import { float, mix, normalMap, normalWorldGeometry, positionWorld, smoothstep, texture, uniform, uv, vec3, vertexColor } from 'three/tsl';
import { LIVE } from '../conditions';
import type { Surface } from './surface';

/** A material for walls, roofs and trunks. The geometry gives the texture place in metres and, as vertex colour, the paint. */
export function wallMaterial(surface: Surface, options: { bumps?: number; side?: THREE.Side; facade?: boolean } = {}) {
  // The paint of the points is used below: snow has to lie on top of it.
  const material = new THREE.MeshStandardNodeMaterial({ side: options.side ?? THREE.FrontSide });
  const at = uv().div(uniform(surface.metres));
  const shape = texture(surface.shape, at);
  const strength = options.bumps ?? 1;
  const painted = texture(surface.color, at).rgb.mul(vertexColor().rgb).mul(float(1).sub(LIVE.wet.mul(0.22)));
  // Roofs up to about 50 degrees, and everything flat; walls and gables stay free.
  const snow = smoothstep(0.55, 0.8, normalWorldGeometry.y).mul(smoothstep(0.1, 0.7, LIVE.snow)).mul(0.92);
  material.colorNode = mix(painted, vec3(0.8, 0.84, 0.88), snow);
  material.roughnessNode = shape.a.mul(float(1).sub(LIVE.wet.mul(0.35)));
  material.normalNode = normalMap(vec3(shape.r, shape.g, shape.b), uniform(strength) as never);
  // Soft contact darkening where the wall meets the pavement, even beyond the shadow map.
  if (options.facade) material.aoNode = smoothstep(0, 2.5, positionWorld.y).mul(0.35).add(0.65);
  return material;
}
