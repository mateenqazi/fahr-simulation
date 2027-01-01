import { displayedKmh } from '../car/speed';
import type { Fault, FaultId } from './faults';
import { isTooShort, STEPS } from './steps';
import { exitNumber } from '../town';

/** Every sentence has to be true whenever its check reports the fault: in rain, at the final stop, after waiting. */
type Sentence = string | ((fault: Fault) => string);

const kmh = ({ place }: Fault) => displayedKmh(place.speed);

function whoGoesFirst({ place }: Fault) {
  if (place.link.to.round) return 'Everybody who drives into a roundabout gives way to the cars in it. They come from the left: slow down, look, and wait for a gap.';
  const oncoming = 'When you turn left, oncoming cars go first too.';
  switch (place.link.arrival.control) {
    case 'right': return `There is no sign here, so cars from the right go first. ${oncoming}`;
    case 'stop': return `You had a stop sign: stop, and let the cars on the main road go first. ${oncoming}`;
    case 'yield': return `You had a give-way sign: slow down, and let the cars on the main road go first. ${oncoming}`;
    default: return 'When you turn left, let oncoming cars go first. Wait until there is a gap.';
  }
}

/** On a short road, nobody can do this step at its usual place: what was done before the last junction does not count. */
const whereToLook = ({ place }: Fault) =>
  isTooShort(place.link, 'mirror') ? 'directly behind the last junction or bend' : `about ${STEPS.mirror} metres before the turn`;

