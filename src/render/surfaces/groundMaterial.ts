import * as THREE from 'three/webgpu';
import {
  cameraViewMatrix, color, float, mix, mod, normalWorldGeometry, positionWorld, smoothstep, texture, vec3, vec4,
} from 'three/tsl';
import { SPACING } from '../../core/town';
import { LIVE } from '../conditions';
import type { Surface } from './surface';

interface Options {
  tint?: string;
  /** How well water stays on it: 1 for the road, 0 for grass */
  puddles?: number;
  /** Darker tracks where the wheels of the cars roll */
  tracks?: boolean;
}

/** A material for flat ground. The picture lies on the world, so neighbours always fit together. */
export function groundMaterial(surface: Surface, { tint = '#ffffff', puddles = 0, tracks = false }: Options = {}) {
  const material = new THREE.MeshStandardNodeMaterial();
  const place = positionWorld.xz;
  const near = texture(surface.color, place.div(surface.metres));
  // The same picture, very large, hides the repetition.
  const wide = texture(surface.color, place.div(surface.metres * 9.7)).g;
  const shape = texture(surface.shape, place.div(surface.metres));

  let base = near.rgb.mul(color(tint)).mul(wide.mul(0.9).add(float(0.72)));
  if (tracks) {
    const fromCentre = (v: typeof positionWorld.x) => mod(v.add(SPACING / 2), SPACING).sub(SPACING / 2).abs();
    const track = (d: ReturnType<typeof fromCentre>) => {
      const wheel = d.sub(2).abs().sub(0.75).abs();
      return smoothstep(0.55, 0.05, wheel).mul(smoothstep(4, 3.6, d));
    };
    const [x, z] = [fromCentre(positionWorld.x), fromCentre(positionWorld.z)];
    base = base.mul(float(1).sub(track(x).max(track(z)).mul(0.17)));
  }

  const flat = smoothstep(0.9, 1, normalWorldGeometry.y);
  // Low places fill with water when it rains.
  const water = smoothstep(0.36, 0.22, wide).mul(LIVE.wet).mul(puddles).mul(flat);
  const damp = LIVE.wet.mul(puddles ? 1 : 0.5);
  material.colorNode = vec4(base.mul(mix(float(1), float(0.48), damp)).mul(mix(float(1), float(0.7), water)), 1);
  material.roughnessNode = mix(mix(shape.a, shape.a.mul(0.62), damp), float(0.2), water);
  material.metalnessNode = float(0);

  const bumps = shape.rgb.mul(2).sub(1);
  const strength = flat.mul(float(1).sub(water.mul(0.95)));
  const up = vec3(bumps.x.mul(strength), bumps.z, bumps.y.mul(strength)).normalize();
  const world = mix(normalWorldGeometry, up, flat).normalize();
  material.normalNode = cameraViewMatrix.mul(vec4(world, 0)).xyz.normalize();
  return material;
}
