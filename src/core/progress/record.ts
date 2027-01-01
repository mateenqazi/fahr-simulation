import { displayedKmh } from '../car/speed';
import type { ContactReview } from '../exam/contactReview';
import type { Decision } from '../exam/decision';
import { keys, topicFor, type Topic, type Evidence } from '../learning/topics';
import { nameOn, turnInto } from '../town';
import type { Conditions } from '../conditions';
import { AREA_OF, COMPETENCIES, judge, type Competency, type Grade } from '../exam/competencies';
import type { Exam } from '../exam/Exam';
import { explain } from '../exam/explain';
import type { FaultId } from '../exam/faults';
import type { StageLog } from '../exam/stages';
import type { TaskId } from '../exam/tasks';
import type { Session } from '../session';
import type { Pose } from '../town';

/** One fault, with everything that is needed to show it later and to drive there again */
export interface SavedFault extends Pose {
  decision?: Decision;
  topic?: Topic;
  id: FaultId;
  de: string;
  en: string;
  serious: boolean;
  weight: number;
  reason?: string;
  time: number;
  street: string;
  kmh: number;
  limit: number;
  happened: string;
  right: string;
  /** Where the examiner wanted to go behind the junction */
  exit?: Pose;
}

/** One finished drive */
export interface DriveRecord {
  encounters?: Evidence;
  uncertainLooks?: number;
  reviewedContacts?: ContactReview[];
  id: string;
  /** ISO date and time */
  date: string;
  session: Session;
  conditions: Conditions;
  place: string;
  result: Exam['result'];
  seconds: number;
  metres: number;
  junctions: number;
  areas: Record<Competency, { grade: Grade; weight: number }>;
  stages: StageLog[];
  tasks: { id: TaskId; passed: boolean; notes: readonly string[] }[];
  faults: SavedFault[];
}

// Adding 0 turns -0 into 0, which a file cannot tell apart.
const round = (v: number, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits + 0;
const flat = ({ x, z, heading }: Pose): Pose => ({ x: round(x, 2), z: round(z, 2), heading: round(heading, 4) });

/** All that the same drive needs again, without the other settings: also the day of the week, the sun of Frankfurt and live weather. */
const conditionsOf = ({ daytime, weather, week, solarTime, snapshot }: Conditions): Conditions =>
  ({ daytime, weather, ...(week && { week }), ...(solarTime !== undefined && { solarTime }), ...(snapshot && { snapshot }) });

/** Writes down what happened in a drive. */
export function recordOf(exam: Exam, session: Session, conditions: Conditions, date = new Date()): DriveRecord {
  const { track } = exam.recorder;
  const metres = track.reduce((sum, p, k) => {
    const step = k ? Math.hypot(p.x - track[k - 1].x, p.z - track[k - 1].z) : 0;
    // The car was put back to the start of an exercise.
    return sum + (step > 25 ? 0 : step);
  }, 0);
  const areas = Object.fromEntries(judge(exam.faults).map(({ area, grade, weight }) => [area, { grade, weight }])) as DriveRecord['areas'];
  return {
    reviewedContacts: exam.reviewedContacts.slice(),
    uncertainLooks: exam.uncertainLooks,
    encounters: { ...exam.encounters.counts },
    id: `${date.getTime()}-${session.seed}`, date: date.toISOString(), session: { ...session, conditions: conditionsOf(conditions) },
    conditions: { daytime: conditions.daytime, weather: conditions.weather },
    place: exam.town.name, result: exam.result, seconds: Math.round(exam.time), metres: Math.round(metres), junctions: exam.passed, areas,
    stages: exam.mode === 'exam' ? exam.stages.log.map((s) => ({ ...s, from: round(s.from), to: round(s.to) })) : [],
    tasks: exam.taskResults.map(({ id, passed, notes }) => ({ id, passed, notes })),
    faults: exam.faults.map((fault) => {
      const { place, id, de, en, serious, weight, reason, time } = fault;
      const { exit, link } = place;
      const turn = exit && turnInto(link, exit);
      const signal = id === 'signal' || id === 'signalWrong';
      return {
        decision: fault.decision,
        topic: id === 'giveWay' ? (link.to.round ? 'roundabout' : link.arrival.control === 'right' ? 'rightFirst' : 'yield')
          : signal && (turn === 'left' || turn === 'right') ? turn : topicFor(id),
        ...flat(place), id, de, en, serious, weight, time: round(time), street: nameOn(link, link.path.project(place).along), kmh: displayedKmh(place.speed), limit: place.limit,
        ...explain(fault), ...(reason ? { reason } : {}), ...(exit ? { exit: flat(exit.path.beside(exit.path.length / 2, exit.lanes[0])) } : {}),
      };
    }),
  };
}

const RESULTS = new Set<Exam['result']>(['insufficient', 'passed', 'failed', 'cancelled', 'free-ended', 'trained']);
const AREAS = Object.keys(COMPETENCIES) as Competency[];
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// Old reports predate decision evidence. Reject truncated measurements instead of crashing the print view.
function validDecision(d: unknown, id: string) {
  if (d === undefined) return true;
  if (!isObject(d) || d.rule !== id || !isText(d.policy) || !isObject(d.measurements) || Array.isArray(d.measurements)) return false;
  if (![d.occurred, d.detected, d.speed, d.limit, d.prior, d.grip].every(isNumber)) return false;
  if (d.other !== undefined && (!isObject(d.other) || ![d.other.speed, d.other.nearest, d.other.seconds, d.other.closing].every(isNumber))) return false;
  return d.gap === undefined || (isObject(d.gap) && isNumber(d.gap.metres) && isNumber(d.gap.seconds));
}

/** Is this a drive that this version of the program can show? The storage may hold something old or broken. */
export function isRecord(data: unknown): data is DriveRecord {
  if (!isObject(data) || !isText(data.id) || !isText(data.date) || Number.isNaN(Date.parse(data.date)) || !isText(data.place)) return false;
  if (data.encounters !== undefined && (!isObject(data.encounters) || Array.isArray(data.encounters)
    || Object.entries(data.encounters).some(([k, v]) => !keys.some(key => key === k) || !isNumber(v) || !Number.isSafeInteger(v) || v < 0))) return false;
  if (data.uncertainLooks !== undefined && (!isNumber(data.uncertainLooks) || !Number.isSafeInteger(data.uncertainLooks) || data.uncertainLooks < 0)) return false;
  if (data.reviewedContacts !== undefined && (!Array.isArray(data.reviewedContacts) || data.reviewedContacts.some(c =>
    !isObject(c) || !isNumber(c.time) || !['stopped', 'struckFromBehind', 'lateCutIn'].includes(String(c.cause))))) return false;
  if (!RESULTS.has(data.result as Exam['result']) || ![data.seconds, data.metres, data.junctions].every(isNumber)) return false;
  if (!isObject(data.session) || !isNumber(data.session.seed) || !isText(data.session.kind) || !isObject(data.conditions)) return false;
  if (!isObject(data.areas) || !AREAS.every((a) => isObject((data.areas as Record<string, unknown>)[a]))) return false;
  if (!Array.isArray(data.stages) || !Array.isArray(data.tasks) || !Array.isArray(data.faults)) return false;
  return data.faults.every((f) => isObject(f) && isText(f.id) && Object.hasOwn(AREA_OF, f.id) && validDecision(f.decision, f.id) && isText(f.en) && isText(f.happened) && isText(f.right) && [f.x, f.z, f.heading, f.weight, f.time].every(isNumber));
}
