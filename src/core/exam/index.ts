export { Exam, EXAM_JUNCTIONS, MAX_MINOR, START, startIn } from './Exam';
export { laneOf } from './checks/laneChange';
export { isSpeeding } from './checks/speed';
export { BEFORE_TURN, type Fault, type FaultId } from './faults';
export { explain } from './explain';
export { frameAt, type Frame, type RecordedCar } from './Recorder';
export { adviceFor, STEPS, TURN_SPEED, type Advice } from './advice';
export { routeAhead, TURN_SIDE, type Plan } from './route';
export type { Driver, Mode, Side, Text } from './types';
