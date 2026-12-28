import { readFileSync, statSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { audioContext } from '../src/audio/context';
import { TOUCHES, touchSound } from '../src/audio/touch';
import { ViewCamera } from '../src/render/ViewCamera';

vi.mock('../src/audio/context', () => ({ audioContext: vi.fn() }));

it('plays button sounds in the key of the song, and much quieter than it', () => {
  for (const { notes, level } of Object.values(TOUCHES)) {
    // C, D, E, G and A as steps above A
    for (const [pitch] of notes) expect([0, 3, 5, 7, 10]).toContain(((Math.round(12 * Math.log2(pitch / 440)) % 12) + 12) % 12);
    expect(level).toBeLessThan(0.1);
  }
});

it('makes no sound before the browser allows one, and only clicks wait for it', () => {
  const start = vi.fn();
  const param = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
  const node = () => ({ gain: param, frequency: { value: 0 }, connect: (next: unknown) => next, disconnect() {}, start, stop() {} });
  vi.mocked(audioContext).mockReturnValue(null);
  touchSound('choose');
  const ctx = { state: 'suspended', currentTime: 0, destination: node(), createGain: node, createOscillator: node };
  vi.mocked(audioContext).mockReturnValue(ctx as unknown as AudioContext);
  touchSound('over');
  expect(start).not.toHaveBeenCalled();
  touchSound('choose');
  expect(start).toHaveBeenCalledTimes(4);
});

it('turns the film softly to the side of the mouse and back', () => {
  const view = new ViewCamera();
  view.resize(1600, 900);
  const sight = { eye: { x: 0, y: 2, z: 0 }, aim: { x: 0, y: 2, z: -10 }, fov: 40 };
  const turn = (x: number, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) view.look(1 / 60, { x, y: 0 });
    view.film(sight);
    return view.camera.rotation.y;
  };
  expect(turn(0, 1)).toBeCloseTo(0);
  const first = turn(1, 1 / 60);
  const right = turn(1, 3);
  // Three.js turns to the right with negative angles.
  expect(right).toBeLessThan(-0.03);
  expect(right).toBeGreaterThan(-0.05);
  expect(Math.abs(first)).toBeLessThan(Math.abs(right) / 10);
  expect(turn(0, 4)).toBeCloseTo(0, 3);
});

it('ships the song that the project has composed itself', () => {
  expect(statSync('public/audio/frankfurt.m4a').size).toBeLessThan(3_000_000);
  expect(readFileSync('CREDITS.md', 'utf8')).toContain('public/audio/frankfurt.m4a');
});
