export type Daytime = 'day' | 'evening' | 'night';
export type Weather = 'clear' | 'rain' | 'fog';

export interface Conditions {
  daytime: Daytime;
  weather: Weather;
}

export const CLEAR_DAY: Conditions = { daytime: 'day', weather: 'clear' };

/** How well the tyres hold the road: 1 is dry asphalt. */
const GRIP: Record<Weather, number> = { clear: 1, fog: 0.92, rain: 0.62 };
export const gripOf = ({ weather }: Conditions) => GRIP[weather];

/** By law, the low beam has to be on in the dark and when rain or fog make it hard to see. */
export const needsLights = ({ daytime, weather }: Conditions) => daytime !== 'day' || weather !== 'clear';
export const needsWipers = ({ weather }: Conditions) => weather === 'rain';
