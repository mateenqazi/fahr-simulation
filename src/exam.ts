import { CAR, carPoint, corners, type CarState } from './car';
import {
  arms, BOX, control, DIRS, HALF_ROAD, lightState, limitAt, onRoad, SPACING, turnDir, type Dir,
} from './town';

export type Mode = 'exam' | 'free';
export type Turn = 'straight' | 'right' | 'left';
export interface Text { de: string; en: string }
export interface Fault extends Text { id: string; serious: boolean; time: number }
export interface Driver {
  signal: -1 | 0 | 1;
  look: -1 | 0 | 1;
}
export interface Plan { i: number; j: number; heading: Dir; turn: Turn; announced: boolean }

export const EXAM_JUNCTIONS = 8;
export const MAX_MINOR = 5;
const LOOK_MEMORY = 6;
const ANNOUNCE_AT = 70;

const SAY: Record<Turn | 'start' | 'stop' | 'free', Text> = {
  start: { de: 'Guten Tag. Bitte fahren Sie los.', en: 'Hello. Please move off.' },
  free: { de: 'Freie Fahrt. Fahren Sie, wohin Sie möchten.', en: 'Free drive. Go where you like.' },
  straight: { de: 'Fahren Sie bitte geradeaus weiter.', en: 'Please go straight on.' },
  right: { de: 'Biegen Sie an der nächsten Möglichkeit rechts ab.', en: 'Take the next road on the right.' },
  left: { de: 'Biegen Sie an der nächsten Möglichkeit links ab.', en: 'Take the next road on the left.' },
  stop: { de: 'Bitte halten Sie am rechten Fahrbahnrand an.', en: 'Please pull over on the right and stop.' },
};

const FAULTS = {
  speed: { serious: false, de: 'Zu schnell gefahren', en: 'Drove over the speed limit' },
  speedHigh: { serious: true, de: 'Mehr als 20 km/h zu schnell', en: 'More than 20 km/h over the limit' },
  red: { serious: true, de: 'Rote Ampel überfahren', en: 'Drove through a red light' },
  stop: { serious: true, de: 'Am Stoppschild nicht angehalten', en: 'Did not stop at the stop sign' },
  signal: { serious: false, de: 'Beim Abbiegen nicht geblinkt', en: 'Did not signal before turning' },
  signalWrong: { serious: false, de: 'Falsch geblinkt', en: 'Signalled the wrong way' },
  shoulder: { serious: false, de: 'Schulterblick vergessen', en: 'Forgot the shoulder check before turning' },
  kerb: { serious: false, de: 'Bordstein berührt', en: 'Touched the kerb' },
  offRoad: { serious: true, de: 'Von der Fahrbahn abgekommen', en: 'Left the road' },
  wrongSide: { serious: true, de: 'Auf der Gegenfahrbahn gefahren', en: 'Drove on the wrong side of the road' },
  crash: { serious: true, de: 'Zusammenstoß mit einem Haus', en: 'Hit a building' },
  pullOver: { serious: false, de: 'Beim Anhalten nicht rechts geblinkt', en: 'Did not signal right when pulling over' },
} satisfies Record<string, Text & { serious: boolean }>;
export type FaultId = keyof typeof FAULTS;

const TURNS: Record<number, Turn> = { 0: 'straight', 1: 'right', 3: 'left' };
const STEP: Record<Turn, number> = { straight: 0, right: 1, left: 3 };
const SIDE: Record<Turn, -1 | 0 | 1> = { straight: 0, right: 1, left: -1 };

const inBox = (p: { x: number; z: number }, i: number, j: number) =>
  Math.abs(p.x - i * SPACING) < BOX && Math.abs(p.z - j * SPACING) < BOX;

/** The compass direction from the middle of a junction to a point. */
function sideOf(p: { x: number; z: number }, i: number, j: number): Dir {
  const dx = p.x - i * SPACING;
  const dz = p.z - j * SPACING;
  return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : dz > 0 ? 2 : 0;
}

export const START: CarState = { x: SPACING + 2, z: 3 * SPACING - 20, heading: 0, speed: 0, steer: 0, reverse: false };

/** Watches the drive, gives directions and writes down faults. It knows nothing about graphics. */
export class Exam {
  faults: Fault[] = [];
  passed = 0;
  finished = false;
  plan: Plan | null = null;
  /** What the examiner says; the app empties this list. */
  speech: Text[] = [];
  lastSpeech: Text;
  time = 0;

  private junction: { i: number; j: number; heading: Dir; signal: number; at: number } | null = null;
  private stoppedFor = '';
  private lookedAt: Record<string, number> = { '-1': -99, '1': -99 };
  private overTime = 0;
  private wrongTime = 0;
  private quiet: Partial<Record<FaultId, number>> = {};
  private pulling: { signalled: boolean; still: number } | null = null;

  constructor(readonly mode: Mode, private random: () => number = Math.random) {
    this.lastSpeech = SAY.start;
    if (mode === 'exam') {
      this.say(SAY.start);
      this.planFrom(1, 3, 0);
    } else this.say(SAY.free);
  }

  get failed() {
    return this.faults.some((f) => f.serious) || this.faults.length > MAX_MINOR;
  }

  get isPullingOver() {
    return !!this.pulling;
  }

  private say(text: Text) {
    this.lastSpeech = text;
    this.speech.push(text);
  }

  private fault(id: FaultId, pause = 0) {
    if (this.time < (this.quiet[id] ?? -1)) return;
    this.quiet[id] = this.time + pause;
    const f = FAULTS[id];
    this.faults.push({ id, time: this.time, ...f });
    if (this.mode === 'exam' && f.serious) this.finished = true;
  }

