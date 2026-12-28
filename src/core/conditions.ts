import { solar } from './solar';

/** `day` is the afternoon; older drives in the browser know it by this name. */
export type Daytime = 'morning' | 'noon' | 'day' | 'evening' | 'night';
/** Work and school, or a weekend or holiday */
export type Week = 'workday' | 'free';
export type Weather = 'clear' | 'rain' | 'fog';

export interface Conditions {
  solarTime?: number;
  snapshot?: import('./weather').Snapshot;
  daytime: Daytime;
  weather: Weather;
  /** Without it, it is a workday. */
  week?: Week;
}

export const CLEAR_DAY: Conditions = { daytime: 'day', weather: 'clear' };

/** How well the tyres hold the road: 1 is dry asphalt, with a friction of 0.9. So rain gets 0.61 and snow 0.25, in the middle of the usual figures. */
const GRIP: Record<Weather, number> = { clear: 1, fog: 0.92, rain: 0.68 };
const SNOW = 0.28;
export const gripOf = ({ weather, snapshot }: Conditions) => snapshot && snapshot.snowfall > 0 ? SNOW : GRIP[weather];

/** Metres at which one can still see something dark */
const FOG = { day: 110, night: 140 };
export const visibilityOf = ({ daytime, weather, snapshot }: Conditions) =>
  snapshot ? Math.min(20000, Math.max(75, snapshot.visibility)) : weather === 'fog' ? (daytime === 'night' ? FOG.night : FOG.day) : Infinity;

/** By law, the low beam has to be on in the dark and when rain or fog make it hard to see. */
export const needsLights = ({ daytime, weather, solarTime }: Conditions) =>
  weather !== 'clear' || (solarTime === undefined ? daytime === 'evening' || daytime === 'night' : solar(solarTime).elevation < 0);
export const needsWipers = ({ weather }: Conditions) => weather === 'rain';
