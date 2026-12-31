import { assessed } from '../learning/coverage';
import { AREA_OF, COMPETENCIES, GRADES, type Competency } from '../exam/competencies';
import type { FaultId } from '../exam/faults';
import type { TaskId } from '../exam/tasks';
import type { Requirement } from '../routing/requirements';
import type { DriveRecord, SavedFault } from './record';

const AREAS = Object.keys(COMPETENCIES) as Competency[];
/** Shorter drives say nothing about how somebody drives. */
const LONG_ENOUGH = 60;
const isCounted = (d: DriveRecord) => d.seconds >= LONG_ENOUGH && d.session.kind !== 'task';

export interface Progress {
  drives: number;
  minutes: number;
  kilometres: number;
  tests: number;
  passed: number;
  /** For each counted drive, the oldest first: the date and 1 to 4 points in each area */
  course: { date: string; points: Record<Competency, number>; average: number }[];
  /** How the last five drives compare with the five before, in points; null when there are too few */
  change: number | null;
}

const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;

export function progressOf(records: readonly DriveRecord[]): Progress {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  const tests = sorted.filter((d) => d.session.kind === 'exam' && (d.result === 'passed' || d.result === 'failed'));
  const course = sorted.filter(isCounted).map((d) => {
    const points = Object.fromEntries(AREAS.map((a) => [a, assessed(a, d.areas[a].weight, d.encounters, d.uncertainLooks) ? GRADES[d.areas[a].grade]?.points ?? 1 : 0])) as Record<Competency, number>;
    return { date: d.date, points, average: mean(Object.values(points).filter(Boolean)) };
  }).filter(c => Number.isFinite(c.average));
  const [now, before] = [course.slice(-5), course.slice(-10, -5)];
  return {
    drives: records.length, minutes: Math.round(records.reduce((s, d) => s + d.seconds, 0) / 60), kilometres: Math.round(records.reduce((s, d) => s + d.metres, 0) / 100) / 10,
    tests: tests.length, passed: tests.filter((d) => d.result === 'passed').length, course,
    change: before.length >= 3 ? Math.round((mean(now.map((c) => c.average)) - mean(before.map((c) => c.average))) * 100) / 100 : null,
  };
}

/** The same fault at the same place, with the number of times that it happened */
export interface Mistake {
  fault: SavedFault;
  drive: DriveRecord;
  count: number;
  /** Date of the last time */
  last: string;
}

/** Metres in which two faults belong to the same place */
const SAME_PLACE = 35;

/** All mistakes of the last drives, without repetitions, the most important first */
export function mistakesOf(records: readonly DriveRecord[]): Mistake[] {
  const list: Mistake[] = [];
  for (const drive of [...records].sort((a, b) => b.date.localeCompare(a.date))) for (const fault of drive.faults) {
    const known = list.find((m) => m.fault.id === fault.id && m.drive.session.map === drive.session.map && Math.hypot(m.fault.x - fault.x, m.fault.z - fault.z) < SAME_PLACE);
    if (known) known.count++;
    else list.push({ fault, drive, count: 1, last: drive.date });
  }
  const rank = ({ fault, count }: Mistake) => (fault.serious ? 5 : fault.weight) * count;
  return list.sort((a, b) => rank(b) - rank(a) || b.last.localeCompare(a.last));
}

export type Recommendation = { title: string; why: string } & (
  | { kind: 'route'; requirements: Requirement[] }
  | { kind: 'task'; task: TaskId }
  | { kind: 'junction'; mistake: Mistake }
  | { kind: 'test'; minutes: number }
  | { kind: 'preparation' }
);

/** What helps against each fault */
const ROUTES: { title: string; faults: FaultId[]; requirements: Requirement[] }[] = [
  { title: 'Right of way and signs', faults: ['giveWay', 'stop'], requirements: ['rightFirst', 'stop', 'yield'] },
  { title: 'Traffic lights', faults: ['red', 'yellow'], requirements: ['light', 'left', 'right'] },
  { title: 'Turning: mirror, signal, shoulder', faults: ['signal', 'signalWrong', 'shoulder', 'shoulderEarly', 'shoulderLate', 'shoulderWrong', 'mirror', 'mirrorEarly', 'mirrorLate', 'cyclistCut'], requirements: ['left', 'right', 'light'] },
  { title: 'Several lanes', faults: ['laneSignal', 'laneMirror', 'laneShoulder', 'laneCut', 'betweenLanes', 'turnLane', 'busLane'], requirements: ['lanes', 'left', 'light'] },
  { title: '30 km/h zones and speed', faults: ['speed', 'speedHigh', 'doorZone', 'busPass', 'stopPass'], requirements: ['zone30', 'rightFirst', 'oneway'] },
  { title: 'People at crossings', faults: ['zebra', 'turnPerson', 'pedestrianClose', 'crashPerson'], requirements: ['zebra', 'zone30'] },
  { title: 'Buses and trams at stops', faults: ['busOvertake', 'busLeave', 'passengerDanger'], requirements: ['lanes', 'light'] },
  { title: 'One-way streets', faults: ['noEntry', 'forbiddenTurn', 'wrongSide'], requirements: ['oneway', 'zone30', 'left'] },
];
const EXERCISES: { task: TaskId; title: string; faults: FaultId[] }[] = [
  { task: 'emergency', title: 'Emergency braking', faults: ['distance', 'crashCar', 'crash', 'crashTree', 'crashSignal', 'crashPost', 'crashPerson', 'crashCyclist'] },
  { task: 'parallel', title: 'Parallel parking', faults: ['kerb', 'pullOver', 'pullOverMirror', 'pullOverSign'] },
  { task: 'turnAround', title: 'Turning around', faults: ['offRoad', 'taskLook'] },
  { task: 'hill', title: 'Hill start', faults: ['rollBack', 'handbrake'] },
];

