import { turnBetween, type Link, type Turn } from '../town';
import type { Side } from './types';

/** The next junction and what to do there. */
export interface Plan {
  /** The road on which the car arrives */
  link: Link;
  exit: Link;
  turn: Turn;
  announced: boolean;
}

export const TURN_SIDE: Record<Turn, Side> = { straight: 0, right: 1, left: -1 };

/** The roads on which a car can go on, without turning back */
export const exitsOf = (link: Link) => link.to.arms.map((arm) => arm.out).filter((out) => out.road !== link.road);

/** Chooses the next direction for a driver on this road. Bends need no direction. */
export function planRoute(link: Link, random: () => number): Plan {
  for (;;) {
    const open = exitsOf(link);
    if (link.arrival.control === 'bend') {
      link = open[0];
      continue;
    }
    const exit = open[Math.floor(random() * open.length)];
    const turn = turnBetween(link.arrival.heading, exit.path.pose(0).heading);
    return { link, exit, turn: turn === 'back' ? 'left' : turn, announced: false };
  }
}
