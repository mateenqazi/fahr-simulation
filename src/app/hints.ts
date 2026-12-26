import { TURN_SPEED, type Advice } from '../core/exam';

/** The key and the words for each advice */
export const HINTS: Record<Advice, { key?: string; text: string }> = {
  handbrake: { key: 'H', text: 'Release the parking brake' },
  tooFast: { key: '↓', text: 'Slow down' },
  person: { key: '↓', text: 'Stop: somebody wants to cross' },
  redLight: { key: '↓', text: 'Red light: stop at the line' },
  stopSign: { key: '↓', text: 'Stop sign: stop at the line' },
  giveWay: { key: '↓', text: 'Give way: slow down and look' },
  lights: { key: 'L', text: 'Switch on the headlights' },
  wipers: { key: 'P', text: 'Switch on the wipers' },
  wipersOff: { key: 'P', text: 'Switch off the wipers' },
  mirror: { key: 'M', text: 'Look into the mirror' },
  signalLeft: { key: 'Q', text: 'Signal left' },
  signalRight: { key: 'E', text: 'Signal right' },
  signalOff: { text: 'You go straight on: signal off' },
  signalOffRing: { text: 'Roundabout: signal only before you leave it' },
  slowForTurn: { key: '↓', text: `Slow to ${TURN_SPEED}` },
  lookLeft: { key: 'Z', text: 'Look left' },
  lookRight: { key: 'X', text: 'Look right' },
  changeLeft: { key: '←', text: 'Change to the left lane' },
  changeRight: { key: '→', text: 'Change to the right lane' },
  laneTaken: { text: 'Wait: the other lane is not free' },
  siren: { key: '→', text: 'Siren: move to the right edge and stop' },
  pullOver: { key: '↓', text: 'Stop parallel to the right kerb, clear of junctions and crossings' },
};
