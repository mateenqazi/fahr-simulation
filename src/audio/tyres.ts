import type { Motion } from '../core/car/dynamics';
import type { RoadSurface } from '../core/town';
import { audioContext } from './context';
import { outputOf } from './output';

interface Rumble {
  /** Volume at 50 km/h */
  loud: number;
  /** Metres between two joints, which give the noise its rhythm */
  joint: number;
  /** Middle of the noise in hertz at walking speed, and how much each m/s adds */
  low: number;
  rise: number;
  /** Share of the noise that beats with the joints */
  beat: number;
}
/** Estimates for each surface, not measured; asphalt has only the usual noise of engine.ts. */
const RUMBLES: Partial<Record<RoadSurface, Rumble>> = {
  sett: { loud: 0.34, joint: 0.1, low: 90, rise: 14, beat: 0.55 },
  cobble: { loud: 0.46, joint: 0.16, low: 70, rise: 10, beat: 0.7 },
  paving: { loud: 0.15, joint: 0.1, low: 140, rise: 18, beat: 0.35 },
  concrete: { loud: 0.08, joint: 5, low: 160, rise: 12, beat: 0.2 },
  loose: { loud: 0.24, joint: 0.05, low: 420, rise: 30, beat: 0.1 },
};

/** Volume, middle frequency, frequency of the joints and depth of their beat at this speed in m/s */
export function rumbleOf(surface: RoadSurface | undefined, stones: number, speed: number) {
  const rumble = surface && RUMBLES[surface];
  const v = Math.abs(speed);
  if (!rumble || v < 0.3) return null;
  const share = Math.min(1.3, v / 13.9);
  return {
    volume: rumble.loud * share ** 0.8 * (0.8 + 0.4 * stones), hz: rumble.low + rumble.rise * v,
    // Faster than this, single stones become one tone, and the ear only hears a rough noise.
    joints: Math.min(60, v / rumble.joint), depth: rumble.beat * Math.min(1, 12 / v),
  };
}

let nodes: ReturnType<typeof create> | null = null;

function create(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 0.7;
  const beat = ctx.createGain();
  const wave = ctx.createOscillator();
  const depth = ctx.createGain();
  depth.gain.value = 0;
  wave.connect(depth).connect(beat.gain);
  const volume = ctx.createGain();
  volume.gain.value = 0;
  source.connect(filter).connect(beat).connect(volume).connect(outputOf(ctx));
  source.start();
  wave.start();
  return { filter: filter.frequency, volume: volume.gain, joints: wave.frequency, depth: depth.gain };
}

/** The tyres on stones and slabs. On asphalt, nothing is made and nothing sounds. */
export function tyreSound(speed: number, on: boolean, motion?: Motion) {
  const ctx = audioContext();
  const rumble = on && motion ? rumbleOf(motion.paving, motion.stones, speed) : null;
  if (!ctx || (!rumble && !nodes)) return;
  nodes ??= create(ctx);
  const now = ctx.currentTime;
  nodes.volume.setTargetAtTime(rumble?.volume ?? 0, now, 0.06);
  if (!rumble) return;
  nodes.filter.setTargetAtTime(rumble.hz, now, 0.08);
  nodes.joints.setTargetAtTime(rumble.joints, now, 0.05);
  nodes.depth.setTargetAtTime(rumble.depth, now, 0.05);
}
