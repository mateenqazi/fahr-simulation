import type { Vehicle } from '../core/car';
import type { Conditions } from '../core/conditions';
import type { Point, Town } from '../core/town';
import { placeAt, type Place } from '../core/traffic/demand';
import { minutesOf } from '../render/car/cockpit/info';

/**
 * What one hears of a district besides the cars. All sounds are made here from noise and tones, none is a recording.
 * Where they belong comes from the map; how loud they are is an estimate.
 */
export type Bed = 'birds' | 'city' | 'water' | 'wind' | 'voices' | 'planes';
export type Levels = Record<Bed, number>;

/** What the map says about the surroundings; it changes slowly, so it is asked only now and then. */
export interface Surroundings { place: Place; water: number; park: number; church: Point | null; isUnderPlanes: boolean }

/** Metres in which one hears things */
const HEAR = { water: 90, park: 70, church: 300, tram: 70 };
/** Smaller water is a pond that nobody hears, in metres. */
const RIVER = 250;
/** Arrivals and departures are heard in the south and west: Flughafen, Schwanheim, Niederrad, Oberrad, Sachsenhausen-Süd. A rough border. */
const isUnderPlanes = ({ x, z }: Point) => z > 2700 || (x < -4500 && z > 1500);

function toBorder(p: Point, ring: readonly Point[]) {
  let [nearest, inside] = [Infinity, false];
  for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
    const [a, b] = [ring[j], ring[k]];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const s = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    nearest = Math.min(nearest, Math.hypot(p.x - a.x - s * dx, p.z - a.z - s * dz));
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside ? 0 : nearest;
}

export function surroundingsAt(town: Town, p: Point): Surroundings {
  let [water, park] = [0, 0];
  for (const { kind, rings: [ring] } of town.landNear(p, HEAR.water)) {
    if (kind === 'water') {
      const [xs, zs] = [ring.map((q) => q.x), ring.map((q) => q.z)];
      if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) > RIVER) water = Math.max(water, 1 - toBorder(p, ring) / HEAR.water);
    } else park = Math.max(park, 1 - toBorder(p, ring) / HEAR.park);
  }
  const far = (q: Point) => Math.hypot(q.x - p.x, q.z - p.z);
  const [church = null] = town.landmarksNear(p, HEAR.church).filter((l) => l.kind === 'church').sort((a, b) => far(a) - far(b));
  return { place: placeAt(town, p), water, park, church, isUnderPlanes: !!town.squares && isUnderPlanes(p) };
}

const NONE: Levels = { birds: 0, city: 0, water: 0, wind: 0, voices: 0, planes: 0 };
/** More than three of them at once would only be noise. */
const TOGETHER = 3;
const BIRDS = { morning: 1, noon: 0.55, day: 0.6, evening: 0.6, night: 0 };
const VOICES = { morning: 0.35, noon: 1, day: 0.9, evening: 0.55, night: 0.08 };

/** Is it winter? Only a real date or a real temperature can say so; the times of the menu have no season. */
const isWinter = ({ solarTime, snapshot }: Conditions) =>
  (solarTime !== undefined && [10, 11, 0, 1].includes(new Date(solarTime).getUTCMonth())) || (snapshot?.temperature_2m ?? 15) < 5;

/** How loud each sound is here, from 0 to 1. Only the strongest ones are left. */
export function levelsAt({ place, water, park, isUnderPlanes: planes }: Surroundings, conditions: Conditions): Levels {
  const { daytime, weather, snapshot, week } = conditions;
  const [night, rain] = [daytime === 'night', weather === 'rain'];
  const breeze = Math.min(1, (snapshot?.wind_speed_10m ?? 14) / 30);
  const all: Levels = {
    birds: BIRDS[daytime] * Math.max(park, place.homes * 0.75 * (1 - place.main)) * (1 - 0.8 * place.offices) * (rain ? 0.15 : 1) * (isWinter(conditions) ? 0.3 : 1),
    city: place.offices * (night ? 0.6 : 1),
    water: Math.max(0, water) * 0.8,
    wind: Math.max(Math.max(0, water) * 0.5, Math.max(0, park) * 0.3) * (0.4 + breeze) * (weather === 'fog' ? 0.2 : 1),
    voices: place.shops * VOICES[daytime] * (rain ? 0.4 : 1) * (week === 'free' && daytime === 'morning' ? 0.5 : 1),
    // At night, planes do not take off or land here.
    planes: planes && !night ? 0.6 : 0,
  };
  const loudest = (Object.keys(all) as Bed[]).filter((bed) => all[bed] > 0.05).sort((a, b) => all[b] - all[a]).slice(0, TOGETHER);
  return { ...NONE, ...Object.fromEntries(loudest.map((bed) => [bed, Math.min(1, all[bed])])) };
}

