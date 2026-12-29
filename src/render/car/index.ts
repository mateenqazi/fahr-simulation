import * as THREE from 'three/webgpu';
import { panelDamage } from './dents';
import type { Dent } from '../../core/car/damage';
import type { Suspension } from '../Suspension';
import type { CarState } from '../../core/car';
import { FLAT, type Stand } from '../../core/town';
import { LIVE } from '../conditions';
import type { CarLevel } from '../models/carModel';
import { buildBody, type CarLights } from './body';
import { buildCockpit, type DashInfo } from './cockpit';
import { contactShadows } from './cockpit/InteriorMaterials';
import { buildHeadlight } from './headlight';
import { carPaint } from './materials';
import { buildMirrors, type MirrorChoice } from './mirrors';
import { MirrorView } from './MirrorView';
import { plateOf } from './plates';

export type { CarLights, DashInfo, MirrorChoice };

/** The eyes of the driver. In the car model, forward is -z and right is +x. */
export const EYE = new THREE.Vector3(-0.37, 1.24, 0.415);

export const PAINT = '#2d5f8b';
/** The car of the driving school is always the same one. */
export const PLATE_TEXT = plateOf(5);
/** From the seat, the body is only drawn up to the lower edge of the windows. */
const WINDOW_EDGE = 0.97;

/** The car of the player: body, cockpit, mirrors and headlights. */
export function buildPlayerCar(levels: CarLevel[]) {
  const group = new THREE.Group();
  const body = buildBody(levels.slice(0, 1), PAINT, false, undefined, PLATE_TEXT);
  const mirrors = buildMirrors(EYE, carPaint(PAINT));
  const cockpit = buildCockpit(mirrors.reverse);
  const bonnet = new THREE.Mesh(levels[0].parts.paint, carPaint(PAINT, levels[0].shade, WINDOW_EDGE));
  const dentBonnet = panelDamage([bonnet]);
  bonnet.castShadow = bonnet.receiveShadow = true;
  cockpit.group.add(mirrors.inside, bonnet);
  group.add(cockpit.group, body.group, mirrors.cameras, mirrors.behind);

  // Under the car it is dark, also where the whole street lies in the shade. Without this, the car seems to float.
  const below = contactShadows([new THREE.PlaneGeometry(2.42, 4.82).rotateX(-Math.PI / 2)], 0.67);
  // Above the lines on the road
  below.position.y = 0.045;
  group.add(below);

  const headlight = buildHeadlight();
  group.add(headlight.light, headlight.light.target);
  const mirrorView = new MirrorView(mirrors.right);
  let rolled = 0;

  return {
    group,
    cockpit,
    mirrors,
    /** Belongs to the picture, not to the car */
    mirrorView,
    update(car: CarState, inside: boolean, lights: CarLights, info: DashInfo | null, dt: number, suspension?: Suspension, dents?: readonly Dent[], { up, pitch, roll }: Stand = FLAT) {
      body.damage(dents);
      dentBonnet(dents);
      group.position.set(car.x, up, car.z);
      group.rotation.set(pitch, -car.heading, roll, 'YXZ');
      rolled += car.speed * dt;
      cockpit.group.visible = inside;
      body.group.visible = below.visible = !inside;
      if (inside && info) cockpit.update(info, car.steer, dt);
      body.update(car.steer, rolled, lights, suspension);
      // The light is made for the eyes of the driver. A camera low in front of the car would see a white spot.
      headlight.update(car, lights.head, !!lights.main, (info ? 1 : 0.26) * Math.max(0.15, LIVE.lamps.value));
    },
    /** Swings the body on its springs, for a camera outside */
    lean: body.lean,
    /** The body without the cabin, for preparing the materials */
    showOutside() {
      cockpit.group.visible = false;
      body.group.visible = below.visible = true;
    },
    /** The picture of the rear camera. Its lens is outside, so nothing of the car but the bumper is in it. */
    renderReverse(renderer: THREE.WebGPURenderer, scene: THREE.Scene, before?: (camera: THREE.PerspectiveCamera) => void) {
      const { visible } = mirrorView.group;
      cockpit.group.visible = mirrorView.group.visible = false;
      try {
        mirrors.renderReverse(renderer, scene, before);
      } finally {
        cockpit.group.visible = true;
        mirrorView.group.visible = visible;
      }
    },
    /** Keep a sliver of our own body in the side mirrors as a distance reference. */
    renderMirror(renderer: THREE.WebGPURenderer, scene: THREE.Scene, all = false, before?: (camera: THREE.PerspectiveCamera) => void) {
      const { visible } = mirrorView.group;
      cockpit.group.visible = mirrorView.group.visible = false;
      body.group.visible = true;
      try {
        mirrors.renderNext(renderer, scene, all, before);
      } finally {
        body.group.visible = false;
        cockpit.group.visible = true;
        mirrorView.group.visible = visible;
      }
    },
  };
}
