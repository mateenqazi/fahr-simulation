import type { Link, Pose } from '../town';
import type { TrafficCar } from '../traffic';
import type { Text } from './types';

const FAULTS = {
  speed: { serious: false, de: 'Zu schnell gefahren', en: 'Drove over the speed limit' },
  speedHigh: { serious: true, de: 'Mehr als 20 km/h zu schnell', en: 'More than 20 km/h over the limit' },
  red: { serious: true, de: 'Rote Ampel überfahren', en: 'Drove through a red light' },
  stop: { serious: true, de: 'Am Stoppschild nicht angehalten', en: 'Did not stop at the stop sign' },
  signal: { serious: false, de: 'Beim Abbiegen nicht geblinkt', en: 'Did not signal before turning' },
  signalWrong: { serious: false, de: 'Falsch geblinkt', en: 'Signalled the wrong way' },
  shoulder: { serious: false, de: 'Schulterblick vergessen', en: 'Forgot the shoulder check before turning' },
  shoulderEarly: { serious: false, de: 'Schulterblick zu früh', en: 'Shoulder check too early' },
  shoulderLate: { serious: false, de: 'Schulterblick zu spät', en: 'Shoulder check too late: only when already turning' },
  shoulderWrong: { serious: false, de: 'Schulterblick zur falschen Seite', en: 'Looked over the wrong shoulder' },
  mirror: { serious: false, de: 'Spiegelblick vergessen', en: 'Forgot to check the mirror before turning' },
  mirrorEarly: { serious: false, de: 'Spiegelblick zu früh', en: 'Checked the mirror too early' },
  mirrorLate: { serious: false, de: 'Spiegelblick zu spät', en: 'Checked the mirror too late: only when already turning' },
  lights: { serious: false, de: 'Ohne Licht gefahren', en: 'Drove without headlights' },
  wipers: { serious: false, de: 'Scheibenwischer nicht eingeschaltet', en: 'Did not switch on the wipers' },
  wipersDry: { serious: false, de: 'Scheibenwischer auf trockener Scheibe', en: 'Used the wipers on a dry windscreen' },
  handbrake: { serious: false, de: 'Handbremse während der Fahrt angezogen', en: 'Pulled the parking brake while driving' },
  kerb: { serious: false, de: 'Bordstein berührt', en: 'Touched the kerb' },
  offRoad: { serious: true, de: 'Von der Fahrbahn abgekommen', en: 'Left the road' },
  wrongSide: { serious: true, de: 'Auf der Gegenfahrbahn gefahren', en: 'Drove on the wrong side of the road' },
  laneSignal: { serious: false, de: 'Beim Fahrstreifenwechsel nicht geblinkt', en: 'Did not signal before changing the lane' },
  laneMirror: { serious: false, de: 'Beim Fahrstreifenwechsel nicht in den Spiegel geschaut', en: 'Did not check the mirror before changing the lane' },
  laneShoulder: { serious: false, de: 'Schulterblick beim Fahrstreifenwechsel vergessen', en: 'Forgot the shoulder check before changing the lane' },
  laneCut: { serious: true, de: 'Beim Fahrstreifenwechsel ein anderes Auto gefährdet', en: 'Changed the lane too close to another car' },
  betweenLanes: { serious: false, de: 'Zwischen zwei Fahrstreifen gefahren', en: 'Drove between two lanes' },
  cycleLane: { serious: false, de: 'Auf dem Radfahrstreifen gefahren', en: 'Drove on the cycle lane' },
  forbiddenTurn: { serious: true, de: 'Verbotene Fahrtrichtung gewählt', en: 'Took a prohibited turn at the junction' },
  turnLane: { serious: false, de: 'Falsch eingeordnet: Richtung passt nicht zum Fahrstreifen', en: 'Went this way from the wrong lane' },
  noEntry: { serious: true, de: 'Verbotene Einfahrt: falsche Richtung in der Einbahnstraße', en: 'Ignored a no-entry sign: wrong way in a one-way street' },
  crash: { serious: true, de: 'Zusammenstoß mit einem Haus oder einer Absperrung', en: 'Hit a building or a barrier' },
  crashCar: { serious: true, de: 'Zusammenstoß mit einem Auto', en: 'Hit another car' },
  giveWay: { serious: true, de: 'Vorfahrt missachtet', en: 'Did not give way' },
  crashPerson: { serious: true, de: 'Zusammenstoß mit einer Person', en: 'Hit a person' },
  zebra: { serious: true, de: 'Fußgänger am Zebrastreifen nicht vorgelassen', en: 'Did not let a person cross first at the zebra crossing' },
  distance: { serious: false, de: 'Zu dicht aufgefahren', en: 'Drove too close to the car in front' },
  pullOverMirror: { serious: false, de: 'Vor dem Anhalten nicht in den Spiegel geschaut', en: 'Did not check the mirror before pulling over' },
  pullOver: { serious: false, de: 'Beim Anhalten nicht rechts geblinkt', en: 'Did not signal right when pulling over' },
  pullOverCycle: { serious: false, de: 'Auf einem Radfahr- oder Schutzstreifen angehalten', en: 'Stopped on a cycle lane' },
} satisfies Record<string, Text & { serious: boolean }>;

export type FaultId = keyof typeof FAULTS;

/** They are only noticed behind the junction, but they belong to the place where the car came in. */
export const BEFORE_TURN: ReadonlySet<FaultId> = new Set<FaultId>([
  'signal', 'signalWrong', 'shoulder', 'shoulderEarly', 'shoulderLate', 'shoulderWrong', 'mirror', 'mirrorEarly', 'mirrorLate', 'forbiddenTurn', 'turnLane',
]);

/** Where and when a fault happened */
export interface FaultPlace extends Pose {
  /** Seconds since the start. A fault at a turn is only noticed later, behind the junction. */
  time: number;
  /** m/s */
  speed: number;
  /** Speed limit in km/h */
  limit: number;
  /** The road of the car; in a junction, the one on which it came */
  link: Link;
}

/** What a check knows about a fault besides the car itself. The replay shows it. */
export interface Evidence {
  /** The other car */
  car?: TrafficCar;
  /** The moment of a look that came too early, in seconds since the start */
  looked?: number;
}

export interface Fault extends Text, Pick<Evidence, 'looked'> {
  id: FaultId;
  serious: boolean;
  /** When it was noticed, in seconds since the start */
  time: number;
  place: FaultPlace;
  /** The number of the other car in the frames of the recorder */
  other?: number;
}

/** Writes a fault down. With `pause`, the same fault does not count again for that many seconds. */
export type ReportFault = (id: FaultId, pause?: number, evidence?: Evidence) => void;

export class FaultList {
  readonly items: Fault[] = [];
  private quietUntil: Partial<Record<FaultId, number>> = {};

  /** Returns null when this fault was noted a moment ago. */
  add(id: FaultId, time: number, place: FaultPlace, pause = 0, more: Pick<Fault, 'other' | 'looked'> = {}): Fault | null {
    if (time < (this.quietUntil[id] ?? -1)) return null;
    this.quietUntil[id] = time + pause;
    const fault = { id, time, place, ...more, ...FAULTS[id] };
    this.items.push(fault);
    return fault;
  }

  get hasSerious() {
    return this.items.some((f) => f.serious);
  }
}
