import type { Vehicle } from '../core/car';
import type { Point } from '../core/town';
import type { StopPhase } from '../core/transit/StopVisit';
import { transmissionOf } from './ambience';
import { audioContext } from './context';
import { outputOf } from './output';
import { dopplerOf, sideOf } from './space';

type Source = Vehicle & { model?: string; visit?: { phase: StopPhase; reopened: number } | null };
export type Cue = 'open' | 'warning' | 'close' | 'leave';

/** Metres in which one hears the doors, and the motor of a bus */
const HEAR = { doors: 45, motor: 60, voices: 30 };
/** Seconds between two sounds of the same kind, whoever makes them */
const PAUSE: Record<Cue, number> = { open: 1.2, warning: 2.5, close: 1.2, leave: 1.5 };
/** So often a vehicle warns at one stop, also when its doors have to open again and again. */
const WARNINGS = 2;
const BY_PHASE: Partial<Record<StopPhase, Cue>> = { opening: 'open', clearing: 'warning', closing: 'close' };

/** Decides which sounds of the doors are heard now. Each change at a stop makes one sound, and two vehicles at the same stop do not sound at once. */
export class StopCues {
  private readonly last = new WeakMap<object, { phase: StopPhase | null; warnings: number }>();
  private readonly quietUntil: Partial<Record<Cue, number>> = {};

  update(now: number, listener: Point, cars: readonly Source[]): { cue: Cue; car: Source }[] {
    const list: { cue: Cue; car: Source }[] = [];
    const far = (c: Point) => Math.hypot(c.x - listener.x, c.z - listener.z);
    for (const car of cars) {
      if (car.model !== 'bus' && car.model !== 'tram') continue;
      const before = this.last.get(car);
      const phase = car.visit?.phase ?? null;
      if (before && before.phase === phase) continue;
      const known = before ?? { phase: null, warnings: 0 };
      if (phase === 'opening') known.warnings = 0;
      // Who comes near while a door is already open hears nothing of its opening.
      const cue = before || phase === 'opening' ? (phase ? BY_PHASE[phase] : before?.phase === 'ready' ? 'leave' : undefined) : undefined;
      known.phase = phase;
      this.last.set(car, known);
      if (!cue || far(car) > HEAR.doors || (cue === 'warning' && ++known.warnings > WARNINGS)) continue;
      list.push({ cue, car });
    }
    // The nearest one first; the same sound from another door at this moment is left out.
    return list.sort((a, b) => far(a.car) - far(b.car)).filter(({ cue }) => {
      if (now < (this.quietUntil[cue] ?? -Infinity)) return false;
      this.quietUntil[cue] = now + PAUSE[cue];
      return true;
    });
  }
}

/** The motor of a bus: deep and rough while it stands, higher when it drives. Frequencies are chosen by ear, not measured. */
export const motorOf = (speed: number) => ({ tone: 38 + Math.min(14, speed) * 5.5, level: 0.45 + Math.min(1, speed / 9) * 0.55 });

function createTransit(ctx: AudioContext) {
  const walls = ctx.createBiquadFilter(), master = ctx.createGain();
  walls.type = 'lowpass';
  walls.frequency.value = 900;
  walls.connect(master).connect(outputOf(ctx));
  const motor = ctx.createOscillator(), rough = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
  motor.type = 'sawtooth';
  rough.type = 'triangle';
  filter.type = 'lowpass';
  filter.frequency.value = 260;
  gain.gain.value = 0;
  motor.connect(filter);
  rough.connect(filter);
  filter.connect(gain).connect(pan).connect(walls);
  motor.start();
  rough.start();
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let k = 0; k < samples.length; k++) samples[k] = Math.random() * 2 - 1;
  // People at a stop: noise that changes as fast as syllables, without words
  const talk = ctx.createBufferSource(), mouth = ctx.createBiquadFilter(), voices = ctx.createGain(), where = ctx.createStereoPanner();
  talk.buffer = noise;
  talk.loop = true;
  mouth.type = 'bandpass';
  mouth.Q.value = 1.6;
  voices.gain.value = 0;
  talk.connect(mouth).connect(voices).connect(where).connect(walls);
  talk.start();
  return { voices: voices.gain, mouth: mouth.frequency, where: where.pan, out: walls, master: master.gain, cutoff: walls.frequency, motor: motor.frequency, rough: rough.frequency, gain: gain.gain, pan: pan.pan, noise };
}
let mix: ReturnType<typeof createTransit> | undefined;
let cues = new StopCues();
let syllable = 0;

