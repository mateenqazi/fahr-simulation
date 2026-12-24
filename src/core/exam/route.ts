import { arms, control, DIRS, turnDir, type Dir } from '../town';
import type { Side, Turn } from './types';

/** The next junction and what to do there. */
export interface Plan {
  i: number;
  j: number;
  heading: Dir;
  turn: Turn;
  announced: boolean;
}

const QUARTERS: Record<Turn, number> = { straight: 0, right: 1, left: 3 };

export const TURN_SIDE: Record<Turn, Side> = { straight: 0, right: 1, left: -1 };

/** The number of clockwise quarter turns. */
export const turnStep = (turn: Turn) => QUARTERS[turn];

/** The turn between two directions, or undefined for turning back. */
export function turnBetween(heading: Dir, exit: Dir): Turn | undefined {
  const step = turnDir(exit, -heading);
  return (Object.keys(QUARTERS) as Turn[]).find((turn) => QUARTERS[turn] === step);
}

/** Chooses the next direction for a driver who leaves junction (i, j) in direction `heading`. */
export function planRoute(i: number, j: number, heading: Dir, random: () => number): Plan {
  for (;;) {
    i += DIRS[heading].x;
    j += DIRS[heading].z;
    const open = arms(i, j).filter((d) => d !== turnDir(heading, 2));
    if (control(i, j, heading) === 'bend') {
      heading = open[0];
      continue;
    }
    const exit = open[Math.floor(random() * open.length)];
    return { i, j, heading, turn: turnBetween(heading, exit)!, announced: false };
  }
}
