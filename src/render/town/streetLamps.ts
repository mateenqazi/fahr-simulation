import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, float, positionLocal } from 'three/tsl';
import { HALF_ROAD } from '../../core/town';
import { LIVE } from '../conditions';
import { instanced, painted } from '../geometry';
import { matt } from '../materials';
import { eachApproach } from './approaches';

const HEIGHT = 5.6;
const ARM = 1.5;
/** Only the nearest lamps are real lights; the others are bright spots on the ground. */
const REAL_LIGHTS = 3;

function pole() {
  const grey = '#565c60';
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.05, 0.085, HEIGHT, 10).translate(0, HEIGHT / 2, 0), grey),
    painted(new THREE.CylinderGeometry(0.12, 0.13, 0.5, 10).translate(0, 0.25, 0), grey),
    painted(new THREE.CylinderGeometry(0.035, 0.04, ARM, 8).rotateZ(Math.PI / 2 - 0.12).translate(-ARM / 2, HEIGHT + 0.07, 0), grey),
    painted(new THREE.BoxGeometry(0.72, 0.09, 0.24).translate(-ARM - 0.2, HEIGHT + 0.15, 0), grey),
  ])!;
}

/** Street lamps. Returns a function that brings the real lights to a point. */
export function addStreetLamps(scene: THREE.Scene) {
  const poles: THREE.Matrix4[] = [];
  const pools: THREE.Matrix4[] = [];
  const heads: THREE.Vector3[] = [];
  eachApproach((_i, _j, heading, at) => {
    for (const along of [-35, -8.6]) {
      // At junctions, one lamp on every second corner is enough.
      if (along > -20 && heading % 2) continue;
      const p = at(along, HALF_ROAD + 0.65);
      const turn = (-heading * Math.PI) / 2;
      poles.push(new THREE.Matrix4().makeRotationY(turn).setPosition(p.x, 0.1, p.z));
      const head = at(along, HALF_ROAD + 0.65 - ARM - 0.2);
      heads.push(head.setY(HEIGHT + 0.15));
      pools.push(new THREE.Matrix4().makeRotationY(turn).setPosition(head.x, 0.03, head.z));
    }
  });
  scene.add(instanced(pole(), matt('#ffffff', { vertexColors: true, roughness: 0.5, metalness: 0.5 }), poles));

  const glow = new THREE.MeshBasicNodeMaterial();
  glow.colorNode = color('#ffd59a').mul(LIVE.lamps.mul(3.2).add(0.25));
  const glass = new THREE.BoxGeometry(0.6, 0.03, 0.19).translate(-ARM - 0.2, HEIGHT + 0.1, 0);
  scene.add(instanced(glass, glow, poles, false));

  const light = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const falloff = float(1).sub(positionLocal.xz.length().div(9)).max(0);
  light.colorNode = color('#ffb868').mul(falloff.mul(falloff)).mul(LIVE.lamps).mul(0.17);
  const spots = instanced(new THREE.CircleGeometry(9, 28).rotateX(-Math.PI / 2), light, pools, false);
  spots.renderOrder = 2;
  scene.add(spots);

  // The lights always exist, also by day with no strength: a new number of lights would stop the picture for a moment.
  const lights = Array.from({ length: REAL_LIGHTS }, () => {
    const l = new THREE.PointLight('#ffc27a', 0, 26, 1.7);
    scene.add(l);
    return l;
  });
  return (x: number, z: number) => {
    const near = heads
      .map((head) => ({ head, far: Math.hypot(head.x - x, head.z - z) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, REAL_LIGHTS);
    near.forEach(({ head, far }, n) => {
      lights[n].position.copy(head).setY(head.y - 0.25);
      // Lights fade before they jump to another lamp.
      lights[n].intensity = 55 * LIVE.lamps.value * Math.min(1, Math.max(0, (52 - far) / 14));
    });
  };
}
