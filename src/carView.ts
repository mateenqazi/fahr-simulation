import * as THREE from 'three';
import { CAR, type CarState } from './car';

export const EYE = new THREE.Vector3(-0.37, 1.24, 0.3);

/** The car model with its cockpit. Forward is -z, right is +x. */
export function buildCar() {
  const group = new THREE.Group();
  const cabin = new THREE.Group();
  const shell = new THREE.Group();
  group.add(cabin, shell);

  const paint = new THREE.MeshStandardMaterial({ color: '#2d5f8b', roughness: 0.35, metalness: 0.3 });
  const plastic = new THREE.MeshLambertMaterial({ color: '#2b2e31' });
  const soft = new THREE.MeshLambertMaterial({ color: '#3a3d40' });
  const lining = new THREE.MeshLambertMaterial({ color: '#b5b1a8' });
  const glass = new THREE.MeshStandardMaterial({ color: '#1b2730', roughness: 0.1, metalness: 0.5 });
  const black = new THREE.MeshLambertMaterial({ color: '#16181a' });

  const box = (parent: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const beam = (a: THREE.Vector3, b: THREE.Vector3, thick: number, m: THREE.Material) => {
    const mesh = box(cabin, m, thick, thick, a.distanceTo(b), 0, 0, 0);
    mesh.position.lerpVectors(a, b, 0.5);
    mesh.lookAt(b);
    mesh.castShadow = false;
  };

  // Seen from the driver's seat
  const bonnet = box(cabin, paint, 1.6, 0.12, 1.15, 0, 0.82, -1.45);
  bonnet.rotation.x = -0.09;
  box(cabin, plastic, 1.62, 0.3, 0.5, 0, 0.76, -0.68);
  box(cabin, soft, 0.42, 0.1, 0.22, -0.37, 0.93, -0.56);
  box(cabin, soft, 0.3, 0.17, 0.03, 0.06, 0.94, -0.46);
  for (const s of [-1, 1]) {
    beam(new THREE.Vector3(0.8 * s, 0.9, -0.92), new THREE.Vector3(0.66 * s, 1.5, -0.2), 0.045, plastic);
    beam(new THREE.Vector3(0.66 * s, 1.5, -0.2), new THREE.Vector3(0.66 * s, 1.5, 1.3), 0.07, lining);
    beam(new THREE.Vector3(0.82 * s, 0.85, 0.62), new THREE.Vector3(0.68 * s, 1.5, 0.66), 0.1, plastic);
    beam(new THREE.Vector3(0.82 * s, 0.85, 1.75), new THREE.Vector3(0.66 * s, 1.5, 1.3), 0.12, plastic);
    box(cabin, plastic, 0.1, 0.5, 2.6, 0.82 * s, 0.66, 0.42);
    box(cabin, paint, 0.17, 0.12, 0.08, 0.97 * s, 0.97, -0.62);
  }
  box(cabin, lining, 1.36, 0.03, 1.5, 0, 1.54, 0.55);
  box(cabin, soft, 0.46, 0.62, 0.12, 0.37, 0.85, 0.55);
  box(cabin, soft, 1.4, 0.5, 0.14, 0, 0.75, 1.4);

  const wheel = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.016, 10, 40), black);
  wheel.add(rim);
  box(wheel, black, 0.34, 0.035, 0.02, 0, 0, 0);
  box(wheel, black, 0.035, 0.17, 0.02, 0, -0.09, 0);
  box(wheel, black, 0.11, 0.09, 0.04, 0, 0, 0);
  const column = new THREE.Group();
  column.position.set(-0.37, 0.9, -0.3);
  column.rotation.x = -0.4;
  column.add(wheel);
  cabin.add(column);

  const mirrorTarget = new THREE.WebGLRenderTarget(640, 180, { samples: 2 });
  mirrorTarget.texture.wrapS = THREE.RepeatWrapping;
  mirrorTarget.texture.repeat.x = -1;
  mirrorTarget.texture.offset.x = 1;
  const mirror = new THREE.Group();
  mirror.position.set(-0.03, 1.4, -0.46);
  const glassPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.0675), new THREE.MeshBasicMaterial({ map: mirrorTarget.texture, toneMapped: false }));
  glassPlate.position.z = 0.012;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.252, 0.08, 0.02), black);
  mirror.add(frame, glassPlate);
  mirror.lookAt(EYE);
  cabin.add(mirror);
  const mirrorCamera = new THREE.PerspectiveCamera(17, 640 / 180, 0.3, 300);
  mirrorCamera.position.set(0, 1.35, 1.2);
  mirrorCamera.rotation.y = Math.PI;
  group.add(mirrorCamera);

  // Seen from outside
  box(shell, paint, CAR.width, 0.55, CAR.length, 0, 0.6, 0);
  const top = box(shell, glass, 1.5, 0.5, 2.1, 0, 1.12, 0.3);
  top.scale.x = 0.98;
  box(shell, paint, 1.42, 0.06, 1.8, 0, 1.4, 0.3);
  const lamp = (color: string) => new THREE.MeshBasicMaterial({ color });
  const brake = lamp('#6d1410');
  const amber = [-1, 1].map(() => lamp('#5a3a10'));
  for (const s of [-1, 1]) {
    box(shell, lamp('#f4f1e2'), 0.36, 0.14, 0.05, 0.62 * s, 0.68, -2.1);
    box(shell, brake, 0.3, 0.14, 0.05, 0.58 * s, 0.72, 2.1);
    for (const z of [-2.1, 2.1]) box(shell, amber[s < 0 ? 0 : 1], 0.12, 0.14, 0.05, 0.81 * s, 0.7, z);
  }
  const wheels: THREE.Object3D[] = [];
  for (const z of [-CAR.wheelbase / 2, CAR.wheelbase / 2])
    for (const x of [-0.8, 0.8]) {
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 22).rotateZ(Math.PI / 2), black);
      tyre.position.set(x, 0.32, z);
      tyre.castShadow = true;
      shell.add(tyre);
      if (z < 0) wheels.push(tyre);
    }

  return {
    group,
    update(car: CarState, inside: boolean, braking: boolean, signal: number, blink: boolean) {
      group.position.set(car.x, 0, car.z);
      group.rotation.y = -car.heading;
      cabin.visible = inside;
      shell.visible = !inside;
      wheel.rotation.z = -car.steer * 6;
      wheels.forEach((w) => (w.rotation.y = -car.steer));
      brake.color.set(braking ? '#ff2a1c' : '#6d1410');
      amber.forEach((m, n) => m.color.set(blink && signal === (n ? 1 : -1) ? '#ffa51e' : '#5a3a10'));
    },
    renderMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
      const was = [cabin.visible, shell.visible];
      cabin.visible = shell.visible = false;
      renderer.setRenderTarget(mirrorTarget);
      renderer.render(scene, mirrorCamera);
      renderer.setRenderTarget(null);
      [cabin.visible, shell.visible] = was;
    },
  };
}