/** What a driving instructor would say about each fault. The numbers are those of the checks. */
const RIGHT: Record<FaultId, Sentence> = {
  speed: ({ place }) => `Drive no faster than ${place.limit} km/h here. Look at the speed now and then, above all after a sign.`,
  speedHigh: ({ place }) => `Drive no faster than ${place.limit} km/h here. Slow down before the sign, not after it.`,
  red: 'Stop before the line when the light is red, or red and yellow together. Drive on only when it is green.',
  yellow: 'Yellow means: wait before the line, if you can still stop with normal braking. Drive on only when you are too close for that.',
  stop: 'Stop completely at the line, even if nobody comes. Then look and drive on.',
  signal: ({ place }) => (isTooShort(place.link, 'signal')
    ? 'This road is short: signal directly behind the last junction or bend, after the look into the mirror and before the shoulder check.'
    : `Signal about ${STEPS.signal} metres before the turn: after the look into the mirror, before the shoulder check.`),
  signalWrong: 'Signal only to the side to which you turn. When you go straight on, switch the signal off.',
  shoulder: 'Look over your shoulder just before you turn, to the side to which you turn. A cyclist may be beside you.',
  shoulderEarly: 'Look over your shoulder just before the junction, not more than 6 seconds earlier: somebody may have come beside you in the meantime. If you have to wait, look again before you drive on.',
  shoulderLate: 'Look over your shoulder before you steer, not while you are turning.',
  shoulderWrong: 'Look over the shoulder on the side to which you turn: left for a left turn, right for a right turn.',
  mirror: (f) => `Look into the mirror first, ${whereToLook(f)}. Then signal, then slow down.`,
  mirrorEarly: (f) => `Look into the mirror ${whereToLook(f)}, not more than 10 seconds before the junction. If you have to wait, look again before you drive on.`,
  mirrorLate: 'Look into the mirror before you signal and slow down, not while you are turning.',
  lights: 'Switch on the headlights (L) before you start: in the evening, at night, in rain and in fog.',
  wipers: 'Switch on the wipers (P) as soon as it rains.',
  wipersDry: 'Switch off the wipers (P) when it does not rain. They scratch a dry windscreen.',
  handbrake: 'Release the parking brake (H) before you start. While driving, use the normal brake.',
  kerb: 'Keep a little distance from the kerb, also when you stop at the side. In a right turn, drive a little further ahead before you steer.',
  offRoad: 'Stay on the road. Slow down before a bend or a turn, so that you do not need to steer hard.',
  wrongSide: 'Keep to the right half of the road. After a turn, look at once for your side.',
  laneSignal: 'First the mirror, then the signal, then the shoulder check. Keep the signal on until you are in the other lane.',
  laneMirror: 'Look into the mirror before you signal. It shows you if somebody comes from behind.',
  laneShoulder: 'Look over your shoulder just before you move to the side. The mirror does not show who is beside you.',
  laneCut: 'Change the lane only when there is enough room in front of you and behind you. If a car is close, wait and let it pass.',
  betweenLanes: 'Drive in the middle of one lane. Change over quickly, and do not stay on the line.',
  cycleLane: 'The lane behind the solid line is only for bicycles. Stay left of it, and cross it only where you turn.',
  busLane: 'The lane with BUS on the road is not for cars. Drive in the lane to its left, and cross it only where its line is broken, to turn right.',
  forbiddenTurn: 'This turn is not allowed. Follow the arrows and signs, and take the next way that is allowed.',
  turnLane: 'Look at the arrows on the road. Change into the lane for your direction early. If it is too late, go where your lane leads.',
  noEntry: 'Do not drive into a street with a red no-entry sign. It is a one-way street, and cars come towards you.',
  crash: 'Drive only as fast as you can still stop. Slow down to about 15 km/h for a turn.',
  crashTree: 'Slow down before bends and keep the car on the road, clear of trees along the kerb.',
  crashPost: 'Keep the car on the road. Lamps, stops and post boxes stand close behind the kerb.',
  crashSignal: 'Leave room for the front corner of the car when turning past a traffic light.',
  crashCar: 'Look far ahead, keep your distance and brake early. If somebody has priority, wait.',
  crashPerson: 'Watch the pavements and the zebra crossings. When somebody is near the road, slow down and be ready to stop.',
  giveWay: whoGoesFirst,
  turnPerson: 'Whoever turns lets people cross the road into which they turn, also when the car has green. Turn slowly, look at the crossing beside you, and wait before it.',
  zebra: 'Slow down before a zebra crossing. When somebody wants to cross, stop, and wait until nobody is on the crossing any more.',
  distance: (f) => (f.place.limit > 50
    ? `Out of town and on fast roads, keep half of your speed in metres: about ${Math.round(Math.max(50, kmh(f)) / 2)} metres at ${Math.max(50, kmh(f))} km/h, or two seconds. On a wet road, keep more.`
    : 'In a town, keep at least one second behind the car in front: about 15 metres at 50 km/h. On a wet road, keep more.'),
  pullOverMirror: 'Look into the mirror before you slow down and drive to the edge of the road.',
  pullOver: 'Signal right before you stop, and keep the signal on until the car stands.',
  pullOverCycle: 'Stopping on a cycle lane is not allowed, with a solid or a broken line. Drive on to a street without one.',
  pullOverSign: 'A round blue sign with a red cross forbids stopping. Drive on until it does not count any more, and stop there.',
  crashCyclist: 'Cyclists are small and quick. Keep 1.5 metres to the side, and look over your right shoulder before you turn right.',
  cyclistGap: 'Keep at least 1.5 metres to the side when you pass a cyclist in town, and 2 metres out of town. If there is no room, stay behind.',
  cyclistCut: 'Look over your right shoulder directly before you turn right. Let cyclists who go straight on pass first.',
  oncoming: 'When the obstacle is on your side of the road, stop before it and let oncoming cars pass. Drive around it when the road is free.',
  pedestrianClose: 'Slow down when somebody is on the road, also without a zebra crossing. Stop if they cannot get out of your way in time.',
  busPass: 'When a bus stands with its hazard lights on, pass it only at walking pace, in both directions, and be ready to stop.',
  busOvertake: 'A bus that comes to its stop with hazard lights must not be overtaken. Stay behind it, and pass it only when it stands, at walking pace.',
  busLeave: 'When a bus signals to leave its stop, slow down and let it go. Pass only if you could not stop softly any more.',
  stopPass: 'Where people get on and off over the lane, drive past on the right only at walking pace and with room to the side. Wait if somebody is in the way.',
  passengerDanger: 'Watch the doors. When people get on or off, stop before the first door and wait until nobody is on the road any more.',
  doorZone: 'Keep about one metre to parked cars. If there is no room, drive slowly: a door may open, or a child may come out between the cars.',
  emergencyBlocked: 'When you hear the siren, signal right, move to the right edge and stop until the vehicle has passed. On two lanes, make way between the lanes.',
  belt: 'Fasten the seat belt before you move off, also for a short drive.',
  seat: 'Set the seat so that you can press the pedals fully, with your knees still a little bent.',
  mirrorsSet: 'Set the mirrors after the seat: a narrow strip of your own car, the rest is the road behind you.',
  vehicleCheck: 'Read about tyres, lights, brakes and warning lamps again. The examiner asks about them before the drive.',
  rollBack: 'Keep the parking brake on, accelerate a little, and release the brake only when the car wants to move forward.',
  taskLook: 'Look around before and during every exercise: over both shoulders and into the mirrors.',
  taskFailed: 'Practise this exercise alone in the training menu. Drive slowly: there is no prize for speed.',
};

