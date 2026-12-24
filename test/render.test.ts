import { describe, expect, it } from 'vitest';
import { QualityControl } from '../src/render/quality';
import { Suspension } from '../src/render/Suspension';

const run = (q: QualityControl, fps: number, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / fps) q.measure(1 / fps);
};

describe('graphics quality', () => {
  it('goes down on a slow computer until it is lowest', () => {
    const q = new QualityControl('auto');
    run(q, 20, 20);
    expect(q.level.quality).toBe('low');
  });
  it('goes up on a fast computer', () => {
    const q = new QualityControl('auto');
    run(q, 60, 60);
    expect(q.level.quality).toBe('high');
  });
  it('does not climb again to a level that was too slow', () => {
    const q = new QualityControl('auto');
    run(q, 20, 1.6);
    const { pixels } = q.level;
    run(q, 60, 60);
    expect(q.level.pixels).toBe(pixels);
  });
  it('keeps a level that the person has chosen, and ignores long breaks', () => {
    const q = new QualityControl('high');
    run(q, 10, 20);
    expect(q.level.quality).toBe('high');
    const auto = new QualityControl('auto');
    const before = auto.level;
    for (let k = 0; k < 20; k++) auto.measure(3);
    expect(auto.level).toBe(before);
  });
});

describe('suspension', () => {
  const car = { x: 0, z: 0, heading: 0, speed: 10, steer: 0, reverse: false };
  it('dips when braking and comes back to rest', () => {
    const s = new Suspension();
    const c = { ...car };
    for (let k = 0; k < 60; k++) s.update(1 / 60, c);
    for (let k = 0; k < 20; k++) s.update(1 / 60, { ...c, speed: (c.speed -= 0.12) });
    expect(s.pitch).toBeLessThan(-0.01);
    for (let k = 0; k < 240; k++) s.update(1 / 60, { ...c, speed: 0 });
    expect(Math.abs(s.pitch)).toBeLessThan(0.002);
    expect(Math.abs(s.bounce)).toBeLessThan(0.001);
  });
  it('leans in a curve and stays calm when the picture is slow', () => {
    const s = new Suspension();
    for (let k = 0; k < 60; k++) s.update(0.1, { ...car, steer: 0.1 });
    expect(s.roll).toBeGreaterThan(0.01);
    expect(s.roll).toBeLessThan(0.08);
  });
});
