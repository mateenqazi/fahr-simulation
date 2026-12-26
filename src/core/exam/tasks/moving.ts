import { angleBetween } from '../../town';
import type { Text } from '../types';
import { Task, type TaskInput } from './types';

const STOP: Text = { de: 'Stopp! Gefahrbremsung!', en: 'Stop! Emergency braking!' };

/** Seconds to react and m/s² that are asked for on a dry road */
const BRAKING = { react: 1.2, brake: 6, from: 27 / 3.6 };

/** Hard braking from 30 km/h, on a sudden call */
export class EmergencyBraking extends Task {
  readonly id = 'emergency';
  readonly intro: Text = { de: 'Wir machen eine Gefahrbremsung. Beschleunigen Sie bitte auf 30 km/h. Bremsen Sie voll, wenn ich Stopp sage.', en: 'We will do an emergency stop. Please accelerate to 30 km/h. Brake fully when I say stop.' };
  override readonly announceAt = 36;
  protected override readonly needsLook = false;
  protected override readonly longest = 60;
  private fastFor = 0;
  private called: { speed: number; x: number; z: number; time: number; reacted: number | null } | null = null;
  private before = 0;

  constructor(site: ConstructorParameters<typeof Task>[0], say: ConstructorParameters<typeof Task>[1], report: ConstructorParameters<typeof Task>[2], private readonly wait: number, private readonly grip = 1) {
    super(site, say, report);
  }

  protected check({ dt, car, time }: TaskInput) {
    const { called } = this;
    if (!called) {
      this.fastFor = car.speed >= BRAKING.from ? this.fastFor + dt : 0;
      const end = this.site.link.path.length - this.site.link.to.reach - this.site.link.path.project(car).along;
      if (this.fastFor > this.wait || (this.fastFor > 0.2 && end < 34)) {
        this.called = { speed: car.speed, x: car.x, z: car.z, time, reacted: null };
        this.say(STOP);
      } else if (end < 14) this.fail('You did not reach 30 km/h before the end of the road.');
      this.before = car.speed;
      return;
    }
    if (called.reacted === null && this.before - car.speed > 3.5 * dt) called.reacted = time - called.time;
    this.before = car.speed;
    const metres = Math.hypot(car.x - called.x, car.z - called.z);
    const most = called.speed * BRAKING.react + called.speed ** 2 / (2 * BRAKING.brake * this.grip);
    if (car.speed > 0.05) {
      if (metres > most * 1.8) this.fail('You did not brake hard enough.');
      return;
    }
    const text = `From ${Math.round(called.speed * 3.6)} km/h: ${(called.reacted ?? 0).toFixed(1)} seconds to react, ${metres.toFixed(1)} metres to stop (at most ${most.toFixed(1)}).`;
    if (metres <= most) this.finish(text);
    else this.fail(text);
  }
}

/** Metres around the place in which the car has to turn, and the most changes between forward and reverse */
const TURNING = { zone: 45, moves: 6 };

/** Turning around on the road in several moves */
export class TurnAround extends Task {
  readonly id = 'turnAround';
  readonly intro: Text = { de: 'Bitte wenden Sie hier auf der Straße.', en: 'Please turn around here on the road.' };
  override readonly announceAt = 12;
  private moves = 1;
  private direction = 0;

  protected check({ car, town }: TaskInput) {
    const { link } = this.site;
    const direction = Math.abs(car.speed) < 0.2 ? 0 : Math.sign(car.speed);
    if (direction && this.direction && direction !== this.direction) this.moves++;
    if (direction) this.direction = direction;
    if (this.moves > TURNING.moves) return this.fail(`You needed more than ${TURNING.moves} moves.`);
    if (Math.abs(this.past(car)) > TURNING.zone) return this.fail('You drove away without turning around.');
    const { along, right } = link.path.project(car);
    const turned = Math.abs(angleBetween(link.path.pose(along).heading, car.heading));
    // The other lane, in the other direction, and rolling
    if (turned > Math.PI - 0.25 && right < -0.7 && car.speed > 0.8 && town.network.onRoad(car)) this.finish(`Turned around in ${this.moves} moves.`);
  }
}

const HILL = { grade: 0.09, stand: 2, back: 0.3, gone: 7 };

/** Starting on a hill without rolling back. The slope is only felt: the map is flat. */
export class HillStart extends Task {
  readonly id = 'hill';
  readonly intro: Text = { de: 'Hier geht es bergauf. Halten Sie bitte an und ziehen Sie die Handbremse an.', en: 'The road goes uphill here. Please stop and pull the parking brake.' };
  override readonly grade = HILL.grade;
  override readonly announceAt = 25;
  protected override readonly needsLook = false;
  private stood = 0;
  private from: number | null = null;
  private back = 0;

  protected check({ dt, car }: TaskInput) {
    const past = this.past(car);
    if (this.from === null) {
      this.stood = Math.abs(car.speed) < 0.05 && car.handbrake ? this.stood + dt : 0;
      if (past > 30) return this.fail('You did not stop on the hill.');
      if (this.stood < HILL.stand) return;
      this.from = past;
      this.say({ de: 'Fahren Sie jetzt bitte an, ohne zurückzurollen.', en: 'Please move off now without rolling back.' });
      return;
    }
    this.back = Math.max(this.back, this.from - past);
    if (this.back > 1.5) return this.fail(`The car rolled back ${this.back.toFixed(1)} metres.`);
    if (past - this.from < HILL.gone) return;
    if (this.back > HILL.back) this.report('rollBack');
    this.finish(`Rolled back ${Math.round(this.back * 100)} cm.`);
  }
}
