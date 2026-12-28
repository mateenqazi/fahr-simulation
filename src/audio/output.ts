/** Limiter: peaks below this many decibels pass unchanged. Normal driving was calculated to peak at -11 dBFS, on cobbles. */
export const THRESHOLD = -6;
export const RATIO = 20;
/** The browser makes everything louder behind a compressor (Web Audio: 0.6 of the reduction at full level). This takes it back. */
export const MAKEUP_BACK = 10 ** ((0.6 * THRESHOLD * (1 - 1 / RATIO)) / 20);

const outputs = new WeakMap<BaseAudioContext, AudioNode>();

function createOutput(ctx: AudioContext): AudioNode {
  // Without a limiter, the sound still works as it did before.
  const limiter = ctx.createDynamicsCompressor?.();
  if (!limiter) return ctx.destination;
  const level = ctx.createGain();
  limiter.threshold.value = THRESHOLD;
  // A hard knee, so that nothing below the threshold changes.
  limiter.knee.value = 0;
  limiter.ratio.value = RATIO;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;
  level.gain.value = MAKEUP_BACK;
  limiter.connect(level).connect(ctx.destination);
  return limiter;
}

/** The one way out for all sounds of a drive: a crash on cobbles adds up to more than the loudspeaker can play. */
export function outputOf(ctx: AudioContext) {
  let output = outputs.get(ctx);
  if (!output) outputs.set(ctx, output = createOutput(ctx));
  return output;
}
