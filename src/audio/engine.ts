import { audioContext } from './context';

let engine: { a: OscillatorNode; b: OscillatorNode; gain: GainNode } | null = null;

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
  filter.connect(gain).connect(ctx.destination);
  a.start();
  b.start();
  return { a, b, gain };
}

/** Top speed of each gear in m/s. */
const GEARS = [0, 5, 10, 16, 23, 100];

export function engineSound(speed: number, throttle: number, on: boolean) {
  const ctx = audioContext();
  if (!ctx) return;
  engine ??= createEngine(ctx);
  const v = Math.abs(speed);
  const gear = GEARS.findIndex((top, n) => n > 0 && v < top);
  const share = (v - GEARS[gear - 1]) / (Math.min(GEARS[gear], 45) - GEARS[gear - 1]);
  const hz = 34 + share * 42 + throttle * 6;
  engine.a.frequency.setTargetAtTime(hz, ctx.currentTime, 0.08);
  engine.b.frequency.setTargetAtTime(hz * 2.01, ctx.currentTime, 0.08);
  engine.gain.gain.setTargetAtTime(on ? 0.035 + throttle * 0.03 : 0, ctx.currentTime, 0.1);
}
