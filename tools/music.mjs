/**
 * Composes and plays the music of the first pages: node tools/music.mjs song.wav
 * Every sound is calculated here, without samples, so the piece belongs to the project. On a Mac, it gets small with
 *   afconvert song.wav public/audio/frankfurt.m4a -d aac -f m4af -b 144000 -q 127 -s 2
 * A sweet, light song with the ideas of good driving games, but with a tune of its own: the jazzy electric piano and the easy
 * funk of a car dealer, the carefree strings of a city builder, a soft electronic pulse. 96 beats a minute, C major, 56 bars,
 * and no note of the tune above E5. It begins and ends almost silent, so that nobody hears where it starts again.
 */
import { writeFileSync } from 'node:fs';

const RATE = 44100, BEAT = 60 / 96, STEP = BEAT / 4, BAR = BEAT * 4, BARS = 56;
const N = Math.round(BARS * BAR * RATE);
const TAU = Math.PI * 2;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const stereo = () => [new Float32Array(N), new Float32Array(N)];
/** `room` and `echo` are what goes into the reverb and the delay. */
const bus = { dry: stereo(), room: stereo(), echo: stereo() };

/** Adds one sample; pan from -1 to 1 with the same loudness everywhere */
function put(target, i, x, pan = 0) {
  if (i < 0 || i >= N) return;
  const a = ((pan + 1) * Math.PI) / 4;
  target[0][i] += x * Math.cos(a) * Math.SQRT2;
  target[1][i] += x * Math.sin(a) * Math.SQRT2;
}

/** A sawtooth without the harsh mirror tones of a simple one (polyBLEP) */
function saw(phase, step) {
  let x = 2 * phase - 1;
  if (phase < step) { const t = phase / step; x -= t + t - t * t - 1; } else if (phase > 1 - step) { const t = (phase - 1) / step; x -= t * t + t + t + 1; }
  return x;
}

/** Low-pass filter of 12 dB per octave (state variable, stable at every cutoff) */
function filter() {
  let a = 0, b = 0;
  return (x, cutoff, q = 0.7) => {
    const g = Math.tan((Math.PI * Math.min(cutoff, 18000)) / RATE), k = 1 / q, d = 1 / (1 + g * (g + k));
    const v1 = d * (a + g * (x - b)), v2 = b + g * v1;
    a = 2 * v1 - a; b = 2 * v2 - b;
    return v2;
  };
}

// ---------------------------------------------------------------- the piece

/** `keys` leaves out the root, which the bass plays: thirds, sevenths and ninths make the warm colour. */
const CHORDS = {
  C: { bass: 36, keys: [52, 55, 59, 62], pad: [55, 60, 64, 67] },
  Am: { bass: 33, keys: [48, 52, 55, 59], pad: [52, 57, 60, 64] },
  Dm: { bass: 38, keys: [53, 57, 60, 64], pad: [53, 57, 60, 65] },
  Gsus: { bass: 31, keys: [53, 57, 60, 64], pad: [53, 57, 60, 62] },
  G: { bass: 31, keys: [53, 59, 62, 64], pad: [55, 59, 62, 67] },
  Em: { bass: 28, keys: [50, 55, 59, 64], pad: [52, 55, 59, 64] },
  F: { bass: 29, keys: [52, 57, 60, 67], pad: [53, 57, 60, 64] },
  Fm: { bass: 29, keys: [53, 56, 60, 62], pad: [53, 56, 60, 65] },
};
const VERSE = ['C', 'Am', 'Dm', 'Gsus', 'C', 'Em', 'F', 'Gsus'];
const CHORUS = ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'];
const BRIDGE = ['F', 'Fm', 'C', 'Am', 'Dm', 'Em', 'F', 'Gsus'];
const PARTS = [['intro', VERSE.slice(0, 4)], ['verse', VERSE], ['chorus', CHORUS], ['verse', VERSE], ['chorus', CHORUS], ['bridge', BRIDGE], ['last', CHORUS], ['end', ['F', 'Gsus', 'C', 'C']]];
const LINE = PARTS.flatMap(([, line]) => line), PART = PARTS.flatMap(([name, line]) => line.map(() => name));

