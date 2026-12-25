export { Exam, EXAM_JUNCTIONS, MAX_MINOR, START, startIn } from './Exam';
export { laneIsFree, laneOf } from './checks/laneChange';
export { isSpeeding } from './checks/speed';
export type { Fault, FaultId } from './faults';
export { adviceFor, TURN_SPEED, type Advice } from './advice';
export { routeAhead, TURN_SIDE, type Plan } from './route';
export type { Driver, Mode, Side, Text } from './types';
