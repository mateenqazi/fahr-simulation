import type { Command } from './keymap';
import { TURN_SPEED, type Advice } from '../core/exam';

/** The key and the words for each advice */
export const HINTS: Record<Advice, { key?: Command; text: string }> = {
  handbrake: { key: 'handbrake', text: 'Release the parking brake' },
  tooFast: { key: 'brake', text: 'Slow down' },
  person: { key: 'brake', text: 'Stop: somebody wants to cross' },
  redLight: { key: 'brake', text: 'Red light: stop at the line' },
  stopSign: { key: 'brake', text: 'Stop sign: stop at the line' },
  giveWay: { key: 'brake', text: 'Give way: slow down and look' },
  lights: { key: 'lights', text: 'Switch on the headlights' },
  wipers: { key: 'wipers', text: 'Switch on the wipers' },
  wipersOff: { key: 'wipers', text: 'Switch off the wipers' },
  mirror: { key: 'mirror', text: 'Look into the mirror' },
  signalLeft: { key: 'signalLeft', text: 'Signal left' },
  signalRight: { key: 'signalRight', text: 'Signal right' },
  signalOff: { text: 'You go straight on: signal off' },
  signalOffRing: { text: 'Roundabout: signal only before you leave it' },
  slowForTurn: { key: 'brake', text: `Slow to ${TURN_SPEED}` },
  lookLeft: { key: 'lookLeft', text: 'Look left' },
  lookRight: { key: 'lookRight', text: 'Look right' },
  changeLeft: { key: 'left', text: 'Change to the left lane' },
  changeRight: { key: 'right', text: 'Change to the right lane' },
  laneTaken: { text: 'Wait: the other lane is not free' },
  busAhead: { key: 'brake', text: 'Bus with hazard lights: stay behind it' },
  busStands: { key: 'brake', text: 'Hazard lights at the stop: pass at walking pace, be ready to stop' },
  peopleAtDoors: { key: 'brake', text: 'People get off here: walking pace, or wait' },
  busLeaves: { key: 'brake', text: 'The bus signals: let it leave its stop' },
  siren: { key: 'right', text: 'Siren: move to the right edge and stop' },
  pullOver: { key: 'brake', text: 'Stop parallel to the right kerb, clear of junctions and crossings' },
};
