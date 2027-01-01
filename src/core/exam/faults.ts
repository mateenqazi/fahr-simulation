import { SPEED_CHECK } from '../simulationConfig';
import type { CarState } from '../car';
import type { Link, Pose } from '../town';
import type { TrafficCar } from '../traffic';
import type { Decision, Measurements } from './decision';
import type { Assessment } from './assess';
import type { Text } from './types';

const FAULTS = {
  speed: { serious: false, de: 'Zu schnell gefahren', en: 'Drove over the speed limit' },
  speedHigh: { serious: true, de: `Mehr als ${SPEED_CHECK.seriousExcessKmh} km/h zu schnell`, en: `More than ${SPEED_CHECK.seriousExcessKmh} km/h over the limit` },
  red: { serious: true, de: 'Rote Ampel überfahren', en: 'Drove through a red light' },
  yellow: { serious: false, de: 'Bei Gelb weitergefahren, obwohl Anhalten möglich war', en: 'Drove on at a yellow light although stopping was possible' },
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
  busLane: { serious: false, de: 'Auf dem Busfahrstreifen gefahren', en: 'Drove in the bus lane' },
  forbiddenTurn: { serious: true, de: 'Verbotene Fahrtrichtung gewählt', en: 'Took a prohibited turn at the junction' },
  turnLane: { serious: false, de: 'Falsch eingeordnet: Richtung passt nicht zum Fahrstreifen', en: 'Went this way from the wrong lane' },
  noEntry: { serious: true, de: 'Verbotene Einfahrt: falsche Richtung in der Einbahnstraße', en: 'Ignored a no-entry sign: wrong way in a one-way street' },
  crash: { serious: true, de: 'Zusammenstoß mit einem Haus oder einer Absperrung', en: 'Hit a building or a barrier' },
  crashTree: { serious: true, de: 'Zusammenstoß mit einem Baum', en: 'Hit a tree' },
  crashPost: { serious: true, de: 'Zusammenstoß mit einem Gegenstand am Straßenrand', en: 'Hit something beside the road' },
  crashSignal: { serious: true, de: 'Zusammenstoß mit einem Ampelmast', en: 'Hit a traffic light pole' },
  crashCar: { serious: true, de: 'Zusammenstoß mit einem Auto', en: 'Hit another car' },
  giveWay: { serious: true, de: 'Vorfahrt missachtet', en: 'Did not give way' },
  crashPerson: { serious: true, de: 'Zusammenstoß mit einer Person', en: 'Hit a person' },
  turnPerson: { serious: true, de: 'Beim Abbiegen Fußgänger nicht durchgelassen', en: 'Did not let people cross while turning' },
  zebra: { serious: true, de: 'Fußgänger am Zebrastreifen nicht vorgelassen', en: 'Did not let a person cross first at the zebra crossing' },
  distance: { serious: false, de: 'Zu dicht aufgefahren', en: 'Drove too close to the car in front' },
  pullOverMirror: { serious: false, de: 'Vor dem Anhalten nicht in den Spiegel geschaut', en: 'Did not check the mirror before pulling over' },
  pullOver: { serious: false, de: 'Beim Anhalten nicht rechts geblinkt', en: 'Did not signal right when pulling over' },
  pullOverCycle: { serious: false, de: 'Auf einem Radfahr- oder Schutzstreifen angehalten', en: 'Stopped on a cycle lane' },
  pullOverSign: { serious: false, de: 'Im Haltverbot angehalten', en: 'Stopped where stopping is not allowed' },
  crashCyclist: { serious: true, de: 'Zusammenstoß mit einem Radfahrer', en: 'Hit a cyclist' },
  cyclistGap: { serious: false, de: 'Radfahrer mit zu wenig Abstand überholt', en: 'Passed a cyclist too closely' },
  cyclistCut: { serious: true, de: 'Radfahrer beim Rechtsabbiegen gefährdet', en: 'Turned right across the way of a cyclist' },
  oncoming: { serious: true, de: 'Gegenverkehr an der Engstelle behindert', en: 'Did not let oncoming traffic pass at an obstacle' },
  pedestrianClose: { serious: true, de: 'Fußgänger auf der Fahrbahn gefährdet', en: 'Endangered a person who was crossing the road' },
  busPass: { serious: false, de: 'Zu schnell an einem Bus mit Warnblinklicht vorbeigefahren', en: 'Passed a bus with hazard lights too fast' },
  busOvertake: { serious: true, de: 'Einen Bus überholt, der sich mit Warnblinklicht der Haltestelle näherte', en: 'Overtook a bus that came to its stop with hazard lights' },
  busLeave: { serious: false, de: 'Einem Bus das Abfahren von der Haltestelle nicht ermöglicht', en: 'Did not let a bus leave its stop' },
  stopPass: { serious: false, de: 'Zu schnell an ein- und aussteigenden Fahrgästen vorbeigefahren', en: 'Passed people who got on and off too fast' },
  passengerDanger: { serious: true, de: 'Fahrgäste an der Haltestelle gefährdet', en: 'Endangered passengers at a stop' },
  doorZone: { serious: false, de: 'Zu dicht und zu schnell an parkenden Autos vorbeigefahren', en: 'Passed parked cars too closely and too fast' },
  emergencyBlocked: { serious: true, de: 'Einsatzfahrzeug nicht durchgelassen', en: 'Did not make way for an emergency vehicle' },
  belt: { serious: false, de: 'Ohne Sicherheitsgurt losgefahren', en: 'Moved off without the seat belt' },
  seat: { serious: false, de: 'Sitz vor der Fahrt nicht richtig eingestellt', en: 'Did not adjust the seat before driving' },
  mirrorsSet: { serious: false, de: 'Spiegel vor der Fahrt nicht richtig eingestellt', en: 'Did not adjust the mirrors before driving' },
  vehicleCheck: { serious: false, de: 'Frage zur Sicherheitskontrolle falsch beantwortet', en: 'Wrong answer about the safety check of the car' },
  rollBack: { serious: false, de: 'Beim Anfahren am Berg zurückgerollt', en: 'Rolled back when starting on a hill' },
  taskLook: { serious: false, de: 'Bei der Grundfahraufgabe nicht umgeschaut', en: 'Did not look around during the exercise' },
  taskFailed: { serious: true, de: 'Grundfahraufgabe nicht geschafft', en: 'Did not complete the driving exercise' },
} satisfies Record<string, Text & { serious: boolean }>;

