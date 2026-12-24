import type { Text } from './exam';

let ctx: AudioContext | null = null;
let engine: { a: OscillatorNode; b: OscillatorNode; gain: GainNode } | null = null;

/** Browsers allow sound only after a click, so the menu buttons call this. */
export function startSound() {
  if (ctx) return void ctx.resume();
  ctx = new AudioContext();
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
  engine = { a, b, gain };
}

const GEARS = [0, 5, 10, 16, 23, 100];
export function engineSound(speed: number, throttle: number, on: boolean) {
  if (!ctx || !engine) return;
  const v = Math.abs(speed);
  const gear = GEARS.findIndex((top, n) => n > 0 && v < top);
  const share = (v - GEARS[gear - 1]) / (Math.min(GEARS[gear], 45) - GEARS[gear - 1]);
  const hz = 34 + share * 42 + throttle * 6;
  engine.a.frequency.setTargetAtTime(hz, ctx.currentTime, 0.08);
  engine.b.frequency.setTargetAtTime(hz * 2.01, ctx.currentTime, 0.08);
  engine.gain.gain.setTargetAtTime(on ? 0.035 + throttle * 0.03 : 0, ctx.currentTime, 0.1);
}

function beep(hz: number, length: number, volume: number) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = hz;
  g.gain.setValueAtTime(volume, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + length);
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + length);
}
export const tick = (high: boolean) => beep(high ? 1150 : 850, 0.03, 0.12);
export const warn = () => beep(300, 0.35, 0.15);

/** Speaks German with a voice of this computer. Without one, the text on the screen has to do. */
export function speak(text: Text) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const voice = synth.getVoices().find((v) => v.localService && v.lang.startsWith('de'));
  if (!voice) return;
  const line = new SpeechSynthesisUtterance(text.de);
  line.voice = voice;
  line.lang = voice.lang;
  synth.speak(line);
}
export const quiet = () => window.speechSynthesis?.cancel();
