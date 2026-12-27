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

/** How well the tyres hold the road: 1 is dry asphalt. */
const GRIP: Record<Weather, number> = { clear: 1, fog: 0.92, rain: 0.62 };
export const gripOf = ({ weather, snapshot }: Conditions) => snapshot && snapshot.snowfall > 0 ? 0.38 : GRIP[weather];

/** By law, the low beam has to be on in the dark and when rain or fog make it hard to see. */
export const needsLights = ({ daytime, weather }: Conditions) => daytime === 'evening' || daytime === 'night' || weather !== 'clear';
export const needsWipers = ({ weather }: Conditions) => weather === 'rain';
