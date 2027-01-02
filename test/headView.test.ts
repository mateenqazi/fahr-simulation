import { expect, it } from 'vitest';
import { HeadTracker, USUAL } from '../src/core/observation/headPose';
import { ViewCamera } from '../src/render/ViewCamera';

const car = { x: 0, z: 0, heading: 0, speed: 0, steer: 0, reverse: false };
const forward = { look: 0, mirror: false };

function pose(yaw: number, pitch: number) {
  const tracker = new HeadTracker({ ...USUAL, neutral: { yaw: 4, pitch: -2 } });
  const reading = tracker.read({ at: 1, faces: 1, confidence: 1, yaw: yaw + 4, pitch: pitch - 2 });
  expect(reading.gaze).toBe('forward');
  return tracker.cockpitTurn();
}

it('turns the actual cockpit right and up, or left and down, before exam dwell', () => {
  const view = new ViewCamera();
  view.follow(0, car, forward);
  const road = view.camera.rotation.x;
  for (const sign of [1, -1]) {
    view.reset();
    view.follow(1 / 60, car, { ...forward, head: pose(sign * 12, sign * 8) });
    expect(-view.camera.rotation.y * sign).toBeGreaterThan(0);
    expect((view.camera.rotation.x - road) * sign).toBeGreaterThan(0);
  }
});

it('centres around calibration, limits travel and responds proportionally', () => {
  expect(pose(4, 2)).toEqual({ right: 0, up: 0 });
  expect(pose(10, 0).right).toBeLessThan(pose(20, 0).right);
  expect(pose(-80, 60)).toEqual({ right: -1, up: 1 });
  expect(pose(80, -60)).toEqual({ right: 1, up: -1 });
});

it('follows at equal speed across frame rates, respects reduced motion and eases back on loss', () => {
  const turn = (fps: number, calm = false) => {
    const view = new ViewCamera();
    const head = pose(32, 12);
    for (let i = 0; i < fps / 5; i++) view.follow(1 / fps, car, { ...forward, head, calm });
    return view;
  };
  const view = turn(60);
  expect(view.camera.rotation.y).toBeCloseTo(turn(30).camera.rotation.y, 6);
  expect(Math.abs(turn(60, true).camera.rotation.y)).toBeLessThan(Math.abs(view.camera.rotation.y));
  view.follow(1 / 60, car, forward);
  expect(view.camera.rotation.y).toBeLessThan(0);
  for (let i = 0; i < 60; i++) view.follow(1 / 60, car, forward);
  expect(view.camera.rotation.y).toBeCloseTo(0, 3);
});
