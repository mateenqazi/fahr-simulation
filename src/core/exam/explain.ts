import type { Fault, FaultId } from './faults';

const kmh = ({ place }: Fault) => Math.round(Math.abs(place.speed) * 3.6);

function whoGoesFirst({ place }: Fault) {
  switch (place.link.arrival.control) {
    case 'right': return 'There is no sign here, so cars from the right go first. When you turn left, oncoming cars go first too.';
    case 'stop': return 'You had a stop sign: stop, and let the cars on the main road go first.';
    case 'yield': return 'You had a give-way sign: slow down, and let the cars on the main road go first.';
    default: return 'When you turn left, let oncoming cars go first. Wait until there is a gap.';
  }
}

/** What a driving instructor would say about each fault. The numbers are those of the checks. */
const RIGHT: Record<FaultId, string | ((fault: Fault) => string)> = {
  speed: ({ place }) => `Drive no faster than ${place.limit} km/h here. Look at the speed now and then, above all after a sign.`,
  speedHigh: ({ place }) => `Drive no faster than ${place.limit} km/h here. Slow down before the sign, not after it.`,
  red: 'Stop before the line when the light is red, or red and yellow together. Drive on only when it is green.',
  stop: 'Stop completely at the line, even if nobody comes. Then look and drive on.',
  signal: 'Signal about 50 metres before the turn: after the look into the mirror, before the shoulder check.',
  signalWrong: 'Signal only to the side to which you turn. When you go straight on, switch the signal off.',
  shoulder: 'Look over your shoulder just before you turn, to the side to which you turn. A cyclist may be beside you.',
  shoulderEarly: 'Look over your shoulder just before the junction, not more than 6 seconds earlier. Somebody may come beside you in the meantime.',
  shoulderLate: 'Look over your shoulder before you steer, not while you are turning.',
  shoulderWrong: 'Look over the shoulder on the side to which you turn: left for a left turn, right for a right turn.',
  mirror: 'Look into the mirror first, about 60 metres before the turn. Then signal, then slow down.',
  mirrorEarly: 'Look into the mirror about 60 metres before the turn, not more than 10 seconds before the junction.',
  mirrorLate: 'Look into the mirror before you signal and slow down, not while you are turning.',
  lights: 'Switch on the headlights (L) before you start when it is dark, or when there is rain or fog.',
  wipers: 'Switch on the wipers (P) as soon as it rains.',
  wipersDry: 'Switch off the wipers (P) when it does not rain. They scratch a dry windscreen.',
  handbrake: 'Release the parking brake (H) before you start. While driving, use the normal brake.',
  kerb: 'Keep to the middle of your lane. In a right turn, drive a little further ahead before you steer.',
  offRoad: 'Stay on the road. Slow down before a bend or a turn, so that you do not need to steer hard.',
  wrongSide: 'Keep to the right of the centre line. After a turn, look at once for your side of the road.',
  laneSignal: 'First the mirror, then the signal, then the shoulder check. Signal before you move to the side.',
  laneMirror: 'Look into the mirror before you signal. It shows you if somebody comes from behind.',
  laneShoulder: 'Look over your shoulder just before you move to the side. The mirror does not show who is beside you.',
  laneCut: 'Change the lane only when there is enough room in front of you and behind you. If a car is close, wait and let it pass.',
  betweenLanes: 'Drive in the middle of one lane. Change over quickly, and do not stay on the line.',
  forbiddenTurn: 'This turn is not allowed. Follow the arrows and signs, and take the next way that is allowed.',
  turnLane: 'Look at the arrows on the road. Change into the lane for your direction early. If it is too late, go where your lane leads.',
  noEntry: 'Do not drive into a street with a red no-entry sign. It is a one-way street, and cars come towards you.',
  crash: 'Drive only as fast as you can still stop. Slow down to about 15 km/h for a turn.',
  crashCar: 'Look far ahead, keep your distance and brake early. If somebody has priority, wait.',
  giveWay: whoGoesFirst,
  zebra: 'Slow down before a zebra crossing. When somebody wants to cross, stop and wait until the road is free.',
  distance: 'In a town, keep at least one second behind the car in front: about 15 metres at 50 km/h. On a wet road, keep more.',
  pullOverMirror: 'Look into the mirror before you slow down and drive to the edge of the road.',
  pullOver: 'Signal right before you stop, and keep the signal on until the car stands.',
};

const tooFast = (fault: Fault) => `You drove ${kmh(fault)} km/h. ${fault.place.limit} km/h is allowed.`;
const HAPPENED: Record<FaultId, string | ((fault: Fault) => string)> = {
  speed: tooFast,
  speedHigh: tooFast,
  red: (f) => `You drove into the junction at ${kmh(f)} km/h while the light was red.`,
  stop: (f) => `You drove past the stop sign at ${kmh(f)} km/h.`,
  signal: 'Your signal was off when you came into the junction, and then you turned.',
  signalWrong: 'Your signal showed another direction than the one in which you went.',
  shoulder: 'You turned without a look over your shoulder.',
  shoulderEarly: 'You looked over your shoulder, but too long before the junction.',
  shoulderLate: 'You looked over your shoulder when the car was already turning.',
  shoulderWrong: 'You looked over the other shoulder, not to the side of your turn.',
  mirror: 'You turned without a look into the mirror.',
  mirrorEarly: 'You looked into the mirror, but too long before the junction.',
  mirrorLate: 'You looked into the mirror when the car was already turning.',
  lights: 'You drove for more than 8 seconds without headlights, although it was hard to see.',
  wipers: 'You drove for more than 8 seconds in the rain without wipers.',
  wipersDry: 'The wipers were on for more than 8 seconds, although it did not rain.',
  handbrake: (f) => `The parking brake was on while you drove ${kmh(f)} km/h.`,
  kerb: 'A corner of your car was over the kerb.',
  offRoad: (f) => `Your car left the road at ${kmh(f)} km/h.`,
  wrongSide: 'You drove for more than 2 seconds left of the centre line.',
  laneSignal: 'You changed the lane without a signal to that side.',
  laneMirror: 'You changed the lane without a look into the mirror in the 10 seconds before.',
  laneShoulder: 'You changed the lane without a look over your shoulder in the 5 seconds before.',
  laneCut: 'Another car in that lane was too close when you changed over.',
  betweenLanes: 'You drove for more than 4 seconds on the line between the two lanes.',
  forbiddenTurn: 'You went in a direction that is not allowed at this junction.',
  turnLane: 'Your lane does not lead in the direction in which you went.',
  noEntry: 'You drove against the direction of a one-way street.',
  crash: (f) => `You hit a house or a barrier at ${kmh(f)} km/h.`,
  crashCar: (f) => `You hit another car at ${kmh(f)} km/h.`,
  giveWay: 'You drove into the junction although a car with priority was close.',
  zebra: 'Somebody was on the zebra crossing, or wanted to cross, and you did not stop.',
  distance: 'For more than 2 seconds, you were less than half a second behind the car in front.',
  pullOverMirror: 'You stopped at the side without a look into the mirror in the 10 seconds before.',
  pullOver: 'You stopped at the side without a signal to the right.',
};

const say = (text: string | ((fault: Fault) => string), fault: Fault) => (typeof text === 'string' ? text : text(fault));

export const explain = (fault: Fault) => ({ happened: say(HAPPENED[fault.id], fault), right: say(RIGHT[fault.id], fault) });
