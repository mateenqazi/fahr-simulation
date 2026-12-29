import type { Fault, FaultId } from './faults';
import type { Text } from './types';

/** The five areas in which German examiners judge a drive */
export const COMPETENCIES = {
  observation: { de: 'Verkehrsbeobachtung', en: 'Observation' },
  positioning: { de: 'Fahrzeugpositionierung', en: 'Position on the road' },
  speed: { de: 'Geschwindigkeitsanpassung', en: 'Speed' },
  communication: { de: 'Kommunikation und Rücksicht', en: 'Signals and other people' },
  control: { de: 'Fahrzeugbedienung', en: 'Control of the car' },
} satisfies Record<string, Text>;
export type Competency = keyof typeof COMPETENCIES;

export const AREA_OF: Record<FaultId, Competency> = {
  speed: 'speed', speedHigh: 'speed', distance: 'speed', busPass: 'speed', stopPass: 'speed', busOvertake: 'communication', busLeave: 'communication', passengerDanger: 'communication', doorZone: 'speed',
  red: 'observation', yellow: 'observation', stop: 'observation', forbiddenTurn: 'observation', noEntry: 'observation',
  shoulder: 'observation', shoulderEarly: 'observation', shoulderLate: 'observation', shoulderWrong: 'observation',
  mirror: 'observation', mirrorEarly: 'observation', mirrorLate: 'observation',
  laneMirror: 'observation', laneShoulder: 'observation', pullOverMirror: 'observation', taskLook: 'observation',
  signal: 'communication', signalWrong: 'communication', laneSignal: 'communication', pullOver: 'communication',
  giveWay: 'communication', turnPerson: 'communication', zebra: 'communication', cyclistCut: 'communication', oncoming: 'communication',
  pedestrianClose: 'communication', emergencyBlocked: 'communication', laneCut: 'communication',
  kerb: 'positioning', offRoad: 'positioning', wrongSide: 'positioning', betweenLanes: 'positioning', turnLane: 'positioning', cyclistGap: 'positioning',
  cycleLane: 'positioning', busLane: 'positioning', pullOverCycle: 'positioning', pullOverSign: 'positioning',
  lights: 'control', wipers: 'control', wipersDry: 'control', handbrake: 'control', belt: 'control', seat: 'control', mirrorsSet: 'control',
  vehicleCheck: 'control', taskFailed: 'control', rollBack: 'control',
  crashTree: 'control', crashSignal: 'control', crashPost: 'control', crash: 'control', crashCar: 'control', crashCyclist: 'communication', crashPerson: 'communication',
};

export type Grade = 'veryGood' | 'good' | 'sufficient' | 'insufficient';
export const GRADES: Record<Grade, Text & { points: number }> = {
  veryGood: { de: 'sehr gut', en: 'very good', points: 4 },
  good: { de: 'gut', en: 'good', points: 3 },
  sufficient: { de: 'ausreichend', en: 'sufficient', points: 2 },
  insufficient: { de: 'ungenügend', en: 'not sufficient', points: 1 },
};

export interface Judgement {
  area: Competency;
  grade: Grade;
  /** The sum of the weights of all faults in this area */
  weight: number;
  faults: Fault[];
}

/** More weight than this in one area is not sufficient, even when everything else was fine. */
export const MOST_IN_AREA = 4;

function gradeOf(faults: readonly Fault[], weight: number): Grade {
  if (faults.some((f) => f.serious) || weight > MOST_IN_AREA) return 'insufficient';
  if (weight > 2) return 'sufficient';
  return weight > 0 ? 'good' : 'veryGood';
}

/** Judges all five areas. */
export function judge(faults: readonly Fault[]): Judgement[] {
  return (Object.keys(COMPETENCIES) as Competency[]).map((area) => {
    const own = faults.filter((f) => AREA_OF[f.id] === area);
    const weight = own.reduce((sum, f) => sum + f.weight, 0);
    return { area, weight, faults: own, grade: gradeOf(own, weight) };
  });
}
