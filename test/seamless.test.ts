import { expect, it } from 'vitest';
import { seamless } from '../src/audio/street';

/** A sound file in memory, as the browser gives it after reading */
const sound = (channels: Float32Array[], sampleRate = 100) => ({ numberOfChannels: channels.length, length: channels[0].length, sampleRate, getChannelData: (c: number) => channels[c] }) as unknown as AudioBuffer;
const ctx = { createBuffer: (count: number, length: number, rate: number) => sound(Array.from({ length: count }, () => new Float32Array(length)), rate) };

it('makes a loop without a jump or a silent moment at its seam', () => {
  const wave = (n: number) => Math.sin(n / 5);
  const file = Float32Array.from({ length: 1000 }, (_, n) => (n < 3 || n > 997 ? 0 : wave(n)));
  const loop = seamless(ctx, sound([file, file]));
  expect([loop.numberOfChannels, loop.length]).toEqual([2, 960]);
  const data = loop.getChannelData(1);
  // What comes first is what came after the last sample in the recording.
  expect(data[0]).toBeCloseTo(wave(960), 5);
  expect(Math.abs(data[0] - data[959])).toBeLessThan(0.21);
  expect(data[500]).toBeCloseTo(wave(500), 5);
});
