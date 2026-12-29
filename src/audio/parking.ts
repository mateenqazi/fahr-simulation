import { beepEvery } from '../core/car';
import { audioContext } from './context';
import { beep } from './signals';

/** Seconds of one tone; without a gap, one follows the other. */
const LONG = 0.09;
let next = 0;

/** The tones of the parking sensors: faster when something gets closer. Without a call, as in a pause, they are silent. */
export function parkingSound(room: number) {
  const ctx = audioContext();
  const every = beepEvery(room);
  if (!ctx || every === null) return void (next = 0);
  const now = ctx.currentTime;
  if (now < next) return;
  next = now + Math.max(LONG, every);
  beep(every === 0 ? 1320 : 1180, LONG, 0.07);
}
