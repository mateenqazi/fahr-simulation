import * as THREE from 'three/webgpu';
import type { Conditions } from '../../core/conditions';
import { LIVE, lookOf, type Look } from '../conditions';
import { skyPicture } from './skyPicture';

const SHADOW_AREA = 60;

/** Sky, sun, fog and shadows for each time of day and each weather. */
export class Sky {
  look: Look = lookOf({ daytime: 'day', weather: 'clear' });
  private readonly sun = new THREE.DirectionalLight();
  /** A little neutral light, so that shadows are not too blue. */
  private readonly fill = new THREE.HemisphereLight('#f1ede6', '#8f8778', 0);
  private readonly pictures = new Map<string, THREE.Texture>();

  constructor(private readonly scene: THREE.Scene) {
    const { shadow } = this.sun;
    this.sun.castShadow = true;
    Object.assign(shadow.camera, { left: -SHADOW_AREA, right: SHADOW_AREA, top: SHADOW_AREA, bottom: -SHADOW_AREA, near: 1, far: 260 });
    shadow.normalBias = 0.05;
    shadow.bias = -0.0004;
    shadow.mapSize.set(2048, 2048);
    // The mirrors show the same shadows; one drawing for each picture is enough.
    shadow.autoUpdate = false;
    scene.add(this.sun, this.sun.target, this.fill);
    scene.fog = new THREE.FogExp2('#ffffff', 0.002);
  }

  set shadowSize(size: number) {
    this.sun.shadow.mapSize.set(size, size);
  }

  show(conditions: Conditions) {
    const look = (this.look = lookOf(conditions));
    const key = `${conditions.daytime} ${conditions.weather}`;
    let picture = this.pictures.get(key);
    if (!picture) this.pictures.set(key, (picture = skyPicture(look, key === 'night clear')));
    this.scene.background = this.scene.environment = picture;
    this.scene.environmentIntensity = look.ambient * 0.55;
    this.fill.intensity = look.fill;
    this.sun.color.set(look.sun.color);
    this.sun.intensity = look.sun.strength;
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.set(look.horizon);
    fog.density = look.fog;
    LIVE.horizon.value.copy(fog.color);
    LIVE.haze.value = look.fog;
    LIVE.wet.value = look.wet;
    LIVE.lamps.value = look.lamps;
  }

  /** Keeps the shadows around a point and lets them be drawn again. */
  follow(x: number, z: number, overview = false) {
    // At menu altitude the useful shadow is on the neighbourhood ahead of the camera.
    // Keep the smaller, sharper shadow map area while driving.
    const area = overview ? 205 : SHADOW_AREA;
    const camera = this.sun.shadow.camera;
    if (camera.right !== area) {
      Object.assign(camera, { left: -area, right: area, top: area, bottom: -area, far: overview ? 800 : 260 });
      camera.updateProjectionMatrix();
    }
    const fog = this.scene.fog as THREE.FogExp2;
    fog.density = this.look.fog * (overview && this.look.fog <= 0.003 ? 0.68 : 1);
    LIVE.haze.value = fog.density;
    const from = new THREE.Vector3(...this.look.sun.from).normalize().multiplyScalar(overview ? 400 : 130);
    // Whole steps keep the shadow edges from flickering.
    const [sx, sz] = [Math.round(x / 4) * 4, Math.round(z / 4) * 4];
    this.sun.position.set(sx + from.x, from.y, sz + from.z);
    this.sun.target.position.set(sx, 0, sz);
    this.sun.shadow.needsUpdate = true;
  }
}
