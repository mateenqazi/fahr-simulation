import type { Vehicle } from '../core/car';
import type { Point } from '../core/town';
import { transmissionOf } from './ambience';
import { audioContext } from './context';
import { outputOf } from './output';
import { dopplerOf, sideOf } from './space';

let horn: ReturnType<typeof createHorn> | null = null;
/** The two tones of a German siren in Hz, and seconds for each */
const TONES = [435, 580];
const EACH = 0.75;
/** Metres in which one hears it */
const HEARD = 180;
/** A panner gives each ear 0.71 of a sound straight ahead; so it stays as loud as without one. */
const LOUD = 0.07 * Math.SQRT2;
/** What closed windows leave of it, and the highest tones that come through outside, inside and behind houses: estimated */
const CABIN = 0.55;
const CUTOFF = { outside: 1700, inside: 1000, houses: 0.6 };

function createHorn(ctx: AudioContext) {
  const tone = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
  tone.type = 'square';
  filter.type = 'lowpass';
  filter.frequency.value = CUTOFF.outside;
  gain.gain.value = 0;
  tone.connect(filter).connect(gain).connect(pan).connect(outputOf(ctx));
  tone.start();
  return { tone: tone.frequency, cutoff: filter.frequency, gain: gain.gain, pan: pan.pan };
}

/** The siren of an emergency vehicle, from its direction. Without a vehicle near, it is silent. */
export function sirenSound(source?: Vehicle | null, listener?: Vehicle, inside = true, blocked?: (point: Point) => boolean) {
  const ctx = audioContext();
  const near = source && listener ? Math.max(0, 1 - Math.hypot(source.x - listener.x, source.z - listener.z) / HEARD) : 0;
  if (!ctx || (!horn && !near)) return;
  horn ??= createHorn(ctx);
  const now = ctx.currentTime;
  if (!source || !listener || !near) return void horn.gain.setTargetAtTime(0, now, 0.12);
  const open = transmissionOf(listener, source, blocked);
  horn.tone.value = TONES[Math.floor(now / EACH) % 2] * dopplerOf(listener, source);
  horn.cutoff.setTargetAtTime((inside ? CUTOFF.inside : CUTOFF.outside) * (open < 1 ? CUTOFF.houses : 1), now, 0.12);
  horn.pan.setTargetAtTime(Math.min(1, Math.max(-1, sideOf(listener, source))), now, 0.08);
  horn.gain.setTargetAtTime(near ** 2 * LOUD * open * (inside ? CABIN : 1), now, 0.12);
}
