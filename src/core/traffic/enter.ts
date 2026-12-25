import { covers, type Vehicle } from '../car';
import { lanePoint } from '../town';
import { arrivesWithin, hasRed, mustGiveWay, sameNode, sameSide, waysMeet, type Approach } from './priority';

/** A car needs about this many seconds of free road to cross or turn, counted from the edge of the junction. */
const FREE_SECONDS = 4.5;
/** Cars that are still slow may speed up to about this, in m/s. */
const EXPECTED_SPEED = 10;
/** After this time, a car goes although others with priority stand still too. */
const PATIENCE = 5;

function exitIsFree(me: Approach, vehicles: Vehicle[]) {
  // The whole car has to fit behind the junction, with a little space in front.
  for (let s = 1; s < me.length + 3.5; s += 1.5) {
    const p = lanePoint(me.exit, me.exit.from.reach + s, me.into);
    if (vehicles.some((v) => v.speed < 3 && covers(v, p))) return false;
  }
  return true;
}

/** `closed` means red light, cars inside or a full exit: this car could not go, so this waiting time does not count for patience. */
export type Permission = 'go' | 'wait' | 'closed';

/** May this car drive into the junction now? `waited` is how long it has been standing at the open junction. */
export function mayEnter(me: Approach, others: Approach[], vehicles: Vehicle[], time: number, waited: number): Permission {
  if (hasRed(me, time)) return 'closed';
  const here = others.filter((o) => sameNode(me, o) && !sameSide(me, o) && waysMeet(me, o));
  if (here.some((o) => o.entered)) return 'closed';
  if (!exitIsFree(me, vehicles)) return 'closed';
  // Two lanes that end in one: the car in front goes first.
  const beside = others.filter((o) => o.arrival === me.arrival && o.lane !== me.lane && o.exit === me.exit && o.into === me.into);
  if (beside.some((o) => o.entered || o.distance < me.distance || (o.distance === me.distance && o.lane < me.lane))) return 'wait';
  const seconds = FREE_SECONDS + me.distance / Math.max(me.speed, 3);
  const priority = here.filter((o) => mustGiveWay(me, o) && !hasRed(o, time) && (o.distance < 8 || arrivesWithin(o, seconds, EXPECTED_SPEED)));
  const allStand = priority.every((o) => o.speed < 0.3);
  if (priority.length && !(allStand && waited > PATIENCE)) return 'wait';
  return 'go';
}
