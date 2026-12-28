import type * as THREE from 'three/webgpu';
import { LIVE } from './conditions';

/** Kinds of things that not every camera draws. All other things are on layer 0. */
export const LAYER = {
  /** Too small for the picture in a mirror, because they are far behind the car */
  small: 1,
  /** Light that is only added to the picture. By day it adds nothing, so it need not be drawn. */
  night: 2,
};

/** Lets a camera see the light on the ground only while there is some. */
export const seeNight = ({ layers }: THREE.Camera, isLit = LIVE.lamps.value > 0) => (isLit ? layers.enable(LAYER.night) : layers.disable(LAYER.night));
