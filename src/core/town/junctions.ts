import { arms, GRID, type Dir } from './grid';

export type Control = 'light' | 'stop' | 'priority' | 'right' | 'bend';
export type Light = 'red' | 'redyellow' | 'green' | 'yellow';

/** Which rule applies to a driver who reaches junction (i, j) while driving in direction `heading`. */
export function control(i: number, j: number, heading: Dir): Control {
  const count = arms(i, j).length;
  if (count === 2) return 'bend';
  const northSouth = heading % 2 === 0;
  if (count === 4) {
    if (i === j) return 'light';
    return northSouth ? 'priority' : 'stop';
  }
  if (i === 0 || j === GRID - 1) return 'right';
  // T-junction on the main road: the stem has to stop.
  const mainIsNorthSouth = i === GRID - 1;
  return northSouth === mainIsNorthSouth ? 'priority' : 'stop';
}

const CYCLE = 24;
export function lightState(i: number, j: number, heading: Dir, time: number): Light {
  const t = (time + (i + j) * 5 + (heading % 2) * 12) % CYCLE;
  if (t < 8) return 'green';
  if (t < 11) return 'yellow';
  if (t < 23) return 'red';
  return 'redyellow';
}