/** Only the last drives count, and newer ones more. */
const RECENT = 12;
const FADE = 0.85;

/** Suggests what to practise next. Everything comes from the drives on this computer. */
export function recommend(records: readonly DriveRecord[], most = 4): Recommendation[] {
  const recent = [...records].sort((a, b) => b.date.localeCompare(a.date)).slice(0, RECENT);
  if (!recent.length) return [
    { kind: 'route', requirements: ['rightFirst', 'left', 'right', 'zebra'], title: 'A first route', why: 'You have not driven yet. This route shows the most important situations.' },
    { kind: 'task', task: 'emergency', title: 'Emergency braking', why: 'Get to know the brakes of the car first.' },
  ];
  const score = new Map<FaultId, number>();
  recent.forEach((d, age) => d.faults.forEach((f) => score.set(f.id, (score.get(f.id) ?? 0) + (f.serious ? 4 : f.weight) * FADE ** age)));
  const sum = (ids: readonly FaultId[]) => ids.reduce((s, id) => s + (score.get(id) ?? 0), 0);
  const list: { points: number; item: Recommendation }[] = [];
  for (const { title, faults, requirements } of ROUTES) {
    const points = sum(faults);
    if (points) list.push({ points, item: { kind: 'route', requirements, title, why: whyOf(recent, faults) } });
  }
  for (const { task, title, faults } of EXERCISES) {
    const points = sum(faults);
    const failed = recent.some((d) => d.tasks.some((t) => t.id === task && !t.passed)) ? 3 : 0;
    if (points + failed) list.push({ points: points + failed, item: { kind: 'task', task, title, why: failed ? 'This exercise did not work in one of your last drives.' : whyOf(recent, faults) } });
  }
  if (recent.some((d) => d.tasks.some((t) => t.id === 'bay' && !t.passed))) list.push({ points: 3, item: { kind: 'task', task: 'bay', title: 'Parking in a bay', why: 'This exercise did not work in one of your last drives.' } });
  const setup = sum(['belt', 'seat', 'mirrorsSet', 'vehicleCheck']);
  if (setup) list.push({ points: setup, item: { kind: 'preparation', title: 'Preparing the car', why: whyOf(recent, ['belt', 'seat', 'mirrorsSet', 'vehicleCheck']) } });
  const [again] = mistakesOf(recent).filter((m) => m.count > 1);
  if (again) list.push({ points: 5 * again.count, item: { kind: 'junction', mistake: again, title: `Again: ${again.fault.street || 'the same place'}`, why: `"${again.fault.en}" happened here ${again.count} times.` } });
  list.sort((a, b) => b.points - a.points);
  // Whoever drives without larger faults is ready for a longer test.
  const good = recent.slice(0, 3).filter((d) => isCounted(d) && !d.uncertainLooks && d.result !== 'insufficient' && !d.faults.some((f) => f.serious) && d.faults.reduce((s, f) => s + f.weight, 0) <= 2);
  if (good.length === 3) list.unshift({ points: 0, item: { kind: 'test', minutes: 30, title: 'A test with 30 minutes', why: 'Your last three drives were good. Try a test as long as the real one.' } });
  return list.slice(0, most).map((l) => l.item);
}

function whyOf(recent: readonly DriveRecord[], ids: readonly FaultId[]) {
  const counts = new Map<string, number>();
  for (const d of recent) for (const f of d.faults) if (ids.includes(f.id)) counts.set(f.en, (counts.get(f.en) ?? 0) + 1);
  const [[text, count]] = [...counts].sort((a, b) => b[1] - a[1]);
  return `${text}: ${count === 1 ? 'once' : `${count} times`} in your last ${recent.length === 1 ? 'drive' : `${recent.length} drives`}.`;
}

/** The area in which somebody has lost most, or null without faults */
export function weakestArea(records: readonly DriveRecord[]): Competency | null {
  const weight = new Map<Competency, number>();
  for (const d of records) for (const f of d.faults) weight.set(AREA_OF[f.id], (weight.get(AREA_OF[f.id]) ?? 0) + (f.serious ? 4 : f.weight));
  return [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