/** Strokes of the church bells at this minute of the day: the hour, or one at half past. Nobody rings late in the evening or at night. */
export function strokesAt(minutes: number) {
  const [hour, minute] = [Math.floor(minutes / 60) % 24, minutes % 60];
  if (hour < 7 || hour > 21) return 0;
  return minute === 0 ? hour % 12 || 12 : minute === 30 ? 1 : 0;
}

/** How much of a sound comes through the houses in between. The way is tested at most every four metres. */
export function transmissionOf(listener: Point, source: Point, blocked?: (point: Point) => boolean) {
  if (!blocked) return 1;
  const [dx, dz] = [source.x - listener.x, source.z - listener.z];
  const steps = Math.ceil(Math.hypot(dx, dz) / 4);
  for (let i = 1; i < steps; i++) if (blocked({ x: listener.x + (dx * i) / steps, z: listener.z + (dz * i) / steps })) return 0.22;
  return 1;
}

/** -1 left of the listener, 1 right */
const sideOf = (listener: Vehicle, { x, z }: Point) => {
  const [dx, dz] = [x - listener.x, z - listener.z];
  return (dx * Math.cos(listener.heading) + dz * Math.sin(listener.heading)) / Math.max(1, Math.hypot(dx, dz));
};

/** Single sounds at the same time, such as a bird, a step or a bell */
const MOST = 5;
/** Sounds that go on all the time: filter of the noise, its width and its loudest volume */
const NOISE = {
  city: ['lowpass', 105, 0.7, 0.16], water: ['lowpass', 620, 0.5, 0.09], wind: ['bandpass', 330, 0.6, 0.1],
  voices: ['bandpass', 560, 1.6, 0.13], tram: ['bandpass', 240, 0.8, 0.22],
} as const;
type NoiseName = keyof typeof NOISE;

function createAmbience(ctx: AudioContext) {
  const master = ctx.createGain(), walls = ctx.createBiquadFilter();
  master.gain.value = 0;
  walls.type = 'lowpass';
  walls.connect(master).connect(ctx.destination);
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let k = 0; k < samples.length; k++) samples[k] = Math.random() * 2 - 1;
  const bed = (name: NoiseName, n: number) => {
    const [type, frequency, q] = NOISE[name];
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = buffer;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(pan).connect(walls);
    // All use the same noise, each from another moment on.
    source.start(0, n);
    return { gain: gain.gain, pan: pan.pan, frequency: filter.frequency };
  };
  const names = Object.keys(NOISE) as NoiseName[];
  const beds = Object.fromEntries(names.map((name, n) => [name, bed(name, n * 0.9)])) as Record<NoiseName, ReturnType<typeof bed>>;
  return { master: master.gain, walls: walls.frequency, out: walls, buffer, beds };
}

let ambience: ReturnType<typeof createAmbience> | undefined;
let playing = 0;
/** What is known about the place, and when each kind of single sound comes next */
const state = { town: null as Town | null, x: Infinity, z: Infinity, around: null as Surroundings | null, bird: 0, step: 0, talk: 0, plane: 0, gust: 0, strokes: 0, stroke: 0, minute: -1, tram: null as Vehicle | null, tramSpeed: 0, bell: 0 };

/** Plays a tone or some noise once. Its parts are taken apart afterwards, so that nothing stays behind. */
function once(ctx: AudioContext, mix: NonNullable<typeof ambience>, seconds: number, side: number, volume: number,
  make: (gain: GainNode, at: number) => AudioScheduledSourceNode[]) {
  if (playing >= MOST) return;
  const at = ctx.currentTime + 0.02;
  const gain = ctx.createGain(), pan = ctx.createStereoPanner();
  pan.pan.value = Math.min(1, Math.max(-1, side));
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + Math.min(0.012, seconds / 4));
  gain.gain.exponentialRampToValueAtTime(0.00005, at + seconds);
  gain.connect(pan).connect(mix.out);
  const sources = make(gain, at);
  playing++;
  sources[0].onended = () => {
    playing--;
    for (const node of [...sources, gain, pan]) node.disconnect();
  };
  for (const source of sources) {
    // Not two steps sound the same.
    if ('buffer' in source) {
      const noise = source as AudioBufferSourceNode;
      noise.start(at, Math.random() * Math.max(0, (noise.buffer?.duration ?? 0) - seconds));
    }
    else source.start(at);
    source.stop(at + seconds);
  }
}