/** Tunes as [note or null, sixteenths] */
const VERSE_TUNE = [
  [null, 2], [64, 2], [67, 2], [71, 4], [69, 2], [67, 4], [72, 6], [71, 2], [69, 2], [67, 6],
  [null, 2], [65, 2], [69, 2], [72, 4], [71, 2], [69, 4], [74, 6], [72, 2], [69, 2], [67, 6],
  [null, 2], [64, 2], [67, 2], [71, 4], [69, 2], [67, 4], [71, 6], [74, 2], [71, 2], [67, 6],
  [null, 2], [69, 2], [72, 2], [76, 4], [74, 2], [72, 4], [74, 12], [null, 4],
];
/** The part to hum: three, three, four, as light as a walk */
const CHORUS_TUNE = [
  [76, 3], [74, 3], [72, 4], [69, 2], [72, 4], [74, 3], [72, 3], [71, 4], [67, 6],
  [71, 3], [74, 3], [71, 4], [67, 2], [71, 4], [72, 12], [71, 2], [72, 2],
  [76, 3], [74, 3], [72, 4], [69, 2], [72, 4], [74, 3], [76, 3], [74, 4], [71, 2], [74, 4],
  [72, 3], [71, 3], [67, 10], [null, 8], [67, 2], [69, 2], [71, 2], [72, 2],
];
const BRIDGE_TUNE = [
  [69, 12], [72, 4], [68, 12], [72, 4], [67, 8], [71, 8], [72, 16],
  [69, 6], [72, 6], [74, 4], [71, 6], [74, 6], [71, 4], [72, 6], [74, 6], [76, 4], [74, 12], [null, 4],
];
const LAST_TUNE = [[76, 3], [74, 3], [72, 4], [69, 6], [74, 3], [72, 3], [69, 4], [67, 6], [64, 16], [null, 16]];

// ---------------------------------------------------------------- the instruments

/** An electric piano: a soft tone, the small bell of the tine, and a slow tremolo between left and right */
function keys(note, at, length, level, pan = 0) {
  const from = Math.round(at * RATE), f = hz(note), end = length + 0.22;
  for (let i = 0; i < end * RATE; i++) {
    const t = i / RATE, w = TAU * f * t;
    const tone = Math.sin(w + (0.25 + 1.0 * Math.exp(-t / 0.32)) * Math.sin(w)) + 0.08 * Math.exp(-t / 0.1) * Math.sin(w * 7);
    const x = tone * Math.min(1, t / 0.004) * Math.exp(-t / 1.7) * clamp((end - t) / 0.22, 0, 1) ** 1.5 * level;
    const side = pan + 0.32 * Math.sin(TAU * 1.6 * (at + t));
    put(bus.dry, from + i, x, side); put(bus.room, from + i, x * 0.3, -side); put(bus.echo, from + i, x * 0.08, side);
  }
}

/** Quick soft drops that flow under the chorus */
function drop(note, at, level, pan) {
  const from = Math.round(at * RATE), step = hz(note) / RATE, low = filter();
  let p = random();
  for (let i = 0; i < 0.3 * RATE; i++) {
    const t = i / RATE;
    p = (p + step) % 1;
    const x = low(saw(p, step), 600 + 2600 * Math.exp(-t / 0.05), 0.9) * Math.exp(-t / 0.09) * Math.min(1, t / 0.004) * level;
    put(bus.dry, from + i, x, pan); put(bus.echo, from + i, x * 0.6, pan); put(bus.room, from + i, x * 0.3, pan);
  }
}

/** A stick laid on the rim of the drum */
function rim(at, level) {
  const from = Math.round(at * RATE);
  for (let i = 0; i < 0.12 * RATE; i++) {
    const t = i / RATE;
    const x = (Math.sin(TAU * 820 * t) + 0.6 * Math.sin(TAU * 1270 * t)) * Math.exp(-t / 0.014) * Math.min(1, t / 0.001) * level;
    put(bus.dry, from + i, x, -0.1); put(bus.room, from + i, x * 0.8);
  }
}