  crash() {
    this.fault('crash', 4);
  }

  /** Chooses the next direction for a driver who leaves junction (i, j) in direction `heading`. */
  private planFrom(i: number, j: number, heading: Dir) {
    for (;;) {
      i += DIRS[heading].x;
      j += DIRS[heading].z;
      const open = arms(i, j).filter((d) => d !== turnDir(heading, 2));
      if (control(i, j, heading) === 'bend') {
        heading = open[0];
        continue;
      }
      const next = open[Math.floor(this.random() * open.length)];
      this.plan = { i, j, heading, turn: TURNS[turnDir(next, -heading)], announced: false };
      return;
    }
  }

  update(dt: number, car: CarState, driver: Driver) {
    if (this.finished) return;
    this.time += dt;
    if (driver.look) this.lookedAt[driver.look] = this.time;
    this.checkSpeed(dt, car);
    this.checkRoad(dt, car);
    this.checkJunction(car, driver);
    this.announce(car);
    this.checkPullOver(dt, car, driver);
  }

  private checkSpeed(dt: number, car: CarState) {
    const over = Math.abs(car.speed) * 3.6 - limitAt(car.x, car.z);
    this.overTime = over > 4 ? this.overTime + dt : 0;
    if (over > 20 && this.overTime > 1) this.fault('speedHigh', 10);
    else if (this.overTime > 2.5) this.fault('speed', 10);
  }

  private checkRoad(dt: number, car: CarState) {
    if (!onRoad(car.x, car.z)) this.fault('offRoad', 6);
    else if (corners(car).some((p) => !onRoad(p.x, p.z))) this.fault('kerb', 6);

    const i = Math.round(car.x / SPACING);
    const j = Math.round(car.z / SPACING);
    let wrong = false;
    if (!inBox(car, i, j) && car.speed > 0.5) {
      const sin = Math.sin(car.heading);
      const cos = Math.cos(car.heading);
      const dx = car.x - i * SPACING;
      const dz = car.z - j * SPACING;
      // Offset to the right of the centre line, seen by the driver.
      if (Math.abs(dx) < HALF_ROAD && Math.abs(cos) > 0.8) wrong = dx * Math.sign(cos) < -0.4;
      else if (Math.abs(dz) < HALF_ROAD && Math.abs(sin) > 0.8) wrong = dz * Math.sign(sin) < -0.4;
    }
    this.wrongTime = wrong ? this.wrongTime + dt : 0;
    if (this.wrongTime > 2) this.fault('wrongSide', 8);
  }

  private checkJunction(car: CarState, driver: Driver) {
    const front = carPoint(car, CAR.length / 2);
    if (!this.junction) {
      const i = Math.round(front.x / SPACING);
      const j = Math.round(front.z / SPACING);
      const heading = turnDir(sideOf(car, i, j), 2);
      const key = `${i},${j},${heading}`;
      const distance = Math.max(Math.abs(front.x - i * SPACING), Math.abs(front.z - j * SPACING)) - BOX;
      if (distance >= 0) {
        if (distance < 5 && Math.abs(car.speed) < 0.15) this.stoppedFor = key;
        else if (distance > 12) this.stoppedFor = '';
        return;
      }
      this.junction = { i, j, heading, signal: driver.signal, at: this.time };
      if (car.speed <= 0) return;
      const rule = control(i, j, heading);
      if (rule === 'stop' && this.stoppedFor !== key) this.fault('stop', 3);
      if (rule === 'light' && lightState(i, j, heading, this.time).startsWith('red')) this.fault('red', 3);
      return;
    }
    const { i, j, heading, signal, at } = this.junction;
    if (inBox(front, i, j) || inBox(car, i, j)) return;
    this.junction = null;
    this.stoppedFor = '';
    const exit = sideOf(car, i, j);
    const turn = TURNS[turnDir(exit, -heading)];
    if (!turn) {
      // Went back to where the car came from.
      if (this.mode === 'exam' && !this.pulling && car.speed > 0) this.planFrom(i, j, exit);
      return;
    }
    if (control(i, j, heading) === 'bend') return;
    const side = SIDE[turn];
    if (side && !signal) this.fault('signal');
    else if (signal !== side) this.fault('signalWrong');
    if (side && this.lookedAt[side] < at - LOOK_MEMORY) this.fault('shoulder');
    this.passed++;
    if (this.mode !== 'exam' || this.finished || this.pulling) return;
    if (this.passed >= EXAM_JUNCTIONS) {
      this.plan = null;
      this.pulling = { signalled: false, still: 0 };
      this.say(SAY.stop);
    } else this.planFrom(i, j, exit);
  }

  private announce(car: CarState) {
    const plan = this.plan;
    if (!plan || plan.announced || this.time < 3) return;
    const d = DIRS[plan.heading];
    const dx = plan.i * SPACING - car.x;
    const dz = plan.j * SPACING - car.z;
    const ahead = dx * d.x + dz * d.z;
    const beside = Math.abs(dx * d.z) + Math.abs(dz * d.x);
    if (ahead > ANNOUNCE_AT + BOX || ahead < 0 || beside > BOX) return;
    plan.announced = true;
    this.say(SAY[plan.turn]);
  }

  private checkPullOver(dt: number, car: CarState, driver: Driver) {
    if (!this.pulling) return;
    if (driver.signal === 1) this.pulling.signalled = true;
    const still = Math.abs(car.speed) < 0.1 && !this.junction;
    this.pulling.still = still ? this.pulling.still + dt : 0;
    if (this.pulling.still < 1.5) return;
    if (!this.pulling.signalled) this.fault('pullOver');
    this.finished = true;
  }
}

export const turnStep = (turn: Turn) => STEP[turn];
