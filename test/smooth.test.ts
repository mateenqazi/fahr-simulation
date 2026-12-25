import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { Drive } from '../src/app/Drive';
import { Sky } from '../src/render/sky';

vi.mock('../src/audio', () => ({ tick: () => {} }));

const EYES = { look: 0 as const, mirror: false };
const REST = { throttle: 0, brake: 0, steer: 0, handbrake: false };

describe('even movement', () => {
  it('shows the car and the others at the same moment, whatever the time between two pictures', () => {
    const drive = new Drive('free');
    drive.car.handbrake = false;
    drive.car.speed = 10;
    let before = { ...drive.shown };
    // Pictures come after 16.7 ms, but the clock is not exact: two steps fit in, or one, or three.
    for (const dt of [0.0167, 0.0151, 0.0184, 0.0083, 0.0251, 0.0167, 0.0149, 0.0186, 0.002, 0.0167].flatMap((d) => [d, d])) {
      drive.update(dt, REST as never, EYES);
      const now = { ...drive.shown };
      const way = Math.hypot(now.x - before.x, now.z - before.z);
      // The very first picture starts one step late.
      if (before.x !== drive.car.x || before.z !== drive.car.z) expect(Math.abs(way / now.speed - dt)).toBeLessThan(drive.exam.time < 0.02 ? 0.009 : 0.0004);
      expect(Math.hypot(drive.car.x - now.x, drive.car.z - now.z) / now.speed).toBeCloseTo(drive.behind, 3);
      before = now;
    }
  });
  it('does not slide when the car is put somewhere else', () => {
    const drive = new Drive('free');
    drive.update(0.02, REST as never, EYES);
    drive.car.x += 50;
    expect(drive.shown.x).toBe(drive.car.x);
  });
});

describe('steady shadows', () => {
  it('moves the shadow area by whole pixels of the shadow picture', () => {
    const scene = new THREE.Scene();
    const sky = new Sky(scene);
    const sun = scene.children.find((o) => o instanceof THREE.DirectionalLight) as THREE.DirectionalLight;
    const camera = new THREE.PerspectiveCamera();
    const pixel = 120 / sun.shadow.mapSize.width;
    const seen = new THREE.Matrix4();
    for (let k = 0; k < 40; k++) {
      camera.position.set(812.3 + k * 0.137, 1.2, -455.1 + k * 0.211);
      camera.rotation.y = k * 0.07;
      camera.updateMatrixWorld();
      sky.follow(camera);
      seen.lookAt(sun.position, sun.target.position, new THREE.Vector3(0, 1, 0)).transpose();
      const at = sun.target.position.clone().applyMatrix4(seen);
      for (const v of [at.x, at.y]) expect(Math.abs(v / pixel - Math.round(v / pixel))).toBeLessThan(1e-3);
      expect(Math.hypot(sun.target.position.x - camera.position.x, sun.target.position.z - camera.position.z)).toBeLessThan(29);
    }
  });
});

describe('pictures without flicker', () => {
  // These settings are easily lost when two branches change the same lines. Without them, the picture flickers again.
  const has = (file: string, text: string) => expect(readFileSync(file, 'utf8'), file).toContain(text);
  it('keeps the settings against flickering', () => {
    has('src/render/View.ts', 'reversedDepthBuffer: true');
    has('src/app/Game.ts', 'shown: car');
    has('src/render/View.ts', 'LIVE.motion.value.set(Math.sin(car.heading)');
    has('src/render/surfaces/groundMaterial.ts', '.grad(');
    for (const name of ['trees', 'signs', 'laneArrows']) has(`src/render/town/${name}.ts`, 'alphaToCoverage');
  });
  it('does not move the shadows of the view from above', () => {
    const scene = new THREE.Scene();
    const sky = new Sky(scene);
    const sun = scene.children.find((o) => o instanceof THREE.DirectionalLight) as THREE.DirectionalLight;
    const camera = new THREE.PerspectiveCamera();
    sky.follow(camera, { x: 100, z: 50 });
    const before = sun.position.clone();
    camera.position.set(30, 60, 20);
    sky.follow(camera, { x: 100, z: 50 });
    expect(sun.position.distanceTo(before)).toBe(0);
    expect(sun.shadow.camera.right).toBe(205);
    sky.follow(camera);
    expect(sun.shadow.camera.right).toBe(60);
  });
});