const tones = (ctx: AudioContext, partials: readonly (readonly [number, number])[]) => (gain: GainNode) => partials.map(([frequency, volume]) => {
  const tone = ctx.createOscillator(), part = ctx.createGain();
  tone.frequency.value = frequency;
  part.gain.value = volume;
  tone.connect(part).connect(gain);
  return tone;
});

/** Two or three short whistles that go up or down; each bird has its own pitch. */
function sing(ctx: AudioContext, mix: NonNullable<typeof ambience>, level: number) {
  const [pitch, notes] = [2300 + Math.random() * 2600, 2 + Math.floor(Math.random() * 4)];
  const long = 0.07 + Math.random() * 0.09;
  once(ctx, mix, notes * long * 1.5 + 0.1, Math.random() * 1.8 - 0.9, (0.007 + Math.random() * 0.013) * level, (gain, at) => {
    const tone = ctx.createOscillator(), beat = ctx.createGain();
    beat.gain.setValueAtTime(0, at);
    for (let k = 0; k < notes; k++) {
      const start = at + k * long * 1.5, up = Math.random() < 0.5 ? 1.25 : 0.8;
      tone.frequency.setValueAtTime(pitch * (0.9 + Math.random() * 0.2), start);
      tone.frequency.exponentialRampToValueAtTime(pitch * up, start + long);
      beat.gain.linearRampToValueAtTime(1, start + long * 0.3);
      beat.gain.linearRampToValueAtTime(0, start + long);
    }
    tone.connect(beat).connect(gain);
    tone.addEventListener?.('ended', () => beat.disconnect());
    return [tone];
  });
}

/** Some noise through a filter: a step on the pavement, or a plane far away */
const rush = (ctx: AudioContext, mix: NonNullable<typeof ambience>, frequency: number, shape?: (filter: BiquadFilterNode, gain: GainNode, at: number) => void) => (gain: GainNode, at: number) => {
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
  source.buffer = mix.buffer;
  source.loop = true;
  filter.type = 'lowpass';
  filter.frequency.value = frequency;
  source.connect(filter).connect(gain);
  shape?.(filter, gain, at);
  return [source];
};

