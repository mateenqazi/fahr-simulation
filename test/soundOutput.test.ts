import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Motion } from '../src/core/car/dynamics';
import { PRACTICE_TOWN } from '../src/core/town';

interface Node {
  kind: string; to: unknown[]; buffer: { duration: number } | null;
  gain: Param; pan: Param; frequency: Param; threshold: Param; knee: Param; ratio: Param;
}
type Param = ReturnType<typeof param>;

function param() {
  const p = { value: 0, setTargetAtTime: (v: number) => void (p.value = v), setValueAtTime: (v: number) => void (p.value = v), linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} };
  return p;
}
/** Silence with everything that a real buffer has, at 100 samples a second */
const sound = (numberOfChannels: number, length: number) => ({ duration: length / 100, sampleRate: 100, numberOfChannels, length, getChannelData: () => new Float32Array(length) });
/** A sound card whose nodes remember where they lead to */
function fakeContext() {
  const nodes: Node[] = [];
  const make = (kind: string) => {
    const node = {
      kind, to: [] as unknown[], type: '', loop: false, buffer: null, onended: null,
      gain: param(), pan: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
      connect(next: unknown) { node.to.push(next); return next; }, disconnect() {}, start() {}, stop() {},
    };
    nodes.push(node);
    return node;
  };
  const destination = { kind: 'destination', to: [] as unknown[] };
  const ctx = {
    currentTime: 0, sampleRate: 100, destination, resume: async () => {},
    createGain: () => make('gain'), createBiquadFilter: () => make('filter'), createStereoPanner: () => make('pan'), createDynamicsCompressor: () => make('limiter'),
    createBufferSource: () => make('source'), createOscillator: () => make('source'),
    createBuffer: (channels: number, n: number) => sound(channels, n), decodeAudioData: async () => sound(1, 700),
  };
  return { ctx, nodes, destination };
}

const CAR = { x: 0, z: 0, heading: 0, speed: 0, size: { length: 4, width: 1.8 } };
const DAY = { daytime: 'day', weather: 'clear' } as const;
const at = (x: number, z: number, more = {}) => ({ ...CAR, x, z, ...more });

/** The sounds keep their nodes, so every test has a fresh copy of them. */
async function setup() {
  vi.resetModules();
  const fake = fakeContext();
  vi.stubGlobal('AudioContext', class { constructor() { return fake.ctx; } });
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  const audio = await import('../src/audio');
  audio.startSound();
  const limiter = () => fake.nodes.find((n) => n.kind === 'limiter')!;
  return { ...fake, audio, limiter };
}
beforeEach(() => void vi.unstubAllGlobals());

describe('the way out', () => {
  it('leads every sound through the one limiter', async () => {
    const { audio, nodes, ctx, destination, limiter } = await setup();
    const { entrySound, prepareEntrySound } = await import('../src/audio/entry');
    prepareEntrySound();
    const tram = at(10, -5, { speed: 0, model: 'tram' });
    const drive = () => audio.streetSound(CAR, [tram], DAY, true, undefined, PRACTICE_TOWN, 0);
    drive();
    await vi.waitFor(() => { entrySound(0); 
      // The door as it is in its file, and the street, whose end was laid over its beginning
      expect(nodes.filter((n) => n.buffer?.duration === 7)).toHaveLength(1);
      expect(nodes.filter((n) => n.buffer?.duration === 6.6)).toHaveLength(1);
    });
    ctx.currentTime = 20;
    tram.speed = 3;
    drive();
    audio.engineSound(14, 0.5, true, { rpm: 2000, load: 0.5, paving: 'cobble', stones: 1 } as unknown as Motion);
    audio.impactSound(1, true, 'post');
    audio.rainSound(true);
    audio.sirenSound(at(0, 40), CAR);
    audio.tick(true);
    audio.warn();
    /** All ways from here to their end; one that ends in the setting of another node makes no sound itself. */
    const ways = (node: Node, seen: string[] = []): string[][] =>
      node.to?.length ? node.to.flatMap((next) => ways(next as Node, [...seen, node.kind])) : [[...seen, node.kind ?? 'setting']];
    const sources = nodes.filter((n) => n.kind === 'source');
    expect(sources.length).toBeGreaterThan(15);
    expect(nodes.filter((n) => n.kind === 'limiter')).toHaveLength(1);
    // Only the limiter's own level leads to the loudspeaker.
    expect(nodes.filter((n) => n.to.includes(destination))).toEqual(limiter().to);
    for (const way of sources.flatMap((source) => ways(source)).filter((w) => !w.includes('setting'))) {
      expect(way).toContain('limiter');
      expect(way[way.length - 1]).toBe('destination');
    }
  });

  it('keeps normal levels and holds a crash below full level', async () => {
    const { audio, limiter } = await setup();
    audio.tick(true);
    const { threshold, ratio, knee } = limiter();
    const level = (limiter().to[0] as { gain: { value: number } }).gain.value;
    const db = (v: number) => 20 * Math.log10(v);
    /** The curve of the Web Audio standard with a hard knee, and its own gain of 0.6 of the reduction at full level */
    const curve = (input: number) => (input <= threshold.value ? input : threshold.value + (input - threshold.value) / ratio.value);
    const out = (peak: number) => curve(db(peak)) - 0.6 * curve(0) + db(level);
    expect(knee.value).toBe(0);
    // The loudest normal driving, on cobbles, was calculated at -11.3 dBFS.
    for (const normal of [-30, -16, -11.3]) expect(out(10 ** (normal / 20))).toBeCloseTo(normal, 5);
    // Cobbles, the largest jolt and an impact with glass add up to about 1.4.
    expect(out(1.4)).toBeLessThan(-3);
  });
});

