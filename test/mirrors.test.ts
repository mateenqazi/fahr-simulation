import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { EYE } from '../src/render/car';
import { MirrorView } from '../src/render/car/MirrorView';
import { buildMirrors, REAR, REAR_CENTRE, SIDE } from '../src/render/car/mirrors';
import { ViewCamera } from '../src/render/ViewCamera';

const car = { x: 0, z: 0, speed: 0, heading: 0, steer: 0, reverse: false };
const mirrors = buildMirrors(EYE, new THREE.MeshBasicMaterial());
mirrors.inside.updateMatrixWorld();
mirrors.cameras.updateMatrixWorld();
const glass = mirrors.inside.children.filter((o): o is THREE.Mesh =>
  o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial && !!o.material.map);

describe('mirror fit and sightlines', () => {
  it('keeps the glass clear of its mounts and matches the lens to the aperture', () => {
    expect(glass).toHaveLength(3);
    for (const pane of glass) {
      const centre = pane.position.equals(REAR_CENTRE);
      const { w, h } = centre ? REAR : SIDE;
      const size = new THREE.Box3().setFromBufferAttribute(pane.geometry.attributes.position as THREE.BufferAttribute).getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(w, 5);
      expect(size.y).toBeCloseTo(h, 5);
      const camera = mirrors.cameras.children.find((c) => Math.sign(c.position.x) === (centre ? 0 : Math.sign(pane.position.x))) as THREE.PerspectiveCamera;
      expect(camera.aspect).toBeCloseTo(w / h);
      const normal = pane.getWorldDirection(new THREE.Vector3());
      const reflected = pane.position.clone().sub(EYE).normalize().reflect(normal);
      expect(reflected.dot(camera.getWorldDirection(new THREE.Vector3()))).toBeCloseTo(1, 5);
      for (const [x, y] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
        const target = pane.localToWorld(new THREE.Vector3(w * x, h * y, 0));
        const ray = new THREE.Raycaster(EYE, target.sub(EYE).normalize());
        expect(ray.intersectObject(mirrors.inside)[0]?.object.id).toBe(pane.id);
      }
    }
  });

  it('shows the corresponding adjacent lane in each side mirror', () => {
    for (const c of mirrors.cameras.children) {
      const side = Math.sign(c.position.x);
      if (!side) continue;
      const lane = (x: number) => new THREE.Vector3(x, 1, 10).project(c as THREE.Camera);
      expect(Math.abs(lane(3.5 * side).x)).toBeLessThan(1);
      expect(Math.abs(lane(-3.5 * side).x)).toBeGreaterThan(1);
    }
  });

  it('has the field of real mirrors: a blind spot beside the car, and little reduction inside', () => {
    const cameras = mirrors.cameras.children as THREE.PerspectiveCamera[];
    const wide = (c: THREE.PerspectiveCamera) => 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(c.fov / 2)) * c.aspect);
    for (const c of cameras) {
      const side = Math.sign(c.position.x);
      const { h } = side ? SIDE : REAR;
      const eye = (side ? c.position : REAR_CENTRE).distanceTo(EYE);
      const smaller = Math.tan(THREE.MathUtils.degToRad(c.fov / 2)) / (h / 2 / eye);
      if (!side) {
        expect(smaller).toBeLessThan(1.7);
        continue;
      }
      expect(THREE.MathUtils.radToDeg(wide(c))).toBeCloseTo(28.2, 0);
      expect(smaller).toBeLessThan(4.7);
      // The near front corner of a car in the next lane: 3.5 m between the middles, half of it 0.9 m
      const isSeen = (behind: number) => Math.abs(new THREE.Vector3(side * 2.6, 1, c.position.z + behind).project(c).x) < 1;
      expect(isSeen(2.8)).toBe(false);
      expect(isSeen(4)).toBe(true);
      // The rear corner of our own car stays as a narrow strip at the inner edge.
      const own = new THREE.Vector3(side * 0.9, 1, 2).project(c).x;
      expect(Math.abs(own)).toBeLessThan(1);
      expect(Math.abs(own)).toBeGreaterThan(0.8);
    }
  });

  it.each([[1280, 720], [1024, 768]])('frames the mirrors at %i by %i', (width, height) => {
    const view = new ViewCamera(), inset = new MirrorView(mirrors.right);
    view.resize(width, height);
    const follow = (look: number, mirror: boolean) => {
      view.follow(0.12, car, { look, mirror });
      inset.update(view.camera, true);
    };
    follow(0, false);
    expect(inset.group.visible).toBe(true);
    for (const pane of glass.filter((g) => g !== mirrors.right)) {
      const positions = pane.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const p = pane.localToWorld(new THREE.Vector3().fromBufferAttribute(positions, i)).project(view.camera);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(1);
      }
    }
    follow(0, true);
    const centre = REAR_CENTRE.clone().project(view.camera);
    expect(centre.x).toBeCloseTo(0);
    expect(centre.y).toBeCloseTo(0);
    follow(1, false);
    expect(inset.group.visible).toBe(false);
    inset.choice = 'always';
    inset.update(view.camera, true);
    expect(inset.group.visible).toBe(true);
    inset.update(view.camera, false);
    expect(inset.group.visible).toBe(false);
    inset.choice = 'off';
    follow(0, false);
    expect(inset.group.visible).toBe(false);
  });
});

it('keeps refreshing mirrors at 30 fps regardless of which frames are late', async () => {
  const { MirrorSchedule } = await import('../src/render/quality');
  for (const parity of [0, 1]) {
    const schedule = new MirrorSchedule();
    let last = 0;
    for (let frame = 1; frame <= 300; frame++) {
      const now = frame / 30;
      if (schedule.due(now, 'low', frame % 2 === parity)) last = now;
      expect(now - last).toBeLessThan(0.1);
    }
    expect(schedule.due(12, 'low', true)).toBe(true);
  }
});
