import * as THREE from 'three';
import { canvasTexture } from '../materials';

function addSky(scene: THREE.Scene) {
  const sky = canvasTexture(4, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#3f7fc0');
    g.addColorStop(0.42, '#a9cbe4');
    g.addColorStop(0.52, '#dfe8ea');
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 256);
  });
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.fog = new THREE.Fog('#d6e2e8', 90, 380);
}

/** Sky, fog and sun. Returns a function that keeps the shadows around a point. */
export function addDaylight(scene: THREE.Scene) {
  addSky(scene);
  scene.add(new THREE.HemisphereLight('#dcebfa', '#7f7a68', 1.9));
  const sun = new THREE.DirectionalLight('#fff0d6', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 1, far: 220 });
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  return (x: number, z: number) => {
    // Whole steps keep the shadow edges from flickering.
    const sx = Math.round(x / 4) * 4;
    const sz = Math.round(z / 4) * 4;
    sun.position.set(sx + 45, 90, sz + 60);
    sun.target.position.set(sx, 0, sz);
  };
}
