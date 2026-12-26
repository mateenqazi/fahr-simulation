import type { Text } from './types';

/** Minutes that one can choose for a test. In Germany, at least 30 minutes of the test for a car are pure driving. */
export const EXAM_MINUTES = [10, 20, 30, 45] as const;
export const DEFAULT_MINUTES = 20;
export const OFFICIAL_MINUTES = 30;

export const STAGES = {
  city: { de: 'Innerorts', en: 'In town' },
  outside: { de: 'Außerorts und schnelle Straßen', en: 'Out of town and fast roads' },
  task: { de: 'Grundfahraufgabe', en: 'Driving exercise' },
  finish: { de: 'Fahrtabschluss', en: 'End of the drive' },
} satisfies Record<string, Text>;
export type StageId = keyof typeof STAGES;

/** Parts of the time at which a stage begins. The task and the fast roads can fall away. */
const BEGIN = { outside: 0.45, task: 0.75 };
/** After this part of the time, a stage that found no place is left out. */
const GIVE_UP = { outside: 0.75, task: 1.15 };

/** One stage as it really happened */
export interface StageLog {
  id: StageId;
  from: number;
  to: number;
}

/** The parts of a test, one after the other. Junctions do not matter, only the time and what was already done. */
export class Stages {
  readonly log: StageLog[] = [{ id: 'city', from: 0, to: 0 }];
  private readonly closed = new Set<StageId>();

  constructor(readonly seconds: number, withTask: boolean) {
    if (!withTask) this.closed.add('task');
  }

  get current(): StageId {
    return this.log[this.log.length - 1].id;
  }

  /** The stage that should begin now, if there is another one */
  due(time: number): StageId {
    const share = time / this.seconds;
    for (const id of ['outside', 'task'] as const) {
      if (this.closed.has(id) || share < BEGIN[id]) continue;
      if (share < GIVE_UP[id]) return id;
      this.closed.add(id);
    }
    return share >= 1 ? 'finish' : 'city';
  }

  enter(id: StageId, time: number) {
    const last = this.log[this.log.length - 1];
    if (last.id === id) return;
    last.to = time;
    this.log.push({ id, from: time, to: time });
  }

  /** This stage is over, or this place does not offer it. */
  close(id: StageId) {
    this.closed.add(id);
  }

  isClosed(id: StageId) {
    return this.closed.has(id);
  }

  end(time: number) {
    this.log[this.log.length - 1].to = time;
  }
}
