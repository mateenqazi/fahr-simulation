import { CHECKPOINT_VERSION, mapKey, readCheckpoint, type Checkpoint } from '../core/checkpoint';
import type { Drive } from './Drive';

const KEYS = { drive: 'fahrsimulation-checkpoint', tries: 'fahrsimulation-recovery' };
/** So often a page may try again, each time with less to draw. */
export const MOST_TRIES = 3;
/** Seconds of a good picture after which old problems are forgotten */
export const HEALTHY = 60;

export interface Attempt {
  /** How many times the picture was lost in a row */
  tries: number;
  /** Go on with the drive as soon as the town is there */
  resume: boolean;
}

/** What the next start does differently: first nothing, then a simpler picture, then also the older technique. */
export const easier = (tries: number) => ({ low: tries >= 2, webgl: tries >= 3 });

function read(storage: () => Storage, key: string): unknown {
  try {
    return JSON.parse(storage().getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(storage: () => Storage, key: string, value: unknown) {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
  } catch {
    // Without storage, a lost drive cannot go on, but everything else works.
  }
}
const local = () => localStorage;
/** Only for this tab: another one may have no problem at all. */
const tab = () => sessionStorage;

export function readAttempt(): Attempt {
  const found = read(tab, KEYS.tries) as Partial<Attempt> | null;
  const tries = Number(found?.tries);
  return { tries: Number.isInteger(tries) && tries > 0 ? Math.min(tries, MOST_TRIES + 1) : 0, resume: found?.resume === true };
}
export const writeAttempt = (attempt: Attempt | null) => write(tab, KEYS.tries, attempt);

export const checkpoints = {
  read: (now = Date.now()) => readCheckpoint(read(local, KEYS.drive), now),
  clear: () => write(local, KEYS.drive, null),
  save({ car, exam, session, town }: Drive, now = Date.now()) {
    if (!session || exam.finished || exam.continuing) return;
    const { x, z, heading } = car;
    const checkpoint: Checkpoint = {
      version: CHECKPOINT_VERSION, map: mapKey(town), saved: now, session, pose: { x, z, heading },
      time: Math.round(exam.time), passed: exam.passed, faults: exam.faults.length, left: exam.targetsLeft,
    };
    write(local, KEYS.drive, checkpoint);
  },
};