const tooFast = (fault: Fault) => `You drove ${kmh(fault)} km/h. ${fault.place.limit} km/h is allowed.`;
/** Rounded up: a look 10.2 seconds before is more than the 10 seconds that are allowed. */
const tooEarly = (where: string) => ({ looked, place }: Fault) => {
  const when = looked === undefined ? 'too long' : `${Math.ceil(place.time - looked)} seconds`;
  return `You looked ${where} ${when} before the junction, and not again.`;
};

const HAPPENED: Record<FaultId, Sentence> = {
  speed: tooFast,
  speedHigh: tooFast,
  red: (f) => `You drove into the junction at ${kmh(f)} km/h while the light was red.`,
  yellow: 'The light changed to yellow when you still had enough room to stop, and you drove into the junction.',
  stop: (f) => `You drove past the stop sign at ${kmh(f)} km/h.`,
  signal: 'Your signal was off when you came into the junction, and then you turned.',
  signalWrong: 'Your signal showed another direction than the one in which you went.',
  shoulder: 'You turned without a look over the shoulder on that side.',
  shoulderEarly: tooEarly('over your shoulder'),
  shoulderLate: 'You looked over your shoulder when the car was already turning.',
  shoulderWrong: 'Shortly before the turn, you looked only over the other shoulder.',
  mirror: ({ place }) => (isTooShort(place.link, 'mirror') ? 'Behind the last junction or bend, you did not look into the mirror any more.' : 'You turned without a look into the mirror.'),
  mirrorEarly: tooEarly('into the mirror'),
  mirrorLate: 'You looked into the mirror when the car was already turning.',
  lights: 'You drove for more than 8 seconds without headlights.',
  wipers: 'You drove for more than 8 seconds in the rain without wipers.',
  wipersDry: 'The wipers were on for more than 8 seconds, although it did not rain.',
  handbrake: (f) => `The parking brake was on while you drove ${kmh(f)} km/h.`,
  kerb: 'A corner of your car was over the kerb.',
  offRoad: (f) => `Your car left the road at ${kmh(f)} km/h.`,
  wrongSide: 'You drove for more than 2 seconds on the left half of the road.',
  laneSignal: 'Your signal to that side was off when you changed the lane.',
  laneMirror: 'You changed the lane without a look into the mirror in the 10 seconds before.',
  laneShoulder: 'You changed the lane without a look over the shoulder on that side in the 5 seconds before.',
  laneCut: 'Another car in that lane was too close when you changed over.',
  betweenLanes: 'You drove for more than 4 seconds on the line between the two lanes.',
  cycleLane: 'You drove for more than 3 seconds over the solid line of the cycle lane.',
  busLane: ({ place }) => (Math.abs(place.speed) < 0.5 ? 'You stopped in a bus lane.' : 'You drove for more than 3 seconds in the bus lane.'),
  forbiddenTurn: 'You went in a direction that is not allowed at this junction.',
  turnLane: 'Your lane does not lead in the direction in which you went.',
  noEntry: 'You drove against the direction of a one-way street.',
  crash: (f) => `You hit a house or a barrier at ${kmh(f)} km/h.`,
  crashTree: (f) => `You hit a tree at ${kmh(f)} km/h.`,
  crashPost: (f) => `You hit a lamp, a sign or something else beside the road at ${kmh(f)} km/h.`,
  crashSignal: (f) => `You hit a traffic light pole at ${kmh(f)} km/h.`,
  crashCar: (f) => `You hit another car at ${kmh(f)} km/h.`,
  crashPerson: (f) => `You hit a person at ${kmh(f)} km/h.`,
  giveWay: 'You drove into the junction although a car with priority was close.',
  turnPerson: 'Somebody was crossing the road into which you turned, and you drove onto the crossing in front of them.',
  zebra: 'Somebody was on the zebra crossing, or wanted to cross, and you did not let them cross first.',
  distance: ({ gap }) => {
    const usual = 'For more than 2 seconds, you were much too close to the car in front.';
    return gap ? `${usual} The smallest gap was about ${Math.round(gap.metres)} metres, or ${gap.seconds.toFixed(1)} seconds.` : usual;
  },
  pullOverMirror: 'You stopped at the side without a look into the mirror in the 10 seconds before.',
  pullOver: 'You stopped at the side without a signal to the right in the 5 seconds before.',
  pullOverCycle: 'There was a cycle lane at the kerb where you stopped.',
  pullOverSign: 'You stopped at a kerb where a sign forbids stopping.',
  crashCyclist: (f) => `You hit a cyclist at ${kmh(f)} km/h.`,
  cyclistGap: 'You passed a cyclist with too little room to the side.',
  cyclistCut: 'You turned right while a cyclist was beside or just behind your car.',
  oncoming: 'You drove around an obstacle on your side although a car came towards you.',
  pedestrianClose: (f) => `You passed somebody on the road very closely at ${kmh(f)} km/h.`,
  busPass: (f) => `You passed the standing bus at ${kmh(f)} km/h.`,
  busOvertake: (f) => `You overtook the bus at ${kmh(f)} km/h.`,
  busLeave: (f) => `You drove past the bus at ${kmh(f)} km/h while it wanted to leave.`,
  stopPass: (f) => `You drove past the open doors at ${kmh(f)} km/h.`,
  passengerDanger: (f) => `You came very close to a passenger at ${kmh(f)} km/h.`,
  doorZone: (f) => `You drove ${kmh(f)} km/h with less than 70 centimetres to the parked cars.`,
  emergencyBlocked: 'An emergency vehicle with a siren had to wait behind you.',
  belt: 'You moved off, and your seat belt was not fastened.',
  seat: 'You moved off, and the seat was still in the position of the last driver.',
  mirrorsSet: 'You moved off, and at least one mirror did not show the road behind you.',
  vehicleCheck: 'Your answer before the drive was wrong.',
  rollBack: 'The car rolled back more than 30 centimetres before it moved forward.',
  taskLook: 'You did not look over your shoulder or into a mirror during the exercise.',
  taskFailed: 'You did not complete the exercise in two attempts.',
};

