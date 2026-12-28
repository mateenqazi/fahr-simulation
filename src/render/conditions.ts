import { solar } from '../core/solar';
import { Color, Vector2 } from 'three/webgpu';
import { renderGroup, uniform } from 'three/tsl';

import { visibilityOf } from '../core/conditions';
import type { Conditions, Daytime } from '../core/conditions';

/** How the light looks. Colours are for the sky from top to horizon. */
export interface Look {
  zenith: string;
  middle: string;
  horizon: string;
  sun: { color: string; strength: number; from: [number, number, number] };
  /** Light from the whole sky. */
  ambient: number;
  fill: number;
  /** 0 no clouds, 1 grey sky */
  clouds: number;
  cloudColor: string;
  /** Haze per metre, see `hazeOf` */
  fog: number;
  /** For the tone curve in tone.ts */
  exposure: number;
  wet: number;
  /** How much snow lies: 0 none, 1 everything white. It also makes the falling drops flakes. */
  snow: number;
  /** Street lamps, windows and the lights of the other cars: 0 off, 1 on */
  lamps: number;
}

/** Haze per metre when dark things can be seen up to so many metres (5 % of the contrast is left there). */
export const hazeOf = (metres: number) => 3 / metres;

/**
 * The sun stands as on 21 June in Frankfurt at the time on the clock of the car (cockpit/info.ts): 7:40, 12:15, 15:05 and
 * 19:40 summer time, calculated with core/solar.ts. The light at night is a weak one for the shapes, not the real moon.
 * All strengths are ESTIMATES: on open ground, the shade gets about 20 % of the light around noon and 35 % with a low sun.
 */
const DAYTIMES: Record<Daytime, Look> = {
  morning: {
    zenith: '#4a7fb8', middle: '#a9c3d6', horizon: '#f0dcc0',
    sun: { color: '#ffdca8', strength: 3.6, from: [92, 34, -22] },
    ambient: 0.72, fill: 0.16, clouds: 0.38, cloudColor: '#fff1e0', fog: hazeOf(9000), exposure: 1.65, wet: 0, snow: 0, lamps: 0,
  },
  noon: {
    zenith: '#2a6cba', middle: '#78afe0', horizon: '#d6e6ee',
    sun: { color: '#fff7ea', strength: 3.9, from: [28, 86, 41] },
    ambient: 0.85, fill: 0.32, clouds: 0.34, cloudColor: '#ffffff', fog: hazeOf(14000), exposure: 1.25, wet: 0, snow: 0, lamps: 0,
  },
  day: {
    zenith: '#2f6fb8', middle: '#7fb2de', horizon: '#d3e2ea',
    sun: { color: '#fff1da', strength: 3.8, from: [-38, 84, 39] },
    ambient: 0.85, fill: 0.32, clouds: 0.42, cloudColor: '#ffffff', fog: hazeOf(12000), exposure: 1.3, wet: 0, snow: 0, lamps: 0,
  },
  evening: {
    zenith: '#34507f', middle: '#c08a78', horizon: '#f3b57a',
    sun: { color: '#ffab66', strength: 3.6, from: [-92, 27, -29] },
    ambient: 0.72, fill: 0.28, clouds: 0.5, cloudColor: '#f2a889', fog: hazeOf(10000), exposure: 1.6, wet: 0, snow: 0, lamps: 0.75,
  },
  night: {
    zenith: '#04070f', middle: '#0a1220', horizon: '#1b2433',
    sun: { color: '#8fb0e0', strength: 0.22, from: [-40, 80, -50] },
    ambient: 0.5, fill: 0.09, clouds: 0.3, cloudColor: '#1a2230', fog: hazeOf(6000), exposure: 1.7, wet: 0, snow: 0, lamps: 1,
  },
};

/** The same times below a closed cover of clouds: the sky from top to horizon, and how far the eye or camera opens */
const GREY: Record<Daytime, { sky: [string, string, string]; exposure: number }> = {
  morning: { sky: ['#87919b', '#a5adb3', '#bdc2c4'], exposure: 2.45 },
  noon: { sky: ['#8c98a3', '#a7b1b9', '#bcc4c9'], exposure: 2 },
  day: { sky: ['#8c98a3', '#a7b1b9', '#bcc4c9'], exposure: 2.1 },
  evening: { sky: ['#4d5361', '#77767f', '#98908e'], exposure: 2.9 },
  night: { sky: ['#05070b', '#0b0f16', '#161c26'], exposure: 1.9 },
};

/** Dry, under grey clouds: nearly all light comes from the sky. A little is left of the sun, so that cars do not float. */
function overcast(daytime: Daytime): Look {
  const base = DAYTIMES[daytime];
  const { sky: [zenith, middle, horizon], exposure } = GREY[daytime];
  const night = daytime === 'night';
  return {
    ...base, zenith, middle, horizon, exposure,
    sun: { ...base.sun, strength: base.sun.strength * 0.07 },
    ambient: base.ambient * (night ? 1.1 : 1.9), fill: night ? base.fill : 0.4,
    clouds: 1, cloudColor: middle, lamps: night ? 1 : base.lamps,
  };
}