/** A wide, soft choir of saws; each note has six, three on each side. */
function pad(note, at, length, level, cutoff) {
  const from = Math.round(at * RATE), count = Math.round((length + 0.9) * RATE);
  const voices = [-11, -6, -2, 3, 7, 12].map((cents, n) => ({ step: (hz(note) * 2 ** (cents / 1200)) / RATE, phase: random(), side: n % 2 }));
  const low = [filter(), filter()];
  for (let i = 0; i < count && from + i < N; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / 0.55) * clamp((length + 0.9 - t) / 0.9, 0, 1);
    const sum = [0, 0];
    for (const v of voices) { sum[v.side] += saw(v.phase, v.step); v.phase = (v.phase + v.step) % 1; }
    const open = cutoff((from + i) / RATE) * (1 + 0.18 * Math.sin(TAU * 0.11 * (at + t) + note));
    for (const s of [0, 1]) {
      const x = low[s](sum[s], open, 0.75) * env * env * level;
      bus.dry[s][from + i] += x; bus.room[s][from + i] += x * 0.3;
    }
  }
}

/** A felt piano: few overtones, each shorter than the one below it, and the soft knock of the hammer */
function piano(note, at, level, pan = 0, length = 3.2) {
  const from = Math.round(at * RATE), f = hz(note), tone = [1, 0.5, 0.3, 0.2, 0.13, 0.09].map((a) => a * 0.42);
  const parts = tone.map((a, n) => ({ a: a * level, w: (TAU * f * (n + 1) * Math.sqrt(1 + 0.0004 * (n + 1) ** 2)) / RATE, d: (2.6 * 2 ** ((60 - note) / 24)) / (1 + 0.65 * n) }));
  const low = filter();
  for (let i = 0; i < length * RATE; i++) {
    const t = i / RATE;
    let x = 0;
    for (const p of parts) x += p.a * Math.sin(p.w * i) * Math.exp(-t / p.d);
    x += t < 0.03 ? low((random() - 0.5) * level * 0.5, 900) * (1 - t / 0.03) : 0;
    x *= Math.min(1, t / 0.004) * clamp((length - t) / 0.4, 0, 1);
    put(bus.dry, from + i, x, pan); put(bus.room, from + i, x * 0.5, -pan * 0.5); put(bus.echo, from + i, x * 0.12, pan);
  }
}

/** A guitar with soft strings: noise that runs round and round and loses its edge (Karplus and Strong) */
function guitar(note, at, level, pan) {
  const from = Math.round(at * RATE), period = RATE / hz(note), size = Math.floor(period - 0.5), part = period - 0.5 - size;
  const line = new Float32Array(size + 1), finger = filter(), wood = filter();
  for (let i = 0; i <= size; i++) line[i] = finger(random() * 2 - 1, 2300, 0.7);
  // The finger lies at a fifth of the string.
  const start = line.slice(), place = Math.round(size / 5);
  for (let i = 0; i <= size; i++) line[i] = start[i] - 0.6 * start[(i + place) % (size + 1)];
  let last = 0, old = 0;
  const length = 2.4, loss = 0.5 ** (1 / (hz(note) * 0.75));
  for (let i = 0, k = 0; i < length * RATE; i++, k = (k + 1) % (size + 1)) {
    const now = line[k], next = line[(k + 1) % (size + 1)];
    // Between two samples, so that every string is in tune
    const x = now + (next - now) * (1 - part);
    line[k] = ((x + last) / 2) * loss; last = x;
    old += (x - old) * 0.5;
    const y = (old + 0.35 * wood(old, 210, 1.6)) * level * Math.min(1, i / 60) * clamp((length - i / RATE) / 0.3, 0, 1);
    put(bus.dry, from + i, y, pan); put(bus.room, from + i, y * 0.34, -pan * 0.4);
  }
}

/** The voice of the song: something between a wooden flute and somebody who hums */
function voice(note, at, length, level) {
  const from = Math.round(at * RATE), f = hz(note), breath = filter(), rest = filter(), end = length + 0.28;
  let phase = 0;
  for (let i = 0; i < end * RATE; i++) {
    const t = i / RATE;
    // It comes a little from below, and trembles only on long notes.
    const bend = 1 - 0.008 * Math.exp(-t / 0.045) + 0.0035 * Math.sin(TAU * 4.7 * t) * clamp((t - 0.35) / 0.5, 0, 1);
    phase += (f * bend) / RATE;
    const swell = Math.min(1, t / 0.075) * (0.86 + 0.14 * Math.sin(Math.PI * clamp(t / end, 0, 1))) * clamp((end - t) / 0.28, 0, 1) ** 1.5;
    const tone = Math.sin(TAU * phase) + 0.24 * Math.sin(TAU * phase * 2) + 0.12 * Math.sin(TAU * phase * 3) + 0.06 * Math.sin(TAU * phase * 4);
    const n = breath(random() * 2 - 1, f * 3);
    const x = (tone + 0.09 * (n - rest(n, f))) * swell * level;
    put(bus.dry, from + i, x, 0.05); put(bus.echo, from + i, x * 0.16); put(bus.room, from + i, x * 0.42);
  }
}