/** Everything around the driver besides engines and tyres. Without a listener, it fades out. */
export function ambientSound(ctx: AudioContext, listener?: Vehicle, cars: readonly (Vehicle & { model?: string })[] = [], conditions?: Conditions, inside = true,
  blocked?: (point: Point) => boolean, town?: Town, driven = 0) {
  if (!listener || !town || !conditions) {
    ambience?.master.setTargetAtTime(0, ctx.currentTime, 0.05);
    // The next drive may begin far from this river.
    for (const name of ['wind', 'water', 'city'] as const) ambience?.beds[name].gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    state.gust = 0;
    state.tram = null;
    return;
  }
  const mix = ambience ??= createAmbience(ctx);
  const now = ctx.currentTime;
  if (state.town !== town || Math.hypot(listener.x - state.x, listener.z - state.z) > 25)
    Object.assign(state, { town, x: listener.x, z: listener.z, around: surroundingsAt(town, listener) });
  const around = state.around!;
  const levels = levelsAt(around, conditions);
  mix.master.setTargetAtTime(inside ? 0.55 : 1, now, 0.25);
  mix.walls.setTargetAtTime(inside ? 1500 : 12000, now, 0.15);
  // Wind and water come in waves.
  if (now > state.gust) {
    state.gust = now + 1.5 + Math.random() * 3;
    for (const name of ['wind', 'water'] as const) mix.beds[name].gain.setTargetAtTime(levels[name] * NOISE[name][3] * (0.5 + Math.random() * 0.5), now, 1.2);
    mix.beds.wind.frequency.setTargetAtTime(260 + Math.random() * 200, now, 1.5);
    mix.beds.city.gain.setTargetAtTime(levels.city * NOISE.city[3] * (0.85 + Math.random() * 0.15), now, 1.5);
  }
  // Many people talk: noise that changes as fast as syllables, without words.
  if (now > state.talk) {
    state.talk = now + 0.09 + Math.random() * 0.14;
    mix.beds.voices.gain.setTargetAtTime(levels.voices * NOISE.voices[3] * (0.25 + Math.random() * 0.75), now, 0.05);
    mix.beds.voices.frequency.setTargetAtTime(380 + Math.random() * 520, now, 0.05);
  }
  if (levels.birds && now > state.bird) {
    state.bird = now + (1.2 + Math.random() * 5) / levels.birds;
    sing(ctx, mix, levels.birds);
  }
  if (levels.voices && now > state.step) {
    state.step = now + (0.35 + Math.random() * 1.1) / levels.voices;
    once(ctx, mix, 0.07, Math.random() * 1.6 - 0.8, 0.04 * levels.voices, rush(ctx, mix, 700 + Math.random() * 900));
  }
  if (levels.planes && now > state.plane) {
    // The first one does not come at once.
    if (state.plane) once(ctx, mix, 32, 0, 0.0001, rush(ctx, mix, 180, (filter, gain, at) => {
      gain.gain.cancelScheduledValues(at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(0.09 * levels.planes, at + 14);
      gain.gain.linearRampToValueAtTime(0.0001, at + 31.5);
      filter.frequency.linearRampToValueAtTime(420, at + 13);
      filter.frequency.linearRampToValueAtTime(130, at + 31);
    }));
    state.plane = now + 80 + Math.random() * 140;
  }
  ring(ctx, mix, listener, around.church, minutesOf({ daytime: conditions.daytime, time: driven }), now);
  tramSound(ctx, mix, listener, cars, blocked, now);
}

/** The bells of the nearest church, on the hour and at half past of the clock in the car */
function ring(ctx: AudioContext, mix: NonNullable<typeof ambience>, listener: Vehicle, church: Point | null, minutes: number, now: number) {
  if (minutes !== state.minute) {
    // Only when the clock moves on during the drive, not because a drive begins at this time.
    state.strokes = church && minutes === state.minute + 1 ? strokesAt(minutes) : 0;
    state.minute = minutes;
  }
  if (!church || !state.strokes || now < state.stroke) return;
  state.strokes--;
  state.stroke = now + 2.1;
  const near = Math.max(0, 1 - Math.hypot(church.x - listener.x, church.z - listener.z) / (HEAR.church * 1.3));
  once(ctx, mix, 3.4, sideOf(listener, church), 0.035 * near, tones(ctx, [[196, 1], [392, 0.6], [466, 0.45], [588, 0.3], [784, 0.3]]));
}

/** Wheels on the rails near a moving tram, and its bell when it sets off */
function tramSound(ctx: AudioContext, mix: NonNullable<typeof ambience>, listener: Vehicle, cars: readonly (Vehicle & { model?: string })[],
  blocked: ((point: Point) => boolean) | undefined, now: number) {
  const far = (c: Point) => Math.hypot(c.x - listener.x, c.z - listener.z);
  const tram = cars.reduce<Vehicle | null>((best, c) => (c.model === 'tram' && far(c) < Math.min(HEAR.tram, best ? far(best) : Infinity) ? c : best), null);
  const { gain, pan, frequency } = mix.beds.tram;
  if (!tram) gain.setTargetAtTime(0, now, 0.4);
  else {
    const near = (1 - far(tram) / HEAR.tram) ** 1.5 * transmissionOf(listener, tram, blocked);
    gain.setTargetAtTime(near * Math.min(1, tram.speed / 9) * NOISE.tram[3], now, 0.15);
    pan.setTargetAtTime(Math.min(1, Math.max(-1, sideOf(listener, tram))), now, 0.1);
    frequency.setTargetAtTime(170 + tram.speed * 16, now, 0.2);
    if (tram === state.tram && state.tramSpeed < 0.4 && tram.speed >= 0.4 && now > state.bell) {
      state.bell = now + 12;
      once(ctx, mix, 0.9, sideOf(listener, tram), 0.05 * near, tones(ctx, [[1180, 1], [2370, 0.5], [3540, 0.25]]));
    }
  }
  state.tram = tram;
  state.tramSpeed = tram?.speed ?? 0;
}
