import * as THREE from 'three/webgpu';

export interface Sample {
  /** Height in millimetres */
  height: number;
  /** 0 to 255 */
  color: [number, number, number];
  /** 0 mirror, 1 matt */
  rough: number;
}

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
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer), size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 16;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4));

/** Calculates the pictures of a material: colour, bumps and roughness. */
export function makeSurface(size: number, metres: number, sample: (u: number, v: number) => Sample): Surface {
  const heights = new Float32Array(size * size);
  const color = new Uint8ClampedArray(size * size * 4);
  const shape = new Uint8ClampedArray(size * size * 4);
  for (let y = 0, n = 0; y < size; y++)
    for (let x = 0; x < size; x++, n++) {
      const s = sample((x + 0.5) / size, (y + 0.5) / size);
      heights[n] = s.height;
      color.set([s.color[0], s.color[1], s.color[2], 255], n * 4);
      shape[n * 4 + 3] = s.rough * 255;
    }
  let mean = 0;
  for (let n = 1; n < color.length; n += 4) mean += LINEAR[color[n]];
  mean /= size * size;
  const pixel = (metres * 1000) / size;
  const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0, n = 0; y < size; y++)
    for (let x = 0; x < size; x++, n++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) / (2 * pixel);
      const dy = (at(x, y - 1) - at(x, y + 1)) / (2 * pixel);
      const long = Math.hypot(dx, dy, 1);
      shape[n * 4] = (dx / long) * 127.5 + 127.5;
      shape[n * 4 + 1] = (dy / long) * 127.5 + 127.5;
      shape[n * 4 + 2] = (1 / long) * 127.5 + 127.5;
    }
  return { color: toTexture(color, size, true), shape: toTexture(shape, size, false), metres, mean };
}
