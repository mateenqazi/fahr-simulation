import type { CarState, Vehicle } from '../../car';
import type { Link, Point, Pose, Town } from '../../town';
import type { FaultId } from '../faults';
import type { Driver, Text } from '../types';

export type TaskId = 'parallel' | 'bay' | 'emergency' | 'turnAround' | 'hill';

export const TASKS: Record<TaskId, Text & { help: string; inExam: boolean }> = {
  parallel: { de: 'Rückwärts einparken (längs)', en: 'Parallel parking', help: 'Drive past the gap, stop beside the front car, reverse into the gap. Stop close to the kerb for two seconds.', inExam: true },
  bay: { de: 'Einparken in eine Parklücke (quer)', en: 'Parking in a bay', help: 'Drive forwards or backwards into the marked bay on the right. All four wheels have to be inside the lines. Stand for two seconds.', inExam: true },
  emergency: { de: 'Gefahrbremsung', en: 'Emergency braking', help: 'Drive at 30 km/h. When the examiner calls "Stopp!", press the brake as hard as you can (Space) until the car stands.', inExam: true },
  turnAround: { de: 'Umkehren', en: 'Turning around', help: 'Turn around on the road in a few moves, without touching the kerb. Look around before each move.', inExam: true },
  hill: { de: 'Anfahren am Berg', en: 'Hill start', help: 'Stop on the hill and pull the parking brake (H). Then accelerate a little, release the brake and drive on without rolling back.', inExam: false },
};
export const TASK_IDS = Object.keys(TASKS) as TaskId[];

/** Where an exercise takes place */
export interface Site {
  link: Link;
  /** Metres along the link to the middle of the place */
  along: number;
}

export type TaskState = 'coming' | 'active' | 'done' | 'failed';

/** What an exercise sees of the drive */
export interface TaskInput {
  dt: number;
  time: number;
  car: CarState;
  driver: Driver;
  town: Town;
}

/** One driving exercise at one place. */
export abstract class Task {
  state: TaskState = 'coming';
  /** Results in words and numbers, for the report */
  readonly notes: string[] = [];
  /** Cars that stand at the place of the exercise */
  readonly parked: readonly (Vehicle & { model: 'hatchback' | 'estate' })[] = [];
  /** The place that has to be reached, as a flat shape on the ground */
  readonly target: readonly Point[] = [];
  /** Slope of the road during the exercise, uphill in the direction of the site */
  readonly grade: number = 0;
  /** Seconds since the exercise began */
  protected clock = 0;
  protected looked = false;
  abstract readonly id: TaskId;
  abstract readonly intro: Text;
  /** Metres before the place at which the examiner explains the exercise */
  readonly announceAt: number = 45;
  /** Seconds after which an attempt is over */
  protected readonly longest: number = 150;

  constructor(readonly site: Site, protected readonly say: (text: Text) => void, protected readonly report: (id: FaultId) => void) {}

  /** Metres that the car has gone past the middle of the place; negative before it */
  protected past(car: Point) {
    return this.site.link.path.project(car).along - this.site.along;
  }

  /** Faults that belong to the exercise and are none here */
  excuses(id: FaultId): boolean {
    return this.state === 'active' && ['wrongSide', 'betweenLanes', 'noEntry', 'oncoming', 'doorZone', 'cyclistGap', 'cycleLane'].includes(id);
  }

  update(input: TaskInput) {
    const { car, dt, driver } = input;
    if (this.state === 'coming') {
      const { link } = input.town.network.linkOf(car, car.heading);
      if (link !== this.site.link || this.past(car) < -this.announceAt) return;
      this.state = 'active';
      this.say(this.intro);
    }
    if (this.state !== 'active') return;
    this.clock += dt;
    if (driver.look || driver.mirror) this.looked = true;
    if (this.clock > this.longest) return this.fail('It took too long.');
    this.check(input);
  }

  protected abstract check(input: TaskInput): void;

  /** The other cars wait while somebody is doing an exercise. */
  protected finish(note: string) {
    this.notes.push(note);
    if (!this.looked && this.needsLook) this.report('taskLook');
    this.state = 'done';
  }

  protected readonly needsLook: boolean = true;

  protected fail(note: string) {
    this.notes.push(note);
    this.state = 'failed';
  }

  /** Where the next attempt begins */
  get approach(): Pose & { link: Link } {
    const { link, along } = this.site;
    const at = Math.max(link.from.reach + 4, along - this.announceAt - 4);
    return { ...link.path.beside(at, link.lanes[0]), link };
  }
}
