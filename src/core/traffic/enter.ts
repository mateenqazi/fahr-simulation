import { covers, type Vehicle } from '../car';
import { busLaneOf, lanePoint, lightState } from '../town';
import { aheadInRing, hasRoomInRing } from './ring';
import { arrivesWithin, hasRed, holdingPoint, mustGiveWay, sameNode, sameSide, stillWaits, waysMeet, type Approach } from './priority';

/** A car needs about this many seconds of free road to cross or turn, counted from the edge of the junction. */
const FREE_SECONDS = 4.5;
/** Cars that are still slow may speed up to about this, in m/s. */
const EXPECTED_SPEED = 10;
/** After this time, a car goes although others with priority stand still too. */
const PATIENCE = 5;
/** Seconds at the line after which a car that wants to turn left has seen that the oncoming cars leave no gap */
const NO_GAP = 3;
/** How hard an oncoming car brakes for a yellow light, in m/s². Who would have to brake harder drives on. */
const FOR_YELLOW = 3.5;

function exitIsFree(me: Approach, vehicles: Vehicle[]) {
  // The whole car has to fit behind the junction, with a little space in front.
  for (let s = 1; s < me.length + 3.5; s += 1.5) {
    const p = lanePoint(me.exit, me.exit.from.reach + s, me.into);
    if (vehicles.some((v) => v.speed < 3 && covers(v, p))) return false;
  }
  return true;
}

/** Driving into the junction only makes sense if a car gets this many metres into it. */
const WORTH = 2;

/**
 * `closed` means red light, cars inside or a full exit: this car could not go, so this waiting time does not count for patience.
 * `hold` means: at a green light, a car that turns left may drive into the junction and wait there for the oncoming cars.
 * `clear` means that it has waited for a gap in the oncoming traffic all the time, and turns left now that the others stop.
 */
export type Permission = 'go' | 'wait' | 'hold' | 'clear' | 'closed';

/** A bus that turns out of its bus lane swings into the lane beside it. */
const swingsOut = (me: Approach, o: Approach) =>
  waysMeet(me, o) && [me, o].some(({ length, turn }) => length > 8 && turn !== 'straight') && me.arrival.node.arms.some((arm) => arm.in.arrival === me.arrival && busLaneOf(arm.in));

const cannotStop = (o: Approach) => o.speed > 0.3 && o.distance < o.speed ** 2 / (2 * FOR_YELLOW) + 1;

/** Seconds from standing to the line, which is 0.4 metres before the junction */
const toLine = ({ distance }: Approach) => Math.sqrt((2 * Math.max(0, distance - 0.4)) / 2.2);

/** At yellow, the oncoming cars stop. That is the moment for those who have waited to turn left. */
function mayStartOnYellow(me: Approach, others: Approach[], vehicles: Vehicle[], time: number, stood: number) {
  // The front has to be over the line before the light is red.
  if (lightState(me.arrival, time + toLine(me)) !== 'yellow') return false;
  if (me.turn !== 'left' || stood < NO_GAP || !me.arrival.light || lightState(me.arrival, time) !== 'yellow') return false;
  const here = others.filter((o) => sameNode(me, o) && !sameSide(me, o) && waysMeet(me, o));
  return !here.some((o) => o.entered || cannotStop(o)) && exitIsFree(me, vehicles);
}

/** May this car drive into the junction now? `waited` is how long it has been standing at the open junction, `stood` how long at the line. */
export function mayEnter(me: Approach, others: Approach[], vehicles: Vehicle[], time: number, waited: number, stood = waited): Permission {
  if (hasRed(me, time)) return mayStartOnYellow(me, others, vehicles, time, stood) ? 'clear' : 'closed';
  const { round } = me.arrival.node;
  if (round && !hasRoomInRing(me, vehicles)) return 'closed';
  const here = round ? [] : others.filter((o) => sameNode(me, o) && !sameSide(me, o) && waysMeet(me, o));
  if (here.some((o) => o.entered && !stillWaits(o, me))) return 'closed';
  if (!exitIsFree(me, vehicles)) return 'closed';
  // Two lanes that end in one: the car in front goes first.
  const beside = others.filter((o) => o.arrival === me.arrival && o.lane !== me.lane && ((o.exit === me.exit && o.into === me.into) || swingsOut(me, o)));
  if (beside.some((o) => o.entered || o.distance < me.distance || (o.distance === me.distance && o.lane < me.lane))) return 'wait';
  if (round) {
    const cars = aheadInRing(me, others);
    return cars.length && !(cars.every((o) => o.speed < 0.3) && waited > PATIENCE) ? 'wait' : 'go';
  }
  const seconds = FREE_SECONDS + me.distance / Math.max(me.speed, 3);
  const priority = here.filter((o) => mustGiveWay(me, o) && !hasRed(o, time) && (o.distance < 8 || arrivesWithin(o, seconds, EXPECTED_SPEED)));
  const allStand = priority.every((o) => o.speed < 0.3);
  if (priority.length && !(allStand && waited > PATIENCE)) {
    const mayHold = me.arrival.control === 'light' && me.turn === 'left' && !beside.length && holdingPoint(me) > WORTH;
    return mayHold ? 'hold' : 'wait';
  }
  return 'go';
}

/** May a car that waits inside the junction to turn left go on? At yellow, the oncoming cars stop, and it clears the junction. */
export function mayClear(me: Approach, others: Approach[], time: number, waited: number): Permission {
  const here = others.filter((o) => sameNode(me, o) && !sameSide(me, o) && waysMeet(me, o));
  if (here.some((o) => o.entered && !stillWaits(o, me))) return 'wait';
  if (lightState(me.arrival, time) === 'yellow' && here.some((o) => mustGiveWay(me, o) && cannotStop(o))) return 'wait';
  const coming = here.filter((o) => mustGiveWay(me, o) && !hasRed(o, time) && (o.distance < 8 || arrivesWithin(o, FREE_SECONDS, EXPECTED_SPEED)));
  return coming.length && !(coming.every((o) => o.speed < 0.3) && waited > PATIENCE) ? 'wait' : 'go';
}
