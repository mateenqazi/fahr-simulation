import { audioContext } from './context';
import { outputOf } from './output';

/** Notes in hertz with their start in seconds. All belong to C major, the key of the song, so nothing sounds wrong beside it. */
export const TOUCHES = {
  over: { notes: [[659.3, 0]], level: 0.01, length: 0.05 },
  choose: { notes: [[392, 0], [523.3, 0.05]], level: 0.04, length: 0.12 },
  start: { notes: [[261.6, 0], [329.6, 0.09], [392, 0.18], [523.3, 0.27]], level: 0.06, length: 0.9 },
} as const;

/** A short, soft tone for a button of the menu: like a finger on a small wooden xylophone */
export function touchSound(kind: keyof typeof TOUCHES) {
  const ctx = audioContext();
  // After the first click, the browser needs a moment until the sound runs; a click waits for it, but the mouse passing over does not.
  if (!ctx || (kind === 'over' && ctx.state !== 'running')) return;
  const { notes, level, length } = TOUCHES[kind];
  for (const [pitch, after] of notes) {
    const at = ctx.currentTime + after;
    const loud = ctx.createGain();
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(level, at + 0.008);
    loud.gain.exponentialRampToValueAtTime(level / 1000, at + length);
    loud.connect(outputOf(ctx));
    // The octave above it is quiet and gives the tone its edge.
    for (const [times, share] of [[1, 1], [2, 0.15]]) {
      const tone = ctx.createOscillator(), part = ctx.createGain();
      tone.frequency.value = pitch * times;
      part.gain.value = share;
      tone.connect(part).connect(loud);
      tone.start(at);
      tone.stop(at + length);
      tone.onended = () => { part.disconnect(); if (times === 1) loud.disconnect(); };
    }
  }
}