/** In a roundabout, the steps belong to the exit and not to the way in. */
const RIGHT_IN_RING: Partial<Record<FaultId, Sentence>> = {
  signal: 'Signal right before you leave a roundabout: as soon as you have passed the last exit before yours. For the first exit, signal directly behind the entry.',
  signalWrong: 'Never signal when you drive into a roundabout. In it, signal right only when you have passed the last exit before yours.',
  shoulder: 'Look over your right shoulder just before you leave the roundabout. A cyclist may be beside you.',
  shoulderEarly: 'Look over your right shoulder just before you leave the roundabout, not more than 6 seconds earlier.',
  shoulderLate: 'Look over your right shoulder before you steer out of the roundabout, not while you are leaving it.',
  mirror: (f) => `Check the mirror ${whereToLook(f).replace('the turn', 'the roundabout')} and again before leaving the roundabout.`,
  mirrorEarly: 'Look into the mirror again before you leave the roundabout, not more than 10 seconds before.',
  mirrorLate: 'Look into the mirror before you leave the roundabout, not when you are already on the next road.',
  wrongSide: 'Turn right into a roundabout, and drive around the island against the clock.',
};
const HAPPENED_IN_RING: Partial<Record<FaultId, Sentence>> = {
  signal: ({ place: { link, exit } }) => `You left the roundabout at exit ${exit ? exitNumber(link, exit) : 1} without a signal to the right.`,
  signalWrong: ({ place: { link, x, z } }) => {
    if (Math.hypot(x - link.to.x, z - link.to.z) < link.to.round!.outer) return 'Your signal to the right was on, but you drove past the next exit.';
    return link.path.project({ x, z }).far < link.road.half ? 'Your signal was on when you drove into the roundabout.' : 'You left the roundabout with a signal to the left.';
  },
  shoulder: 'You left the roundabout without a look over your right shoulder.',
  shoulderEarly: ({ looked, place }) => `You looked over your right shoulder ${Math.ceil(place.time - (looked ?? place.time))} seconds before you left the roundabout, and not again.`,
  shoulderLate: 'You looked over your right shoulder when the car was already leaving the roundabout.',
  mirror: 'You drove through the roundabout without a look into the mirror.',
  mirrorEarly: ({ looked, place }) => `You looked into the mirror ${Math.ceil(place.time - (looked ?? place.time))} seconds before you left the roundabout, and not again.`,
  mirrorLate: 'You looked into the mirror when the car was already leaving the roundabout.',
  giveWay: 'You drove into the roundabout although a car in it was close.',
  wrongSide: 'You drove around the island of the roundabout with the clock, against the traffic.',
};
function isInRoundabout({ id, place: { link, x, z } }: Fault) {
  if (!link.to.round) return false;
  return id !== 'wrongSide' || Math.hypot(x - link.to.x, z - link.to.z) < link.to.reach;
}

const say = (sentence: Sentence, fault: Fault) => (typeof sentence === 'string' ? sentence : sentence(fault));

export const explain = (fault: Fault) => {
  const ring = isInRoundabout(fault);
  return { happened: [say((ring && HAPPENED_IN_RING[fault.id]) || HAPPENED[fault.id], fault), fault.note, fault.reason].filter(Boolean).join(' '), right: say((ring && RIGHT_IN_RING[fault.id]) || RIGHT[fault.id], fault) };
};
