import * as THREE from 'three/webgpu';
import { fog, max } from 'three/tsl';
import type { Conditions } from '../../core/conditions';
import type { Point } from '../../core/town';
import { LIVE, lookOf, type Look } from '../conditions';
import { LAYER } from '../layers';
import { edgeShare, hazeShare } from './haze';
import { skyPicture } from './skyPicture';

const SHADOW_AREA = 60;
/** Metres by which this area lies in front of the camera: shadows should not appear close ahead. */
const AHEAD = 28;
/** The same for the view from above in the menu */
const OVERVIEW_AREA = 205;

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
    // Whichever camera is the first one, the shadows are those of all things.
    shadow.camera.layers.enable(LAYER.small);
    scene.add(this.sun, this.sun.target, this.fill);
    scene.fogNode = fog(LIVE.horizon, max(hazeShare(), edgeShare()));
  }

  set shadowSize(size: number) {
    const { shadow } = this.sun;
    if (shadow.mapSize.width === size) return;
    shadow.mapSize.set(size, size);
    // Drawn in the very next picture: three.js looks at the new size once, and then every material needs the new shadows.
    shadow.needsUpdate = true;
  }

  show(conditions: Conditions) {
    const look = (this.look = lookOf(conditions));
    const key = `${conditions.daytime} ${conditions.weather}`;
    const dynamic = !!conditions.solarTime || !!conditions.snapshot;
    const cacheKey = dynamic ? 'solar' : key;
    if (dynamic) {
      this.pictures.get(cacheKey)?.dispose();
      this.pictures.delete(cacheKey);
    }
    let picture = this.pictures.get(cacheKey);
    if (!picture) this.pictures.set(cacheKey, (picture = skyPicture(look, key === 'night clear')));
    this.scene.background = this.scene.environment = picture;
    this.scene.environmentIntensity = look.ambient * 0.55;
    // Approximate diffuse ground bounce. Wet paving absorbs more incident light.
    const altitude = Math.max(0, new THREE.Vector3(...look.sun.from).normalize().y);
    const bounce = look.sun.strength * altitude * 0.14 * (1 - 0.38 * look.wet);
    this.fill.color.set(look.horizon).lerp(new THREE.Color('#faf9f6'), 0.65);
    this.fill.groundColor.set('#aca69c').multiplyScalar(0.55 + bounce);
    this.fill.intensity = look.fill * (0.78 + 0.22 * look.clouds);
    this.sun.color.set(look.sun.color);
    this.sun.intensity = look.sun.strength;
    LIVE.horizon.value.set(look.horizon);
    LIVE.haze.value = look.fog;
    LIVE.wet.value = look.wet;
    LIVE.snow.value = look.snow;
    const month = conditions.solarTime ? Number(new Intl.DateTimeFormat('en', {
      timeZone: 'Europe/Berlin', month: 'numeric',
    }).format(conditions.solarTime)) : 6;
    const winter = month <= 3 || month === 12 || look.snow > 0;
    LIVE.foliage.value.set(winter ? '#b89674' : month >= 10 ? '#ff9644' : month === 4 ? '#dbffb5' : '#ffffff');
    LIVE.leafCover.value = winter ? 0 : month === 11 ? 0.6 : 1;
    LIVE.wind.value = conditions.snapshot ? Math.min(2.5, conditions.snapshot.wind_speed_10m / 14) : 1;
    LIVE.lamps.value = look.lamps;
  }

  /**
   * Keeps the shadows in front of the camera and lets them be drawn again. From above, in the menu, they lie around
   * `overview` and reach `wide` metres; while driving, the smaller area is sharper.
   */
  follow(camera: THREE.Camera, overview: Point | null = null, wide = OVERVIEW_AREA) {
    const { shadow, position, target } = this.sun;
    const area = overview ? wide : SHADOW_AREA;
    // The farther away the sun stands, the less exact the shadows are: cars would seem to float.
    const away = overview ? area * 1.95 : 130;
    if (shadow.camera.right !== area) {
      Object.assign(shadow.camera, { left: -area, right: area, top: area, bottom: -area, far: overview ? away * 2 : 260 });
      shadow.camera.updateProjectionMatrix();
    }
    LIVE.haze.value = this.look.fog * (overview && this.look.fog <= 0.0006 ? 0.68 : 1);

    const from = new THREE.Vector3(...this.look.sun.from).normalize();
    const middle = overview
      ? new THREE.Vector3(overview.x, 0, overview.z)
      : camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(AHEAD).add(camera.position).setY(0);
    // Seen from the sun, the area moves by whole pixels of the shadow picture. Otherwise all edges would shimmer.
    const right = new THREE.Vector3(0, 1, 0).cross(from).normalize();
    const pixel = (2 * area) / shadow.mapSize.width;
    // Approximate solar penumbra at a typical street-level receiver.
    shadow.radius = THREE.MathUtils.clamp(0.085 / pixel, 1, 3.5);
    shadow.normalBias = THREE.MathUtils.clamp(pixel * 0.65, 0.018, 0.09);
    for (const axis of [right, from.clone().cross(right)]) {
      const along = middle.dot(axis);
      middle.addScaledVector(axis, Math.round(along / pixel) * pixel - along);
    }
    position.copy(middle).addScaledVector(from, away);
    target.position.copy(middle);
    shadow.needsUpdate = true;
  }
}
