import { expect, it } from 'vitest';
import { FirstDrive } from '../src/core/learning/firstDrive';

it('requires a new turn after observation and a sustained stop beyond the junction', () => {
  const guide = new FirstDrive();
  const state = { parked: false, speed: 5, centred: true, mirror: false, signal: true,
    shoulder: true, turns: 1, braking: false, clear: false };
  for (let i = 0; i < 6; i++) guide.update(1, state);
  expect(guide.step).toBe(3);
  state.mirror = true;
  for (let i = 0; i < 5; i++) guide.update(1, state);
  expect(guide.step).toBe(6);
  guide.update(1, { ...state, turns: 2 });
  state.speed = 0;
  state.braking = true;
  guide.update(2, state);
  expect(guide.done).toBe(false);
  state.clear = true;
  guide.update(0.5, state);
  expect(guide.done).toBe(false);
  guide.update(0.5, state);
  expect(guide.done).toBe(true);
});
