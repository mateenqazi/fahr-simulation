import type { Vehicle } from '../core/car';
import type { Conditions } from '../core/conditions';
import type { Town } from '../core/town';
import { ambientSound, transmissionOf } from './ambience';
import { audioContext } from './context';
import { outputOf } from './output';
import { dopplerOf, sideOf } from './space';

/** Seconds in which the end of the recording fades into its beginning */
const SEAM = 0.4;
/** A small sound file has a moment of silence at its ends. Laid over each other, nobody hears where the loop starts again. */
export function seamless(ctx: Pick<AudioContext, 'createBuffer'>, sound: AudioBuffer) {
  const fade = Math.min(Math.round(SEAM * sound.sampleRate), sound.length >> 2);
  const loop = ctx.createBuffer(sound.numberOfChannels, sound.length - fade, sound.sampleRate);
  for (let c = 0; c < sound.numberOfChannels; c++) {
    const [from, to] = [sound.getChannelData(c), loop.getChannelData(c)];
    to.set(from.subarray(0, to.length));
    // Equal loudness, because the two parts have nothing in common
    for (let i = 0; i < fade; i++) to[i] = from[i] * Math.sin((i / fade) * Math.PI / 2) + from[to.length + i] * Math.cos((i / fade) * Math.PI / 2);
  }
  return loop;
}

function createStreet(ctx: AudioContext) {
  const filter = ctx.createBiquadFilter();
  const bed = ctx.createGain();
  bed.gain.value = 0;
  filter.type = 'lowpass';
  filter.connect(bed).connect(outputOf(ctx));
  // Don't hold up the first frame or the other audio if the ambient track is unavailable.
  void fetch(import.meta.env.BASE_URL + 'audio/street.m4a').then(async (response) => {
    if (!response.ok) return;
    const source = ctx.createBufferSource();
    source.buffer = seamless(ctx, await ctx.decodeAudioData(await response.arrayBuffer()));
    source.loop = true;
    source.connect(filter);
    source.start();
  }).catch(() => { /* The simulator can also run offline without the recording. */ });

  // One moving tyre-noise field. Weight the stereo position by the energy of nearby cars.
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const tyres = ctx.createBufferSource();
  tyres.buffer = buffer;
  tyres.loop = true;
  const band = ctx.createBiquadFilter(), passing = ctx.createGain(), pan = ctx.createStereoPanner();
  band.type = 'bandpass';
  band.Q.value = 0.8;
  passing.gain.value = 0;
  tyres.connect(band).connect(pan).connect(passing).connect(outputOf(ctx));
  tyres.start();
  return { bed: bed.gain, cutoff: filter.frequency, band: band.frequency, pan: pan.pan, passing: passing.gain };
}

let street: ReturnType<typeof createStreet> | undefined;

export function streetSound(listener?: Vehicle, cars: readonly Vehicle[] = [], conditions?: Conditions, inside = true,
  blocked?: (point: { x: number; z: number }) => boolean, town?: Town, driven = 0) {
  const ctx = audioContext();
  if (!ctx || (!listener && !street)) return;
  const mix = street ??= createStreet(ctx);
  const time = ctx.currentTime;
  ambientSound(ctx, listener, cars, conditions, inside, blocked, town, driven);
  if (!listener) {
    mix.bed.setTargetAtTime(0, time, 0.035);
    mix.passing.setTargetAtTime(0, time, 0.035);
    return;
  }
  let energy = 0, right = 0, shift = 0;
  for (const car of cars) {
    const distance = Math.hypot(car.x - listener.x, car.z - listener.z);
    if (distance > 35 || car.speed < 0.5) continue;
    const transmission = transmissionOf(listener, car, blocked);
    const weight = transmission * Math.min(1, car.speed / 15) * (1 - distance / 35) ** 2 / (1 + distance * 0.12);
    energy += weight;
    right += weight * sideOf(listener, car);
    shift += weight * dopplerOf(listener, car);
  }
  const night = conditions?.daytime === 'night', wet = conditions?.weather === 'rain';
  const volume = (inside ? 0.15 : 0.32) * (night ? 0.34 : wet ? 0.55 : 1);
  mix.bed.setTargetAtTime(volume, time, 0.25);
  mix.cutoff.setTargetAtTime(inside ? 1250 : 8500, time, 0.15);
  mix.band.setTargetAtTime((inside ? 450 : 850) * (wet ? 1.65 : 1) * (energy ? shift / energy : 1), time, 0.08);
  mix.pan.setTargetAtTime(energy ? Math.min(1, Math.max(-1, right / energy)) : 0, time, 0.06);
  mix.passing.setTargetAtTime(Math.min(1, energy) * (inside ? 0.11 : 0.2), time, 0.05);
}
