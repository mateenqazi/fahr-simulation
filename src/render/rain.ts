import * as THREE from 'three/webgpu';
import { cameraPosition, color, cross, hash, instanceIndex, mod, positionLocal, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { LIVE } from './conditions';

const AREA = 26;
const HEIGHT = 11;

/** Falling rain around the camera. The graphics card moves the drops. */
export function addRain(scene: THREE.Scene) {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const number = (k: number) => hash(instanceIndex.add(k * 7919));
  const wrap = (p: ReturnType<typeof number>, middle: typeof cameraPosition.x) => mod(p.mul(AREA).sub(middle), AREA).sub(AREA / 2).add(middle);
  const speed = number(4).mul(2.5).add(9);
  const place = vec3(
    wrap(number(1), cameraPosition.x),
    mod(number(2).mul(HEIGHT).sub(LIVE.time.mul(speed)), HEIGHT),
    wrap(number(3), cameraPosition.z),
  );
  const toCamera = cameraPosition.sub(place).mul(vec3(1, 0, 1)).normalize();
  const right = cross(vec3(0, 1, 0), toCamera);
  material.positionNode = place.add(right.mul(positionLocal.x)).add(vec3(0.05, 1, 0.02).mul(positionLocal.y));
  material.colorNode = color('#c3d0dc').mul(LIVE.lamps.mul(-0.5).add(1));
  // No drops inside the car.
  material.opacityNode = smoothstep(2.2, 4, positionWorld.sub(cameraPosition).length()).mul(0.24);
  const rain = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.011, 0.5), material, 3500);
  const same = new THREE.Matrix4();
  for (let k = 0; k < rain.count; k++) rain.setMatrixAt(k, same);
  rain.frustumCulled = false;
  rain.renderOrder = 4;
  scene.add(rain);
  return rain;
}
