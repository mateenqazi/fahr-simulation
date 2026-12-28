import * as THREE from 'three/webgpu';
import type { Look } from '../conditions';
import { layers, makeNoise } from '../surfaces/noise';

const WIDTH = 1024;
const HEIGHT = 512;

/** The ground gives back less light than the sky: about a third. Without this, a ledge would be as bright below as on top. */
const GROUND = [0.64, 0.61, 0.56];

/** Paints the whole sky as one picture: colours, clouds and the glow around the sun. */
export function skyPicture(look: Look, stars: boolean) {
  const noise = makeNoise(5);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(WIDTH, HEIGHT);
  const rgb = (c: string) => {
    const n = parseInt(c.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  };
  const [zenith, middle, horizon, cloud, sunColor] =
    [look.zenith, look.middle, look.horizon, look.cloudColor, look.sun.color].map(rgb);
  const sun = new THREE.Vector3(...look.sun.from).normalize();
  const mix = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

  for (let y = 0; y < HEIGHT; y++) {
    const up = Math.sin((0.5 - (y + 0.5) / HEIGHT) * Math.PI);
    const flat = Math.sqrt(1 - up * up);
    for (let x = 0; x < WIDTH; x++) {
      const angle = ((x + 0.5) / WIDTH - 0.5) * Math.PI * 2;
      const [dx, dz] = [Math.cos(angle) * flat, Math.sin(angle) * flat];
      const height = Math.max(0, up);
      const low = Math.pow(1 - height, 5);
      let c = [0, 1, 2].map((k) => mix(mix(middle[k], zenith[k], height * 1.5), horizon[k], low));

      const toSun = Math.max(0, dx * sun.x + up * sun.y + dz * sun.z);
      const glow = (Math.pow(toSun, 8) * 0.28 + Math.pow(toSun, 300)) * (1 - look.clouds * 0.75) * Math.min(1, look.sun.strength);

      if (up > 0.015) {
        // Clouds lie on a flat layer high above.
        const far = 1 / (up + 0.18);
        const n = layers(noise, dx * far * 0.09 + 0.5, dz * far * 0.09 + 0.5, 32, 5);
        const cover = mix(0.66, 0.3, look.clouds);
        const amount = mix(0, 1, (n - cover) / 0.2) * mix(0, 1, up * 9);
        const shade = 1 - mix(0, 0.22 * look.clouds, (n - cover) / 0.35);
        c = c.map((v, k) => mix(v, cloud[k] * shade, amount * 0.88));
      }
      c = c.map((v, k) => v + sunColor[k] * glow);
      // Only well below the horizon: in a view from above, a narrow line of this picture can be seen behind the last ground.
      const below = mix(0, 1, (-up - 0.08) / 0.12);
      c = c.map((v, k) => v * mix(1, GROUND[k], below));
      if (stars && up > 0.1 && noise(x * 0.93, y * 0.97, 4096) > 0.996) c = c.map((v) => v + 120);
      image.data.set([c[0], c[1], c[2], 255], (y * WIDTH + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
