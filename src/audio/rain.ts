import { audioContext } from './context';
import { outputOf } from './output';

let volume: GainNode | null = null;

/** Soft noise without a clear tone. */
function createRain(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let k = 0; k < data.length; k++) data[k] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1900;
  filter.Q.value = 0.4;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  source.connect(filter).connect(gain).connect(outputOf(ctx));
  source.start();
  return gain;
}

/** Rain on the roof, or louder and without it from outside; both levels are estimated. */
export function rainSound(on: boolean, inside = true) {
  const ctx = audioContext();
  if (!ctx || (!on && !volume)) return;
  volume ??= createRain(ctx);
  volume.gain.setTargetAtTime(on ? (inside ? 0.045 : 0.065) : 0, ctx.currentTime, 0.3);
}
