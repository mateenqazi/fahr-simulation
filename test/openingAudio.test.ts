import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { FADES, LEVEL, openingMusic } from '../src/audio/opening';
import { entrySound, prepareEntrySound, stopEntrySound } from '../src/audio/entry';
import { audioContext } from '../src/audio/context';
import { ENTRY_DURATION } from '../src/core/entry';

vi.mock('../src/audio/context', () => ({ audioContext: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('keeps the loading theme through the menu and fades it out on entry', async () => {
  vi.useFakeTimers();
  const song = { paused: true, volume: 1, play: vi.fn(async () => { song.paused = false; }), pause: () => { song.paused = true; } };
  const dataset = { screen: 'loading' };
  let update!: () => void;
  vi.stubGlobal('Audio', class { constructor() { return song; } });
  vi.stubGlobal('MutationObserver', class { constructor(fn: () => void) { update = fn; } observe() {} });
  vi.stubGlobal('document', { body: { dataset }, querySelectorAll: () => [], addEventListener() {} });
  openingMusic();
  // It never begins with a jump.
  expect(song.volume).toBe(0);
  await vi.advanceTimersByTimeAsync(FADES.in * 1000 + 60);
  expect(song.volume).toBeCloseTo(LEVEL);
  dataset.screen = 'menu';
  update();
  expect(song.play).toHaveBeenCalledTimes(1);
  dataset.screen = 'entry';
  update();
  expect(song.paused).toBe(false);
  await vi.advanceTimersByTimeAsync(FADES.drive * 500);
  expect(song.volume).toBeGreaterThan(0.1);
  expect(song.volume).toBeLessThan(LEVEL * 0.7);
  await vi.advanceTimersByTimeAsync(FADES.drive * 500 + 60);
  expect(song.paused).toBe(true);
  expect(song.volume).toBe(0);
});

it('resumes at the current frame and disconnects on skip', async () => {
  const start = vi.fn(), stop = vi.fn(), disconnect = vi.fn();
  const ctx = { currentTime: 0, createBufferSource: () => ({ start, stop, disconnect, connect() {} }),
    decodeAudioData: async () => ({ duration: ENTRY_DURATION }) };
  vi.mocked(audioContext).mockReturnValue(ctx as unknown as AudioContext);
  vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }));
  prepareEntrySound();
  await vi.waitFor(() => { entrySound(1.2); expect(start).toHaveBeenCalledWith(0, 1.2); });
  ctx.currentTime += 0.05;
  entrySound(1.25);
  expect(start).toHaveBeenCalledTimes(1);
  stopEntrySound();
  ctx.currentTime += 3;
  entrySound(1.3);
  expect(start).toHaveBeenLastCalledWith(0, 1.3);
  stopEntrySound();
  expect(disconnect).toHaveBeenCalledTimes(2);
  expect(stop).toHaveBeenCalledTimes(2);
});

it('places the latch and door close on the animation timeline', () => {
  const wav = readFileSync('public/audio/entry.wav');
  const header = new TextDecoder('latin1').decode(wav.subarray(0, 4096));
  const data = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const rate = data.getUint32(header.indexOf('fmt ') + 12, true);
  const offset = header.indexOf('data') + 8;
  const amplitude = (sample: number) => Math.abs(data.getInt16(offset + sample * 2, true));
  expect((wav.length - offset) / 2 / rate).toBeCloseTo(ENTRY_DURATION);
  const peak = (from: number, to: number) => {
    let best = 0;
    for (let i = Math.round(from * rate); i < to * rate; i++)
      if (amplitude(i) > amplitude(best)) best = i;
    return best / rate;
  };
  expect(Math.abs(peak(0, 2.24) - 1.18)).toBeLessThan(0.1);
  expect(Math.abs(peak(4.22, 5.42) - 4.97)).toBeLessThan(0.1);
});
