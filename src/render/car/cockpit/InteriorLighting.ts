import * as THREE from 'three/webgpu';
import { color, float, uv, smoothstep } from 'three/tsl';
import { LIVE } from '../../conditions';
import { LAYER } from '../../layers';

/** A quiet warm white */
const AMBIENT = '#d8d2c6';

/** Thin lines of light in the dashboard and the doors. By day they are almost off. */
export function ambientLine(geometry: THREE.BufferGeometry) {
  const material = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
  material.colorNode = color(AMBIENT).mul(LIVE.lamps.mul(0.1).add(0.03));
  return new THREE.Mesh(geometry, material);
}

/** The light of such a line on the part below it. The picture place `v` is 1 at the line and 0 where the light ends. */
export function ambientGlow(geometry: THREE.BufferGeometry) {
  const material = new THREE.MeshBasicNodeMaterial({
    fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const near = uv().y;
  material.colorNode = color(AMBIENT).mul(near.mul(near)).mul(LIVE.lamps).mul(0.03);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.layers.set(LAYER.night);
  return mesh;
}

/** Labels that are printed white by day and shine by night */
export function labelMaterial(map: THREE.Texture) {
  const material = new THREE.MeshStandardNodeMaterial({ map, transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.emissiveNode = color('#dff0ff').mul(smoothstep(0, 1, LIVE.lamps).mul(0.45).add(float(0.12)));
  return material;
}