describe('the siren', () => {
  const siren = async () => {
    const all = await setup();
    all.audio.sirenSound(at(0, 40), CAR, false);
    const [filter, gain, pan] = ['filter', 'gain', 'pan'].map((kind) => all.nodes.find((n) => n.kind === kind && !n.to.includes(all.destination))!);
    const tone = all.nodes.find((n) => n.kind === 'source')!;
    return { ...all, heard: () => ({ hz: tone.frequency.value, cutoff: filter.frequency.value, gain: gain.gain.value, side: pan.pan.value }) };
  };

  it('comes from the side of the vehicle, seen from the driver', async () => {
    const { audio, heard } = await siren();
    const side = (x: number, z: number, heading = 0) => { audio.sirenSound(at(x, z), at(0, 0, { heading }), false); return heard().side; };
    expect(side(20, 0)).toBeCloseTo(1);
    expect(side(-20, 0)).toBeCloseTo(-1);
    expect(side(0, 20)).toBeCloseTo(0);
    expect(side(20, 0, Math.PI)).toBeCloseTo(-1);
  });

  it('is as loud as before straight behind, and quieter inside, behind houses and far away', async () => {
    const { audio, heard } = await siren();
    const loud = (z: number, inside: boolean, blocked?: () => boolean) => { audio.sirenSound(at(0, z), CAR, inside, blocked); return heard(); };
    const open = loud(40, false);
    // The panner gives each ear 0.71 of it.
    expect(open.gain * Math.SQRT1_2).toBeCloseTo((1 - 40 / 180) ** 2 * 0.07);
    expect(loud(40, true).gain).toBeLessThan(open.gain);
    expect(loud(40, true).cutoff).toBeLessThan(open.cutoff);
    expect(loud(40, false, () => true).gain).toBeLessThan(open.gain / 3);
    expect(loud(40, false, () => true).cutoff).toBeLessThan(open.cutoff);
    expect(loud(120, false).gain).toBeLessThan(open.gain);
    expect(loud(181, false).gain).toBe(0);
    loud(40, false);
    audio.sirenSound();
    expect(heard().gain).toBe(0);
  });

  it('is higher when it comes and lower when it has passed', async () => {
    const { audio, heard } = await siren();
    const tone = (z: number) => { audio.sirenSound(at(0, z, { speed: 20 }), CAR, false); return heard().hz; };
    // It drives towards negative z; 20 m/s against 343 m/s.
    expect(tone(40)).toBeCloseTo(435 * 343 / 323, 3);
    expect(tone(-40)).toBeCloseTo(435 * 343 / 363, 3);
    // Two cars side by side at the same speed hear no change.
    audio.sirenSound(at(0, 40, { speed: 20 }), at(0, 0, { speed: 20 }), false);
    expect(heard().hz).toBeCloseTo(435);
  });
});

it('shifts passing cars and trams in the same way', async () => {
  for (const model of ['car', 'tram']) {
    const { audio, nodes } = await setup();
    const pitch = (z: number) => {
      audio.streetSound(CAR, [at(3, z, { speed: 12, model })], DAY, false, undefined, PRACTICE_TOWN, 0);
      return nodes.filter((n) => n.kind === 'filter').map((n) => n.frequency.value);
    };
    const [coming, gone] = [pitch(15), pitch(-15)];
    // The passing traffic hears every vehicle, the rails only the tram; wind and voices change by chance.
    const ratios = coming.map((hz, n) => hz / gone[n]);
    const expected = (343 + 12 * 15 / Math.hypot(3, 15)) / (343 - 12 * 15 / Math.hypot(3, 15));
    expect(ratios.filter((r) => Math.abs(r - expected) < 1e-9)).toHaveLength(model === 'tram' ? 2 : 1);
  }
});

it('has a louder engine and rain in the view from outside, and the same as before inside', async () => {
  const { audio, nodes } = await setup();
  const motion = { rpm: 2000, load: 0.5 } as unknown as Motion;
  const gains = () => nodes.filter((n) => n.kind === 'gain').map((n) => n.gain.value);
  const heard = (inside?: boolean) => {
    audio.engineSound(14, 0.5, true, motion, false, inside);
    audio.rainSound(true, inside);
    return gains();
  };
  const cabin = heard();
  expect(cabin).toContain(0.028 + 0.5 * 0.04);
  expect(cabin).toContain(0.045);
  expect(heard(true)).toEqual(cabin);
  const outside = heard(false);
  expect(outside[cabin.indexOf(0.048)]).toBeGreaterThan(0.048);
  expect(outside[cabin.indexOf(0.045)]).toBeGreaterThan(0.045);
});
