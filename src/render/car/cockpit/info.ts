import type { Entry } from '../../../core/entry';
import type { Daytime, Weather } from '../../../core/conditions';
import type { Point, Town, Turn } from '../../../core/town';

/** Everything that the displays of the car show. */
export interface DashInfo {
  entry?: Entry;
  /** Slope of the road; 0.1 is 10 % uphill */
  grade?: number;
  /** Without help, as in the real test, the car shows no map and does not warn of the speed. */
  help: boolean;
  glass?: number;
  plan?: import('../../../core/exam/route').Plan | null;
  /** For the map */
  town: Town;
  trams?: readonly (Point & { heading: number })[];
  /** The way ahead, for the map */
  route: readonly Point[];
  x: number;
  z: number;
  heading: number;
  /** m/s */
  speed: number;
  throttle: number;
  manualGear?: number;
  motion?: import('../../../core/car').CarState['motion'];
  limit: number;
  reverse: boolean;
  /** In reverse with the rear camera: the angle of the front wheels, the point around which the car turns, and the free metres behind it */
  rear?: { steer: number; pivot: number; room: number } | null;
  handbrake: boolean;
  /** -1 left, 0 none, 1 right */
  signal: number;
  blink: boolean;
  /** The next direction of the examiner; at a roundabout, the number of the exit and its direction in radians, seen from the way in; and the lanes before the junction from left to right */
  next: { turn: Turn; ring: { exit: number; turned: number } | null; metres: number; lanes: { turns: Turn[]; fits: boolean }[] } | null;
  /** The low beam of this car */
  lights: boolean;
  /** The main beam, also while it is flashed */
  mainBeam?: boolean;
  wipers: boolean;
  abs: boolean;
  daytime: Daytime;
  /** The real moment at which the drive began, with the sun of Frankfurt */
  solarTime?: number;
  weather: Weather;
  /** Seconds since the start of the drive */
  time: number;
}

export const FONT = 'system-ui, sans-serif';
const CLOCK: Record<Daytime, number> = { morning: 7 * 60 + 40, noon: 12 * 60 + 15, day: 15 * 60 + 5, evening: 19 * 60 + 40, night: 22 * 60 + 15 };
const DEGREES: Record<Daytime, number> = { morning: 14, noon: 22, day: 21, evening: 17, night: 9 };

/** Minutes since midnight in Frankfurt, wherever this computer is */
export function berlinMinutes(moment: number) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: 'numeric', minute: 'numeric' }).formatToParts(moment);
  const [hour, minute] = ['hour', 'minute'].map((type) => Number(parts.find((p) => p.type === type)!.value));
  return (hour % 24) * 60 + minute;
}

/** Minutes of the day on the clock in the car */
export const minutesOf = ({ daytime, solarTime, time }: Pick<DashInfo, 'daytime' | 'solarTime' | 'time'>) =>
  (solarTime === undefined ? CLOCK[daytime] : berlinMinutes(solarTime)) + Math.floor(time / 60);

export function clockOf(info: DashInfo) {
  const minutes = minutesOf(info);
  return `${Math.floor(minutes / 60) % 24}:${String(minutes % 60).padStart(2, '0')}`;
}

export const degreesOf = ({ daytime, weather }: DashInfo) => `${DEGREES[daytime] - (weather === 'clear' ? 0 : 4)} °C`;