/** A round bass, as if played with the thumb */
function bass(note, at, length, level) {
  const from = Math.round(at * RATE), w = (TAU * hz(note + 12)) / RATE, end = length + 0.12;
  for (let i = 0; i < end * RATE; i++) {
    const t = i / RATE;
    const x = 0.7 * Math.sin(w * i) + 0.32 * Math.sin(w * 2 * i) * Math.exp(-t / 0.5) + 0.12 * Math.sin(w * 3 * i) * Math.exp(-t / 0.22);
    put(bus.dry, from + i, x * Math.min(1, t / 0.012) * Math.exp(-t / 1.6) * clamp((end - t) / 0.12, 0, 1) * level);
  }
}

/** A foot that taps on a wooden floor */
function tap(at, level) {
  const from = Math.round(at * RATE);
  let phase = 0;
  for (let i = 0; i < 0.3 * RATE; i++) {
    const t = i / RATE;
    phase += (58 + 34 * Math.exp(-t / 0.03)) / RATE;
    put(bus.dry, from + i, Math.sin(TAU * phase) * Math.exp(-t / 0.085) * Math.min(1, t / 0.004) * level);
  }
}

/** Brushes on a drum: they sweep more than they hit. */
function brush(at, level, length, pan) {
  const from = Math.round(at * RATE), low = filter(), rest = filter();
  for (let i = 0; i < length * 5 * RATE; i++) {
    const t = i / RATE, n = low(random() * 2 - 1, 5200);
    const x = (n - rest(n, 1500)) * Math.min(1, t / 0.012) * Math.exp(-t / length) * level;
    put(bus.dry, from + i, x, pan); put(bus.room, from + i, x * 0.25, pan);
  }
}

/** A car passes far away, from one side to the other */
function passing(at, length, level) {
  const from = Math.round(at * RATE), low = filter(), rest = filter();
  for (let i = 0; i < length * RATE; i++) {
    const t = (i / RATE / length) * 2 - 1, near = 1 / (1 + (t * 3.2) ** 2), n = low(random() * 2 - 1, 260 + 900 * near);
    put(bus.dry, from + i, (n - rest(n, 110)) * near * (1 - t * t) * level, clamp(t * 1.3, -0.9, 0.9));
  }
}

// ---------------------------------------------------------------- the score

/** People do not play like a clock: a few milliseconds early or late */
const human = () => (random() - 0.5) * 0.01;
/** Every second sixteenth comes a little late: that is the swing of the groove. */
const when = (bar, step) => (bar * 16 + step + (step % 2 ? 0.14 : 0)) * STEP + human();
const openAt = (seconds) => (PART[clamp(Math.floor(seconds / BAR), 0, BARS - 1)] === 'last' ? 1700 : 1200);
const play = (tune, bar, sound) => {
  let step = 0;
  for (const [note, length] of tune) {
    if (note) sound(note, when(bar, step), length * STEP, bar + Math.floor(step / 16));
    step += length;
  }
};
/** The second voice sings the next lower note of the chord. */
const below = (note, bar) => { const { keys: k } = CHORDS[LINE[bar]]; return Math.max(...[...k, ...k.map((n) => n + 12)].filter((n) => n <= note - 3)); };