/** One short sound: air that hisses, or a tone. Its parts are taken apart when it is over. */
function play(ctx: AudioContext, to: NonNullable<typeof mix>, side: number, volume: number, seconds: number, after: number, tone: number | null, hiss = 2400) {
  const at = ctx.currentTime + 0.02 + after;
  const gain = ctx.createGain(), pan = ctx.createStereoPanner();
  pan.pan.value = Math.min(1, Math.max(-1, side));
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + Math.min(0.04, seconds / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  let source: AudioScheduledSourceNode;
  let filter: BiquadFilterNode | null = null;
  if (tone) {
    const o = ctx.createOscillator();
    o.frequency.value = tone;
    o.connect(gain);
    source = o;
  } else {
    const b = ctx.createBufferSource();
    b.buffer = to.noise;
    b.loop = true;
    filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hiss;
    filter.Q.value = 0.7;
    b.connect(filter).connect(gain);
    source = b;
  }
  gain.connect(pan).connect(to.out);
  source.start(at);
  source.stop(at + seconds);
  source.onended = () => {
    for (const node of [source, filter, gain, pan]) node?.disconnect();
  };
}

/** Everything is calculated here: the hiss and the slide of the doors, two tones before they close, and air when the brakes are released. */
function playCue(ctx: AudioContext, to: NonNullable<typeof mix>, cue: Cue, side: number, near: number, isTram: boolean) {
  if (cue === 'warning') for (let k = 0; k < 3; k++) play(ctx, to, side, 0.05 * near, 0.16, k * 0.28, isTram ? 1180 : 940);
  else if (cue === 'leave') play(ctx, to, side, 0.09 * near, 0.45, 0, null, 1500);
  else {
    play(ctx, to, side, 0.1 * near, 0.28, 0, null, 3200);
    play(ctx, to, side, 0.06 * near, cue === 'open' ? 1 : 1.4, 0.18, null, 620);
    if (cue === 'close') play(ctx, to, side, 0.12 * near, 0.12, 1.75, null, 240);
  }
}

/** Doors and motors of buses and trams, from their direction. Without a listener, as in a pause, it is silent and forgets what it heard. */
export function transitSound(listener?: Vehicle, cars: readonly Source[] = [], inside = true, blocked?: (point: Point) => boolean, people: readonly Point[] = []) {
  const ctx = audioContext();
  if (!ctx || (!listener && !mix)) return;
  const to = mix ??= createTransit(ctx);
  const now = ctx.currentTime;
  if (!listener) {
    to.gain.setTargetAtTime(0, now, 0.05);
    to.voices.setTargetAtTime(0, now, 0.05);
    to.master.setTargetAtTime(0, now, 0.05);
    cues = new StopCues();
    return;
  }
  to.master.setTargetAtTime(inside ? 0.6 : 1, now, 0.1);
  to.cutoff.setTargetAtTime(inside ? 1500 : 9000, now, 0.15);
  const far = (c: Point) => Math.hypot(c.x - listener.x, c.z - listener.z);
  for (const { cue, car } of cues.update(now, listener, cars)) playCue(ctx, to, cue, sideOf(listener, car), (1 - far(car) / HEAR.doors) * transmissionOf(listener, car, blocked), car.model === 'tram');
  if (now > syllable) {
    syllable = now + 0.09 + Math.random() * 0.14;
    const near = people.map((p) => ({ p, part: Math.max(0, 1 - far(p) / HEAR.voices) ** 2 })).filter(({ part }) => part);
    const sum = near.reduce((all, { part }) => all + part, 0);
    // One person alone says nothing.
    to.voices.setTargetAtTime(near.length > 1 ? Math.min(1, sum / 3) * 0.05 * (0.25 + Math.random() * 0.75) : 0, now, 0.05);
    to.mouth.setTargetAtTime(380 + Math.random() * 520, now, 0.05);
    if (sum) to.where.setTargetAtTime(Math.min(1, Math.max(-1, near.reduce((all, { p, part }) => all + sideOf(listener, p) * part, 0) / sum)), now, 0.2);
  }
  const bus = cars.reduce<Source | null>((best, c) => (c.model === 'bus' && far(c) < Math.min(HEAR.motor, best ? far(best) : Infinity) ? c : best), null);
  if (!bus) return void to.gain.setTargetAtTime(0, now, 0.3);
  const { tone, level } = motorOf(bus.speed);
  const pitch = tone * dopplerOf(listener, bus);
  to.motor.setTargetAtTime(pitch, now, 0.12);
  to.rough.setTargetAtTime(pitch * 1.52, now, 0.12);
  to.pan.setTargetAtTime(Math.min(1, Math.max(-1, sideOf(listener, bus))), now, 0.08);
  to.gain.setTargetAtTime((1 - far(bus) / HEAR.motor) ** 2 * transmissionOf(listener, bus, blocked) * level * 0.16, now, 0.12);
}
