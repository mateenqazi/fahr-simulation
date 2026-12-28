import * as THREE from 'three/webgpu';
import { agxToneMapping, Fn, luminance, mix, pow, vec3 } from 'three/tsl';

/**
 * How the light of the scene becomes a picture. AgX keeps dark colours apart and lets bright ones fade as film does, but
 * alone it looks flat, and white is only light grey. So a little contrast, colour and light is added. ESTIMATES by
 * calculation: in the sun, asphalt gets a grey of about 115, slabs 170, white paint 217.
 */
export const GRADE = { contrast: 1.23, colour: 1.15, light: 1.17 };

const photo = /*@__PURE__*/ Fn(([color, exposure]: [THREE.Node<'vec3'>, THREE.Node<'float'>]) => {
  const film = pow(agxToneMapping(color, exposure) as THREE.Node<'vec3'>, vec3(GRADE.contrast)).mul(GRADE.light).toVar();
  return mix(vec3(luminance(film)), film, GRADE.colour).clamp(0, 1);
});

/** Lets a renderer use this curve. It is a part of the last step to the screen, so it needs no pass of its own. */
export function usePhotoTone(renderer: THREE.WebGPURenderer) {
  // The place for an own curve; the library of each renderer is its own.
  const { library } = renderer as unknown as { library: { addToneMapping(curve: unknown, name: THREE.ToneMapping): void } };
  library.addToneMapping(photo, THREE.CustomToneMapping);
  renderer.toneMapping = THREE.CustomToneMapping;
}
