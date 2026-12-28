import * as THREE from 'three/webgpu';
import { cameraPosition, color, cross, float, hash, instanceIndex, mix, mod, positionLocal, positionWorld, sin, smoothstep, step, uv, vec3 } from 'three/tsl';
import { LIVE } from './conditions';

const AREA = 26;
const HEIGHT = 11;
/** Metres */
const DROP = { w: 0.011, h: 0.5 };

/** Falling rain around the camera, or snow: the same small plates, but round, slow and drifting. The graphics card moves them. */
export function addRain(scene: THREE.Scene) {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const number = (k: number) => hash(instanceIndex.add(k * 7919));
  const wrap = (p: ReturnType<typeof number>, middle: typeof cameraPosition.x) => mod(p.mul(AREA).sub(middle), AREA).sub(AREA / 2).add(middle);
  const isSnow = step(0.001, LIVE.snow);
  // Flakes fall with about 1 to 1.6 metres in a second.
  const speed = mix(number(4).mul(2.5).add(9), number(4).mul(0.6).add(1), isSnow);
  const drift = (k: number) => sin(LIVE.time.mul(number(k).mul(0.8).add(0.5)).add(number(k + 1).mul(6.3))).mul(0.35).mul(isSnow);
  const place = vec3(
    wrap(number(1), cameraPosition.x).add(drift(5)),
    mod(number(2).mul(HEIGHT).sub(LIVE.time.mul(speed)), HEIGHT),
    wrap(number(3), cameraPosition.z).add(drift(7)),
  );
  const toCamera = cameraPosition.sub(place).mul(vec3(1, 0, 1)).normalize();
  const right = cross(vec3(0, 1, 0), toCamera);
  // A plate is made for a drop, 1.1 by 50 cm; a flake is 1.5 to 3 cm wide, larger than a real one, as single ones could not be seen.
  const flake = number(9).mul(0.015).add(0.015);
  const across = mix(float(1), flake.div(DROP.w), isSnow), along = mix(float(1), flake.div(DROP.h), isSnow);
  material.positionNode = place.add(right.mul(positionLocal.x).mul(across)).add(vec3(isSnow.oneMinus().mul(0.05), 1, isSnow.oneMinus().mul(0.02)).mul(positionLocal.y).mul(along));
  material.colorNode = mix(color('#c3d0dc'), color('#f4f7fa'), isSnow).mul(LIVE.lamps.mul(-0.5).add(1));
  // No drops inside the car.
  material.opacityNode = smoothstep(2.2, 4, positionWorld.sub(cameraPosition).length()).mul(mix(float(0.24), smoothstep(0.5, 0.2, uv().sub(0.5).length()).mul(0.85), isSnow));
  const rain = new THREE.InstancedMesh(new THREE.PlaneGeometry(DROP.w, DROP.h), material, 3500);
  const same = new THREE.Matrix4();
  for (let k = 0; k < rain.count; k++) rain.setMatrixAt(k, same);
  rain.frustumCulled = false;
  rain.renderOrder = 4;
  scene.add(rain);
  return rain;
}
