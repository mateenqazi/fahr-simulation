import { solar } from '../core/solar';
import { Color, Vector2 } from 'three/webgpu';
import { uniform } from 'three/tsl';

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
  fog: number;
  exposure: number;
  wet: number;
  /** Street lamps, windows and the lights of the other cars: 0 off, 1 on */
  lamps: number;
}

const DAYTIMES: Record<Daytime, Look> = {
  morning: {
    zenith: '#4a7fb8', middle: '#a9c3d6', horizon: '#f0dcc0',
    sun: { color: '#ffdca8', strength: 3.3, from: [95, 36, 30] },
    ambient: 0.85, fill: 0.95, clouds: 0.38, cloudColor: '#fff1e0', fog: 0.0028, exposure: 0.84, wet: 0, lamps: 0,
  },
  noon: {
    zenith: '#2a6cba', middle: '#78afe0', horizon: '#d6e6ee',
    sun: { color: '#fff7ea', strength: 3.8, from: [15, 100, 45] },
    ambient: 1, fill: 1.2, clouds: 0.34, cloudColor: '#ffffff', fog: 0.002, exposure: 0.8, wet: 0, lamps: 0,
  },
  day: {
    zenith: '#2f6fb8', middle: '#7fb2de', horizon: '#d3e2ea',
    sun: { color: '#fff1da', strength: 3.6, from: [45, 80, 60] },
    ambient: 0.95, fill: 1.15, clouds: 0.42, cloudColor: '#ffffff', fog: 0.0022, exposure: 0.82, wet: 0, lamps: 0,
  },
  evening: {
    zenith: '#34507f', middle: '#c08a78', horizon: '#f3b57a',
    sun: { color: '#ffab66', strength: 3.2, from: [-95, 30, 48] },
    ambient: 0.75, fill: 0.6, clouds: 0.5, cloudColor: '#f2a889', fog: 0.003, exposure: 0.85, wet: 0, lamps: 0.75,
  },
  night: {
    zenith: '#04070f', middle: '#0a1220', horizon: '#1b2433',
    sun: { color: '#8fb0e0', strength: 0.22, from: [-40, 80, -50] },
    ambient: 0.5, fill: 0.09, clouds: 0.3, cloudColor: '#1a2230', fog: 0.0045, exposure: 1.15, wet: 0, lamps: 1,
  },
};

const GREY: Record<Daytime, [string, string, string]> = {
  morning: ['#87919b', '#a5adb3', '#bdc2c4'],
  noon: ['#8c98a3', '#a7b1b9', '#bcc4c9'],
  day: ['#8c98a3', '#a7b1b9', '#bcc4c9'],
  evening: ['#4d5361', '#77767f', '#98908e'],
  night: ['#05070b', '#0b0f16', '#161c26'],
};

function preset({ daytime, weather }: Conditions): Look {
  const base = DAYTIMES[daytime];
  if (weather === 'clear') return base;
  const [zenith, middle, horizon] = GREY[daytime];
  const night = daytime === 'night';
  const fog = weather === 'fog';
  return {
    ...base,
    // In fog, the whole sky has one colour.
    zenith: fog ? horizon : zenith, middle: fog ? horizon : middle, horizon,
    sun: { ...base.sun, strength: base.sun.strength * (weather === 'rain' ? 0.16 : 0.12) },
    ambient: base.ambient * (night ? 1.1 : 0.9),
    fill: base.fill * (night ? 1 : 1.3),
    clouds: fog ? 0 : 1,
    cloudColor: fog ? horizon : middle,
    fog: weather === 'rain' ? 0.0075 : night ? 0.022 : 0.028,
    wet: weather === 'rain' ? 1 : 0.15,
    lamps: night ? 1 : 0.8,
  };
}

export function lookOf(conditions: Conditions): Look {
  const base = { ...preset(conditions) };
  const sample = conditions.snapshot;
  if (sample) {
    base.clouds = sample.cloud_cover / 100;
    base.fog = Math.max(0.001, Math.min(0.04, 1.73 / Math.max(1, sample.visibility)));
    base.sun = { ...base.sun, strength: base.sun.strength * (1 - 0.75 * base.clouds) };
  }
  if (!conditions.solarTime) return base;
  const { from, elevation } = solar(conditions.solarTime);
  const daylight = Math.max(0, Math.min(1, (elevation + 6) / 10));
  return {
    ...base, lamps: Math.max(1 - daylight, conditions.weather === 'clear' ? 0 : 0.65),
    ambient: base.ambient * (0.55 + 0.45 * daylight), fill: base.fill * (0.3 + 0.7 * daylight),
    sun: { ...base.sun, from, strength: base.sun.strength * Math.min(1, Math.max(0, from[1] * 4)) },
  };
}

/** Values that materials read in each picture. */
export const LIVE = {
  horizon: uniform(new Color(DAYTIMES.day.horizon)),
  haze: uniform(DAYTIMES.day.fog),
  wet: uniform(0),
  foliage: uniform(new Color('#ffffff')),
  leafCover: uniform(1),
  wind: uniform(1),
  lamps: uniform(0),
  /** Seconds, for wind and rain */
  time: uniform(0),
  /** Metres in x and z by which the ground goes by in one picture */
  motion: uniform(new Vector2()),
};
