import * as THREE from 'three/webgpu';
import { materialEmissive, uniform } from 'three/tsl';
import { LIVE } from '../conditions';
import { once } from '../once';
import { onlySharedChanges } from '../sharedChanges';

/**
 * A picture that shines by itself, a little by day and more in the dark, as a sign or a lit room does. The picture is a
 * usual property and the same nodes are used again, so a new sign needs no new shader while somebody drives.
 */
export function glowing(map: THREE.Texture, day: number, night: number, roughness: number) {
  const material = new THREE.MeshStandardNodeMaterial({ map, emissiveMap: map, emissive: '#ffffff', roughness });
  material.emissiveNode = once(`glow ${day} ${night}`, () => materialEmissive.mul(LIVE.lamps.mul(uniform(night)).add(uniform(day))));
  onlySharedChanges(material);
  return material;
}
