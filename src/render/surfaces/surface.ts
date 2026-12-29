import * as THREE from 'three/webgpu';
import type { Pixels } from './pixels';

export interface Surface {
  color: THREE.Texture;
  /** Red and green: slope along u and v. Blue: up. Alpha: roughness. */
  shape: THREE.Texture;
  /** Metres that one picture covers */
  metres: number;
  /** The usual green of the picture as the shader reads it: 0 to 1, in linear light */
  mean: number;
}

function toTexture(data: Uint8ClampedArray, size: number, srgb: boolean) {
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer as ArrayBuffer), size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 16;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Makes the calculated pictures ready for the graphics card. */
export const toSurface = ({ color, shape, size, metres, mean }: Pixels): Surface =>
  ({ color: toTexture(color, size, true), shape: toTexture(shape, size, false), metres, mean });
