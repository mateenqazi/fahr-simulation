import * as THREE from 'three/webgpu';
import type { Entry } from '../../../core/entry';
import { matt } from '../../materials';

const centre = new THREE.Vector3(-0.151, 0.694, -0.423);
const angle = new THREE.Euler(-0.42, -0.22, 0, 'YXZ');
const travel = (press: number) => 0.022 - 0.005 * press;

/** Use the same point for the switch face and the driver's fingertip. */
export function ignitionAt(press: number) {
  return new THREE.Vector3(0, 0, travel(press) + 0.005).applyEuler(angle).add(centre);
}

export function buildIgnition() {
  const group = new THREE.Group();
  group.position.copy(centre);
  group.rotation.copy(angle);
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.038, 48)
    .rotateX(Math.PI / 2).translate(0, 0, -0.006), matt('#262c30'));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.002, 10, 48),
    matt('#bc9d78', { metalness: 0.75, roughness: 0.32 }));
  rim.position.z = 0.014;
  const key = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.014, 48)
    .rotateX(Math.PI / 2).translate(0, 0, -0.007), matt('#0e1418'));
  const glow = new THREE.MeshBasicMaterial({ fog: false });
  const symbol = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0015, 8, 36, Math.PI * 1.65)
    .rotateZ(Math.PI * 0.675).translate(0, -0.001, 0.001), glow);
  key.add(symbol, new THREE.Mesh(new THREE.CapsuleGeometry(0.0015, 0.01, 3, 8).translate(0, 0.007, 0.001), glow));
  group.add(bezel, rim, key);
  return {
    group,
    update(entry?: Entry) {
      key.position.z = travel(entry?.press ?? 0);
      glow.color.set(entry && !entry.running ? '#ffad57' : '#72f7d8');
    },
  };
}