for (let bar = 0; bar < BARS; bar++) {
  const chord = CHORDS[LINE[bar]], name = PART[bar], isChorus = name === 'chorus' || name === 'last', hasGroove = !['intro', 'end'].includes(name);
  if (bar === BARS - 1) break;
  if (bar === BARS - 2) {
    chord.keys.forEach((note, n) => { keys(note, bar * BAR + n * 0.06, 3.6, 0.085); guitar(note, bar * BAR + 0.03 + n * 0.08, 0.2, -0.3); });
    bass(chord.bass, bar * BAR, 2.6, 0.13);
    continue;
  }
  // The chords come before the beat and between the beats, which makes them light.
  const hits = isChorus ? [[0, 5], [6, 4], [11, 4]] : [[0, 6], [10, 5]];
  for (const [step, length] of hits) chord.keys.forEach((note, n) => keys(note, when(bar, step) + n * 0.006, length * STEP, (step ? 0.052 : 0.062) * (name === 'intro' ? 1.15 : 1), -0.12));
  if (isChorus || name === 'bridge' || name === 'end') for (const note of chord.pad) pad(note, bar * BAR, BAR, { chorus: 0.007, last: 0.009, bridge: 0.0085, end: 0.006 }[name], openAt);
  if (name !== 'bridge') [2, 4, 7, 9, 12, 14].forEach((step, n) => guitar(chord.keys[[1, 3, 2, 3, 1, 2][n]] + (chord.keys[0] < 52 ? 12 : 0), when(bar, step), name === 'intro' ? 0.15 : 0.12, -0.42));
  if (isChorus) for (let s = 0; s < 16; s += 1) drop(chord.pad[(s * 3 + bar) % 4] + 12, when(bar, s), s % 4 ? 0.032 : 0.045, s % 2 ? 0.6 : 0.3);
  if (hasGroove) {
    for (const [step, up, length] of [[0, 0, 4.5], [6, 0, 1.6], [10, 7, 2.5], [14, 12, 1.6]]) bass(chord.bass + up, when(bar, step), length * STEP, up === 12 ? 0.1 : step ? 0.13 : 0.18);
    tap(when(bar, 0), 0.26); tap(when(bar, 10), 0.19); if (bar % 2) tap(when(bar, 7), 0.1);
    for (const step of [4, 12]) { rim(when(bar, step), 0.045); brush(when(bar, step), 0.055, 0.07, 0.1); }
    for (let s = 0; s < 16; s++) brush(when(bar, s), [0.03, 0.013, 0.042, 0.017][s % 4], 0.02, 0.4);
    // A small sweep leads into the next part.
    if (PART[bar + 1] !== name) for (const s of [13, 14, 15]) brush(when(bar, s), 0.03 + (s - 12) * 0.014, 0.06, 0);
  }
}
const first = (n) => PARTS.slice(0, n).reduce((sum, [, line]) => sum + line.length, 0);
play(VERSE_TUNE, first(1), (n, at, l) => { keys(n, at, l, 0.125, 0.1); piano(n, at, 0.06, 0.1, 2); });
play(CHORUS_TUNE, first(2), (n, at, l) => { voice(n, at, l, 0.1); keys(n, at, l, 0.06, 0.2); });
play(VERSE_TUNE, first(3), (n, at, l) => { guitar(n, at, 0.36, 0.12); keys(n, at, l, 0.085, 0.1); });
play(CHORUS_TUNE, first(4), (n, at, l, bar) => { voice(n, at, l, 0.1); keys(n, at, l, 0.06, 0.2); voice(below(n, bar), at, l, 0.035); });
play(BRIDGE_TUNE, first(5), (n, at, l) => { voice(n, at, l, 0.09); piano(n - 12, at, 0.08, 0.2, 3); });
play(CHORUS_TUNE, first(6), (n, at, l, bar) => { voice(n, at, l, 0.1); piano(n, at, 0.1, 0.2, 2); voice(below(n, bar), at, l, 0.045); });
play(LAST_TUNE, first(7), (n, at, l) => { keys(n, at, l, 0.14, 0.1); piano(n, at, 0.07, 0.1, 3); });
passing(0.7 * BAR, 5, 0.075);
passing((BARS - 3.5) * BAR, 5.5, 0.06);

// ---------------------------------------------------------------- the desk

