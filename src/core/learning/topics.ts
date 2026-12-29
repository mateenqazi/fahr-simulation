import type { FaultId } from '../exam/faults';

export const topics = {
  rightFirst: 'Right before left', light: 'Traffic lights', stop: 'Stop signs', yield: 'Give way',
  left: 'Left turns', right: 'Right turns', roundabout: 'Roundabouts', zebra: 'Zebra crossings',
  lanes: 'Multi-lane roads', zone30: '30 km/h streets', fast: 'Faster roads',
  observation: 'Mirror and shoulder checks', cyclist: 'Cyclist safety', tram: 'Tram stops', bus: 'Bus stops',
  parallel: 'Parallel parking', bay: 'Bay parking', emergency: 'Emergency braking',
  turnAround: 'Turning around', hill: 'Hill starts',
};
export type Topic = keyof typeof topics;
export const keys = Object.keys(topics) as Topic[];
export type Evidence = Partial<Record<Topic, number>>;

const faults: Partial<Record<FaultId, Topic>> = {
  red: 'light', yellow: 'light', stop: 'stop', zebra: 'zebra', cyclistGap: 'cyclist', cyclistCut: 'cyclist',
  busPass: 'bus', busOvertake: 'bus', busLeave: 'bus', stopPass: 'tram', passengerDanger: 'tram',
  signal: 'observation', signalWrong: 'observation',
  shoulder: 'observation', shoulderLate: 'observation', shoulderEarly: 'observation', shoulderWrong: 'observation',
  mirror: 'observation', mirrorEarly: 'observation', mirrorLate: 'observation', laneMirror: 'observation',
  laneShoulder: 'observation', laneCut: 'lanes', betweenLanes: 'lanes', turnLane: 'lanes',
  laneSignal: 'lanes', cycleLane: 'cyclist', crashCyclist: 'cyclist', pullOverMirror: 'observation',
};
export function topicFor(id: FaultId): Topic | undefined {
  return faults[id];
}
