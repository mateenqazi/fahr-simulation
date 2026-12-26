import { audioContext } from './context';

let horn: { tone: OscillatorNode; gain: GainNode } | null = null;
/** The two tones of a German siren in Hz, and seconds for each */
const TONES = [435, 580];
const EACH = 0.75;

/** The siren of an emergency vehicle; `near` goes from 0 (silent) to 1 (beside the car). */
export function sirenSound(near: number) {
  const ctx = audioContext();
  if (!ctx || (!horn && !near)) return;
  if (!horn) {
    const [tone, filter, gain] = [ctx.createOscillator(), ctx.createBiquadFilter(), ctx.createGain()];
    tone.type = 'square';
    filter.type = 'lowpass';
    filter.frequency.value = 1700;
    gain.gain.value = 0;
    tone.connect(filter).connect(gain).connect(ctx.destination);
    tone.start();
    horn = { tone, gain };
  }
  horn.tone.frequency.value = TONES[Math.floor(ctx.currentTime / EACH) % 2];
  horn.gain.gain.setTargetAtTime(near ** 2 * 0.07, ctx.currentTime, 0.12);
}
