import type { Service, Window } from '../../src/core/transit/calendar';
import type { Feed } from './gtfs.mjs';
export type Hours = Record<Service, number[]>;
export interface CountedLine {
  kind: 'bus' | 'tram';
  name: string;
  to: string;
  routes: string[];
  agencies: string[];
  stops: Map<string, Hours>;
  patterns: { stops: string[]; shape: string; trips: number }[];
}
export const HOURS: number;
export function kindOf(type: number): 'bus' | 'tram' | null;
export function daysOf(feed: Feed, addDays: (day: number, count: number) => number): number[];
export function countDepartures(feed: Feed, calendar: typeof import('../../src/core/transit/calendar')): { days: number[]; daysIn: Record<Service, number>; left: { otherKinds: number; notRunning: number }; lines: CountedLine[] };
export function inWindow(hours: Hours, window: Window): number;
