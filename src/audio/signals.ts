import { audioContext } from './context';
import { outputOf } from './output';

export function beep(hz: number, length: number, volume: number) {
  const ctx = audioContext();
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = hz;
  g.gain.setValueAtTime(volume, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + length);
  o.connect(g).connect(outputOf(ctx));
  o.start();
  o.stop(ctx.currentTime + length);
}

export const tick = (high: boolean) => beep(high ? 1150 : 850, 0.03, 0.12);
export const warn = () => beep(300, 0.35, 0.15);
