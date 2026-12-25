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
  forbiddenTurn: { serious: true, de: 'Verbotene Fahrtrichtung gewählt', en: 'Took a prohibited turn at the junction' },
  turnLane: { serious: false, de: 'Falsch eingeordnet: Richtung passt nicht zum Fahrstreifen', en: 'Went this way from the wrong lane' },
  noEntry: { serious: true, de: 'Verbotene Einfahrt: falsche Richtung in der Einbahnstraße', en: 'Ignored a no-entry sign: wrong way in a one-way street' },
  crash: { serious: true, de: 'Zusammenstoß mit einem Haus oder einer Absperrung', en: 'Hit a building or a barrier' },
  crashCar: { serious: true, de: 'Zusammenstoß mit einem Auto', en: 'Hit another car' },
  giveWay: { serious: true, de: 'Vorfahrt missachtet', en: 'Did not give way' },
  zebra: { serious: true, de: 'Am Zebrastreifen nicht angehalten', en: 'Did not stop for a person at the zebra crossing' },
  distance: { serious: false, de: 'Zu dicht aufgefahren', en: 'Drove too close to the car in front' },
  pullOverMirror: { serious: false, de: 'Vor dem Anhalten nicht in den Spiegel geschaut', en: 'Did not check the mirror before pulling over' },
  pullOver: { serious: false, de: 'Beim Anhalten nicht rechts geblinkt', en: 'Did not signal right when pulling over' },
} satisfies Record<string, Text & { serious: boolean }>;

export type FaultId = keyof typeof FAULTS;

export interface Fault extends Text {
  id: FaultId;
  serious: boolean;
  time: number;
}

/** Writes a fault down. With `pause`, the same fault does not count again for that many seconds. */
export type ReportFault = (id: FaultId, pause?: number) => void;

export class FaultList {
  readonly items: Fault[] = [];
  private quietUntil: Partial<Record<FaultId, number>> = {};

  /** Returns false when this fault was noted a moment ago. */
  add(id: FaultId, time: number, pause = 0) {
    if (time < (this.quietUntil[id] ?? -1)) return false;
    this.quietUntil[id] = time + pause;
    this.items.push({ id, time, ...FAULTS[id] });
    return true;
  }

  get hasSerious() {
    return this.items.some((f) => f.serious);
  }
}
