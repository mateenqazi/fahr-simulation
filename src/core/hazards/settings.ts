import type { Daytime, Week } from '../conditions';

/** From an empty town at night to the rush hour */
export type Density = 'quiet' | 'light' | 'normal' | 'dense' | 'rush';

/** On workdays, everybody drives to work in the morning, and home in the evening. On free days, people sleep long, and noon is the busiest time. */
const BY_TIME: Record<Week, Record<Daytime, Density>> = {
  workday: { morning: 'rush', noon: 'dense', day: 'normal', evening: 'dense', night: 'quiet' },
  free: { morning: 'light', noon: 'rush', day: 'dense', evening: 'light', night: 'quiet' },
};
/** The part of the day to which a time on the clock belongs, in minutes since midnight */
export const daytimeAt = (minutes: number): Daytime =>
  minutes < 5 * 60 || minutes >= 21 * 60 ? 'night' : minutes < 10 * 60 ? 'morning' : minutes < 14 * 60 ? 'noon' : minutes < 16.5 * 60 ? 'day' : 'evening';
export const densityAt = (daytime: Daytime, week: Week = 'workday'): Density => BY_TIME[week][daytime];

export interface HazardSettings {
  density: Density;
  /** Cyclists, buses, trams, roadworks, people who cross anywhere, doors, emergency vehicles */
  hazards: boolean;
}

/** How many cars drive around, compared with the usual number of a town */
const CARS: Record<Density, number> = { quiet: 0.25, light: 0.5, normal: 1, dense: 1.6, rush: 2.3 };
export const carsFor = (usual: number, density: Density) => Math.max(2, Math.round(usual * CARS[density]));

/** How many roads have an obstacle or somebody who crosses without a zebra crossing */
export const SHARE: Record<Density, { obstacle: number; stray: number; door: number }> = {
  quiet: { obstacle: 0.06, stray: 0.05, door: 0.01 },
  light: { obstacle: 0.1, stray: 0.15, door: 0.03 },
  normal: { obstacle: 0.18, stray: 0.3, door: 0.05 },
  dense: { obstacle: 0.26, stray: 0.45, door: 0.08 },
  rush: { obstacle: 0.26, stray: 0.55, door: 0.1 },
};
/** People at each zebra crossing: how often a second and a third one walk there, and the most seconds until somebody comes back */
export const WALKERS: Record<Density, { second: number; third: number; rest: number }> = {
  quiet: { second: 0.1, third: 0, rest: 30 },
  light: { second: 0.35, third: 0, rest: 18 },
  normal: { second: 0.6, third: 0, rest: 10 },
  dense: { second: 0.85, third: 0.2, rest: 9 },
  rush: { second: 0.95, third: 0.4, rest: 8 },
};
/** Special vehicles around the driver */
export const SPECIALS: Record<Density, { cyclist: number; bus: number; tram: number }> = {
  quiet: { cyclist: 1, bus: 1, tram: 0 },
  light: { cyclist: 2, bus: 1, tram: 1 },
  normal: { cyclist: 4, bus: 2, tram: 1 },
  dense: { cyclist: 7, bus: 3, tram: 2 },
  rush: { cyclist: 9, bus: 4, tram: 2 },
};
