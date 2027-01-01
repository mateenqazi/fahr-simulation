import type { Impact } from '../core/car/impact';
import type { Motion } from '../core/car/dynamics';
import { audioContext } from './context';
import { outputOf } from './output';
import { tyreSound } from './tyres';

let engine: ReturnType<typeof createEngine> | null = null;

// One continuous noise source through separate cabin, tread and tyre scrub bands.
function roadNoise(ctx: AudioContext) {
  const noise = ctx.createBufferSource();
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  noise.buffer = buffer;
  noise.loop = true;
  function band(hz: number, q: number) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    noise.connect(filter).connect(gain).connect(outputOf(ctx));
    return gain.gain;
  }
  const bands = { road: band(155, 0.8), wind: band(850, 0.5), scrub: band(1250, 5) };
  noise.start();
  return bands;
}

function createEngine(ctx: AudioContext) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 260;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const a = ctx.createOscillator();
  const b = ctx.createOscillator();
  a.type = 'sawtooth';
  b.type = 'triangle';
  a.connect(filter);
  b.connect(filter);
  filter.connect(gain).connect(outputOf(ctx));
  a.start();
  b.start();
  return { a, b, gain, filter, ...roadNoise(ctx) };
}

/** Top speed of each gear in m/s. */
const GEARS = [0, 5, 10, 16, 23, 100];

/** From outside, the engine is louder and brighter, without the bonnet and the windows in between: estimated. */
const OUTSIDE = { loud: 1.6, bright: 2 };

export function engineSound(speed: number, throttle: number, on: boolean, motion?: Motion, wet = false, inside = true) {
  const ctx = audioContext();
  if (!ctx) return;
  engine ??= createEngine(ctx);
  tyreSound(speed, on, motion);
  const v = Math.abs(speed);
  const gear = GEARS.findIndex((top, n) => n > 0 && v < top);
  const share = (v - GEARS[gear - 1]) / (Math.min(GEARS[gear], 45) - GEARS[gear - 1]);
  // Four cylinders fire twice per crank revolution in a four-stroke engine.
  const hz = motion ? motion.rpm / 30 : 34 + share * 42 + throttle * 6;
  const load = motion?.load ?? throttle;
  const travel = on && motion ? Math.min(1, v / 32) : 0;
  const rough = motion?.roughness ?? 0;
  const scrub = motion?.slip ?? 0;
  engine.filter.frequency.setTargetAtTime((190 + 320 * load + hz) * (inside ? 1 : OUTSIDE.bright), ctx.currentTime, 0.06);
  engine.road.setTargetAtTime(Math.sqrt(travel) * (0.12 + rough * 0.23 + Math.min(0.55, (motion?.jolt ?? 0) * 11)), ctx.currentTime, 0.08);
  engine.wind.setTargetAtTime(0.09 * travel ** 2 + (wet ? 0.08 * travel : 0), ctx.currentTime, 0.14);
  engine.scrub.setTargetAtTime(Math.min(1, travel * 4) * scrub * 0.18, ctx.currentTime, 0.045);
  engine.a.frequency.setTargetAtTime(hz, ctx.currentTime, 0.08);
  engine.b.frequency.setTargetAtTime(hz * 2.01, ctx.currentTime, 0.08);
  engine.gain.gain.setTargetAtTime(on && motion?.rpm !== 0 ? (0.028 + load * 0.04) * (inside ? 1 : OUTSIDE.loud) : 0, ctx.currentTime, 0.1);
}

/** A short cabin thump with a higher, faster transient for broken glass. */
export function impactSound(strength: number, glass: boolean, surface?: Impact['surface']) {
  const ctx = audioContext();
  if (!ctx) return;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.48), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  let low = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / ctx.sampleRate;
    const noise = Math.random() * 2 - 1;
    low += 0.05 * (noise - low);
    const material = surface === 'signal' || surface === 'post' || surface === 'platform'
      ? (0.13 * Math.sin(2 * Math.PI * 413 * t) + 0.06 * Math.sin(2 * Math.PI * 963 * t)) * Math.exp(-10 * t)
      : surface === 'tree' ? (0.3 * noise + 0.2 * Math.sin(2 * Math.PI * 145 * t)) * Math.exp(-28 * t) : 0;
    samples[i] = strength * (surface === 'person' ? 0.45 : 1) * (material + low * Math.exp(-10 * t) + 0.26 * Math.sin(2 * Math.PI * (85 - 52 * t) * t) * Math.exp(-17 * t)
      + (glass ? 0.22 * noise * Math.exp(-14 * t) : 0));
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(outputOf(ctx));
  source.start();
}
