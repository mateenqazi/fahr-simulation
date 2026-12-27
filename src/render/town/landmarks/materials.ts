import * as THREE from 'three/webgpu';
import { color, float, fract, fwidth, mix, positionWorld, smoothstep, step, texture, uv, vec3, vertexColor } from 'three/tsl';
import { LIVE } from '../../conditions';
import { once } from '../../once';
import { surface } from '../../surfaces/library';
import { wallMaterial } from '../../surfaces/wallMaterial';
import type { Layer } from './kit';

/** The city shines warm light on its monuments at night, strongest near the ground. */
function stone() {
  const plaster = surface('plaster');
  const material = wallMaterial(plaster, { bumps: 0.7, facade: true });
  const reach = mix(float(0.3), float(0.1), smoothstep(4, 70, positionWorld.y));
  // Strong light takes some colour out of the red stone.
  const paint = mix(vertexColor().rgb, vec3(vertexColor().r), 0.35);
  material.emissiveNode = texture(plaster.color, uv().div(plaster.metres)).rgb.mul(paint).mul(color('#ffcf96')).mul(LIVE.lamps).mul(reach);
  return material;
}

/** Old glass with bars. The vertex colour says which room it is and how large the panes are. */
function glass() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.16, metalness: 0.15 });
  const own = vertexColor();
  const at = uv().div(own.gb.mul(8));
  const line = fract(at.add(0.5)).sub(0.5).abs();
  // Bars that are thinner than a pixel become an even tone.
  const wide = fwidth(at).max(1e-4);
  const half = float(0.045);
  const bars = float(1).sub(smoothstep(half, half.add(wide.x), line.x).mul(smoothstep(half, half.add(wide.y), line.y))).mul(float(1).sub(smoothstep(0.35, 0.8, wide.x.max(wide.y)).mul(0.75)));
  const room = mix(color('#101d26'), color('#4d6b7a'), own.r.mul(0.5).add(0.2));
  material.colorNode = mix(room, color('#5b5650'), bars);
  const lit = step(0.42, own.r);
  material.emissiveNode = mix(color('#ffb765'), color('#ffdca4'), own.r).mul(lit).mul(bars.oneMinus()).mul(LIVE.lamps).mul(0.62);
  return material;
}

function lamp() {
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 });
  material.emissiveNode = vertexColor().rgb.mul(LIVE.lamps).mul(0.8);
  return material;
}

const MAKERS: Record<Layer, () => THREE.Material> = { stone, roof: () => wallMaterial(surface('roofTiles'), { bumps: 0.45, side: THREE.DoubleSide }), glass, lamp };

export const landmarkMaterial = (layer: Layer) => once('landmark ' + layer, MAKERS[layer]);