function preset({ daytime, weather }: Conditions): Look {
  if (weather === 'clear') return DAYTIMES[daytime];
  const base = overcast(daytime);
  const night = daytime === 'night';
  const lamps = night ? 1 : 0.8;
  if (weather === 'rain') return { ...base, fog: hazeOf(1500), wet: 1, lamps };
  // In fog, the whole sky has one colour.
  const { horizon } = base;
  return {
    ...base, zenith: horizon, middle: horizon, cloudColor: horizon, clouds: 0,
    ambient: base.ambient * 0.62, exposure: base.exposure * 0.95, fog: hazeOf(visibilityOf({ daytime, weather })), wet: 0.15, lamps,
  };
}

const blend = (a: number, b: number, t: number) => a + (b - a) * t;
const tint = (a: string, b: string, t: number) => `#${new Color(a).lerp(new Color(b), t).getHexString()}`;
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** How much of the direct sun is left below clouds (0 to 1), after the formulas of Kasten and Czeplak for all light and for the light from the sky */
export const sunThrough = (clouds: number) => (1 - 0.75 * clouds ** 3.4) * (1 - clouds ** 2);

/** A dry sky with live clouds. Up to about 60 % the sky stays blue between them; then everything gets grey. */
function cloudy(clear: Look, grey: Look, clouds: number): Look {
  const t = smooth(0.6, 1, clouds);
  // White clouds send more light into the shade than a blue sky.
  const more = 1 + 0.8 * clouds * (1 - t);
  return {
    ...clear, clouds,
    zenith: tint(clear.zenith, grey.zenith, t), middle: tint(clear.middle, grey.middle, t),
    horizon: tint(clear.horizon, grey.horizon, t), cloudColor: tint(clear.cloudColor, grey.cloudColor, t),
    sun: { ...clear.sun, strength: clear.sun.strength * sunThrough(clouds) },
    ambient: blend(clear.ambient, grey.ambient, t) * more, fill: blend(clear.fill, grey.fill, t) * more,
    exposure: blend(clear.exposure, grey.exposure, t),
  };
}

/** Light on open ground, only to compare two looks */
const heightOf = ([x, y, z]: Look['sun']['from']) => Math.max(0, y / Math.hypot(x, y, z));
const lightOf = ({ sun, ambient, fill }: Look) => sun.strength * heightOf(sun.from) + 0.6 * ambient + fill;

export function lookOf(conditions: Conditions): Look {
  let base = { ...preset(conditions) };
  const { snapshot, solarTime, daytime, weather } = conditions;
  if (snapshot) {
    const clouds = snapshot.cloud_cover / 100;
    base = weather === 'clear' ? cloudy(base, overcast(daytime), clouds) : { ...base, clouds: weather === 'rain' ? Math.max(0.8, clouds) : 0 };
    base.fog = hazeOf(visibilityOf(conditions));
    if (snapshot.snowfall > 0) {
      // The service tells how much falls, not how much lies. Above zero, it melts: an ESTIMATE.
      base.snow = 1 - 0.6 * smooth(0, 3, snapshot.temperature_2m);
      base.wet = 0.35;
    }
  }
  if (solarTime === undefined) return base;
  const { from, elevation } = solar(solarTime);
  const daylight = Math.max(0, Math.min(1, (elevation + 6) / 10));
  // A lower sun than in the preset also gives less light to the sky.
  const low = Math.min(1, Math.max(0.6, Math.sqrt(Math.max(0, from[1]) / heightOf(base.sun.from))));
  const night = daytime === 'night';
  const look: Look = {
    ...base, lamps: Math.max(1 - daylight, weather === 'clear' ? 0 : 0.65),
    ambient: base.ambient * (night ? 1 : low * (0.55 + 0.45 * daylight)), fill: base.fill * (night ? 1 : low * (0.3 + 0.7 * daylight)),
    sun: { ...base.sun, from, strength: base.sun.strength * Math.min(1, Math.max(0, from[1] * 4)) },
  };
  // The eye and a camera open when there is less light, but not so much that it is all gone.
  look.exposure = base.exposure * (night ? 1 : Math.min(1.6, Math.max(0.85, (lightOf(base) / lightOf(look)) ** 0.4)));
  return look;
}

/** Values that materials read in each picture. */
export const LIVE = {
  horizon: uniform(new Color(DAYTIMES.day.horizon)).setGroup(renderGroup),
  /** Haze per metre */
  haze: uniform(DAYTIMES.day.fog).setGroup(renderGroup),
  wet: uniform(0),
  snow: uniform(0),
  foliage: uniform(new Color('#ffffff')),
  leafCover: uniform(1),
  wind: uniform(1),
  lamps: uniform(0),
  /** Seconds, for wind and rain */
  time: uniform(0),
  /** Metres in x and z by which the ground goes by in one picture */
  motion: uniform(new Vector2()),
};
// One buffer for all materials, written once for each picture. Otherwise each object has its own copy of every value.
for (const value of Object.values(LIVE)) value.setGroup(renderGroup);