export type FaultId = keyof typeof FAULTS;
export const FAULT_NAMES: readonly Text[] = Object.values(FAULTS);

/** They are only noticed behind the junction, but they belong to the place where the car came in. */
export const BEFORE_TURN: ReadonlySet<FaultId> = new Set<FaultId>([
  'signal', 'signalWrong', 'shoulder', 'shoulderEarly', 'shoulderLate', 'shoulderWrong', 'mirror', 'mirrorEarly', 'mirrorLate', 'forbiddenTurn', 'turnLane', 'yellow',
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
  /** Where the examiner wanted to go at the next junction, if it was known */
  exit?: Link;
}

/** What a check knows about a fault besides the car itself. The replay shows it. */
export interface Evidence {
  /** The other car */
  car?: TrafficCar;
  side?: -1 | 1;
  measurements?: Measurements;
  contact?: Decision['contact'];
  /** The moment of a look that came too early, in seconds since the start */
  looked?: number;
  /** The smallest distance to the car in front */
  gap?: { metres: number; seconds: number };
  /** The car and the time, when the fault has happened earlier */
  at?: { car: CarState; time: number };
  /** In a roundabout: the road on which the car has left it */
  exit?: Link;
  /** Who was there, where, and what was expected; one or two sentences */
  note?: string;
}

export interface Fault extends Text, Pick<Evidence, 'looked' | 'gap' | 'note'> {
  id: FaultId;
  decision?: Decision;
  serious: boolean;
  /** How much it counts: 1 is a usual minor fault. It depends on the situation. */
  weight: number;
  /** Why it counts more or less than usual */
  reason?: string;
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
  add(
    id: FaultId, time: number, place: FaultPlace, pause = 0, more: Pick<Fault, 'other' | 'looked' | 'gap' | 'note'> = {},
    judged: (serious: boolean, before: number) => Assessment = (serious) => ({ serious, weight: 1 }),
  ): Fault | null {
    if (time < (this.quietUntil[id] ?? -1)) return null;
    this.quietUntil[id] = time + pause;
    const before = this.items.filter((f) => f.id === id).length;
    const fault: Fault = { id, time, place, ...more, ...FAULTS[id], ...judged(FAULTS[id].serious, before) };
    this.items.push(fault);
    return fault;
  }

  /** The weights of all minor faults together */
  get weight() {
    return this.items.reduce((sum, f) => sum + (f.serious ? 0 : f.weight), 0);
  }

  get hasSerious() {
    return this.items.some((f) => f.serious);
  }
}