/** The echo goes from side to side, three sixteenths apart, and gets darker each time. */
{
  const size = Math.round(3 * STEP * RATE), lines = [new Float32Array(size), new Float32Array(size)], low = [filter(), filter()];
  for (let i = 0; i < N; i++) {
    const at = i % size, [l, r] = [lines[0][at], lines[1][at]];
    lines[0][at] = low[0](bus.echo[0][i] * 0.6 + bus.echo[1][i] * 0.4 + r * 0.44, 3600);
    lines[1][at] = low[1](l * 0.95 + bus.echo[1][i] * 0.2, 3600);
    bus.dry[0][i] += l * 0.75; bus.dry[1][i] += r * 0.75;
    bus.room[0][i] += l * 0.15; bus.room[1][i] += r * 0.15;
  }
}

/** A hall: eight delays that feed each other (Householder matrix), without the lows, which would only make mud */
const hall = stereo();
{
  const sizes = [1427, 1777, 2143, 2539, 2909, 3307, 3701, 4177], lines = sizes.map((n) => new Float32Array(n)), dark = new Float32Array(8);
  const gains = sizes.map((n) => 10 ** ((-3 * n) / RATE / 2.7));
  const lows = [filter(), filter()], early = Math.round(0.022 * RATE), out = new Float32Array(8);
  for (let i = 0; i < N; i++) {
    const input = [0, 1].map((s) => { const x = i >= early ? bus.room[s][i - early] : 0; return x - lows[s](x, 260); });
    let sum = 0;
    for (let k = 0; k < 8; k++) { dark[k] += 0.55 * (lines[k][i % sizes[k]] - dark[k]); out[k] = dark[k] * gains[k]; sum += out[k]; }
    for (let k = 0; k < 8; k++) lines[k][i % sizes[k]] = out[k] - sum / 4 + input[k % 2] * 0.5;
    hall[0][i] = (out[0] + out[2] - out[4] + out[6]) * 0.62; hall[1][i] = (out[1] - out[3] + out[5] + out[7]) * 0.62;
  }
}

const mix = stereo();
for (const s of [0, 1]) {
  const rumble = filter(), body = filter();
  for (let i = 0; i < N; i++) {
    const x = bus.dry[s][i] + hall[s][i];
    // Nothing below 28 Hz: small speakers cannot play it, and it only takes room.
    const clean = x - rumble(x, 28);
    // A touch more of the high tones: clear, but never sharp
    mix[s][i] = clean + 1.5 * (clean - body(clean, 2100, 0.6));
  }
}
/** A wider picture: more of what differs between left and right. The lows stay in the middle. */
{
  const low = filter();
  for (let i = 0; i < N; i++) {
    const [l, r] = [mix[0][i], mix[1][i]], side = (l - r) / 2, more = (side - low(side, 220)) * 0.45;
    mix[0][i] = l + more; mix[1][i] = r - more;
  }
}
/** Loud peaks are held down gently before they come (5 ms ahead), so that nothing is cut off and the rest stays clear. */
const GAIN = Number(process.env.GAIN ?? 1), TOP = 0.8, ahead = Math.round(0.005 * RATE);
let hold = 1;
const need = new Float32Array(N);
for (let i = N - 1; i >= 0; i--) {
  const top = Math.max(Math.abs(mix[0][i]), Math.abs(mix[1][i])) * GAIN;
  hold = Math.min(hold + (1 - hold) / ahead * 3, top > TOP ? TOP / top : 1);
  need[i] = hold;
}
let now = 1, held = 0, most = 1;
const data = Buffer.alloc(44 + N * 4);
data.write('RIFF', 0); data.writeUInt32LE(36 + N * 4, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16);
data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22); data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 4, 28);
data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  now = Math.min(need[i], now + (1 - now) * (1 / (0.12 * RATE)));
  held += now < 0.95; most = Math.min(most, now);
  // Silent at both ends
  const edge = Math.min(1, i / (0.05 * RATE), (N - i) / (2.2 * RATE));
  for (const s of [0, 1]) data.writeInt16LE(Math.round(clamp(mix[s][i] * GAIN * now * edge, -1, 1) * 32767 + random() - 0.5), 44 + i * 4 + s * 2);
}
writeFileSync(process.argv[2] ?? 'song.wav', data);
console.log(`${(N / RATE).toFixed(1)} s, ${BARS} bars; peaks held down ${((held / N) * 100).toFixed(1)} % of the time, at most ${(-20 * Math.log10(most)).toFixed(1)} dB`);
