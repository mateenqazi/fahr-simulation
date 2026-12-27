import { forward, type Vehicle } from '../core/car';
import type { Conditions } from '../core/conditions';
import { audioContext } from './context';

function createStreet(ctx: AudioContext) {
  const filter = ctx.createBiquadFilter();
  const bed = ctx.createGain();
  bed.gain.value = 0;
  filter.type = 'lowpass';
  filter.connect(bed).connect(ctx.destination);
  // Don't hold up the first frame or the other audio if the ambient track is unavailable.
  void fetch(import.meta.env.BASE_URL + 'audio/street.wav').then(async (response) => {
    if (!response.ok) return;
    const source = ctx.createBufferSource();
    source.buffer = await ctx.decodeAudioData(await response.arrayBuffer());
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
  tyres.connect(band).connect(pan).connect(passing).connect(ctx.destination);
  tyres.start();
  return { bed: bed.gain, cutoff: filter.frequency, band: band.frequency, pan: pan.pan, passing: passing.gain };
}

let street: ReturnType<typeof createStreet> | undefined;

export function streetSound(listener?: Vehicle, cars: readonly Vehicle[] = [], conditions?: Conditions, inside = true,
  blocked?: (point: { x: number; z: number }) => boolean) {
  const ctx = audioContext();
  if (!ctx || (!listener && !street)) return;
  const mix = street ??= createStreet(ctx);
  const time = ctx.currentTime;
  if (!listener) {
    mix.bed.setTargetAtTime(0, time, 0.035);
    mix.passing.setTargetAtTime(0, time, 0.035);
    return;
  }
  const f = forward(listener.heading);
  let energy = 0, right = 0;
  for (const car of cars) {
    const dx = car.x - listener.x, dz = car.z - listener.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 35 || car.speed < 0.5) continue;
    // Test the sound path at most every four metres between source and listener.
    let transmission = 1;
    if (blocked) {
      const steps = Math.ceil(distance / 4);
      for (let i = 1; i < steps; i++) {
        if (blocked({ x: listener.x + dx * i / steps, z: listener.z + dz * i / steps })) {
          transmission = 0.22;
          break;
        }
      }
    }
    const weight = transmission * Math.min(1, car.speed / 15) * (1 - distance / 35) ** 2 / (1 + distance * 0.12);
    energy += weight;
    right += weight * (dz * f.x - dx * f.z) / Math.max(1, distance);
  }
  const night = conditions?.daytime === 'night', wet = conditions?.weather === 'rain';
  const volume = (inside ? 0.15 : 0.32) * (night ? 0.34 : wet ? 0.55 : 1);
  mix.bed.setTargetAtTime(volume, time, 0.25);
  mix.cutoff.setTargetAtTime(inside ? 1250 : 8500, time, 0.15);
  mix.band.setTargetAtTime((inside ? 450 : 850) * (wet ? 1.65 : 1), time, 0.08);
  mix.pan.setTargetAtTime(energy ? Math.min(1, Math.max(-1, right / energy)) : 0, time, 0.06);
  mix.passing.setTargetAtTime(Math.min(1, energy) * (inside ? 0.11 : 0.2), time, 0.05);
}
