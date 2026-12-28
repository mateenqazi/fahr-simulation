import type { Vehicle } from '../car/geometry';
import { Fall } from './Fall';
import { placeOn, type Crossing, type Point } from '../town';

/** Metres per second */
export const WALK = 1.35;
/** Where people walk and where they wait, in metres from the edge of the road */
const PAVEMENT = 2.8;
const KERB = 0.5;

/** Seconds in front of a standing car before a person gives up */
const TURN_BACK_AFTER = 2;

type Phase = 'rest' | 'come' | 'wait' | 'cross' | 'leave';
/** `across` is measured from the middle of the road, `along` from the middle of the zebra. */
interface Spot {
  across: number;
  along: number;
}

/** A person who walks to the zebra, crosses, walks on, and comes back later. */
export class Pedestrian {
  x = 0;
  z = 0;
  phase: Phase = 'rest';
  /** Metres walked, for the movement of the legs. */
  walked = 0;
  walking = false;
  fall?: Fall;

  struckBy(car: Vehicle) {
    if (this.fall || Math.abs(car.speed) <= 0.3) return;
    this.walking = false;
    this.fall = new Fall(car, this);
  }
  /** Does a standing car block the zebra, so that crossing is impossible? */
  zebraIsBlocked = false;
  /** At a crossing with lights, nobody has to stop for somebody who still waits for green. */
  hasGreen = true;
  private at: Spot;
  private targets: Spot[] = [];
  private facing: Spot = { across: 0, along: 1 };
  private timer: number;

  /**
   * With `isStray`, there is no zebra: cars have priority until the person is on the road. `room` is how many metres
   * the pavement is free to both sides of the crossing.
   */
  constructor(readonly crossing: Crossing, private side: 1 | -1, private lane: number, private random: () => number, readonly isStray = false, private readonly rest = 10, private readonly room: readonly [back: number, front: number] = [Infinity, Infinity]) {
    this.at = { across: side * this.pavement, along: this.farAway() };
    this.timer = random() * (0.6 * rest);
    this.place();
  }

  private get pavement() {
    return this.crossing.road.half + PAVEMENT;
  }

  private get kerb() {
    return this.crossing.road.half + KERB;
  }

  /** The pavement follows the bends of the road. */
  private get road() {
    return placeOn(this.crossing.road, this.crossing.metres + this.at.along);
  }

  private placeAt(across: number): Point {
    const { x, z, across: a } = this.road;
    return { x: x + a.x * across, z: z + a.z * across };
  }

  private place() {
    Object.assign(this, this.placeAt(this.at.across));
  }

  get heading() {
    const { across, along } = this.facing;
    const { across: a, along: l } = this.road;
    return Math.atan2(a.x * across + l.x * along, -(a.z * across + l.z * along));
  }

  /** The place a short step ahead while crossing */
  private get next(): Point {
    return this.placeAt(this.at.across - this.side * 0.05);
  }

  get isOnRoad() {
    return Math.abs(this.at.across) < this.crossing.road.half;
  }

  /** Does a car in direction `heading` have to let this person cross first? A car that `turns` comes over both halves of the road. */
  isInWayOf(heading: number, turns = false) {
    if (this.fall) return this.isOnRoad;
    if (this.phase !== 'cross') return this.phase === 'wait' && this.hasGreen && !this.zebraIsBlocked && !this.isStray;
    // In a one-way street, cars drive in the middle or on both sides.
    if ((turns || this.crossing.road.oneway) && this.isOnRoad) return true;
    // Seen by the driver: positive is to the right of the centre line, where the car drives.
    const { across } = this.crossing;
    const view = across.x * Math.cos(heading) + across.z * Math.sin(heading) > 0 ? 1 : -1;
    const walksLeft = -this.side * view < 0;
    return !walksLeft || this.at.across * view > -0.5;
  }

  /** `mayCross` is asked at the kerb; `isBlocked` for the next step on the road. */
  update(dt: number, mayCross: () => boolean, isBlocked: (next: Point) => boolean) {
    if (this.fall) return this.fall.update(dt, this);
    this.walking = false;
    if (this.phase === 'rest' || this.phase === 'wait') {
      this.timer -= dt;
      if (this.timer > 0) return;
      if (this.phase === 'rest') this.come();
      else if (mayCross()) this.cross();
      return;
    }
    if (this.phase === 'cross' && isBlocked(this.next)) {
      this.timer += dt;
      if (this.timer > TURN_BACK_AFTER) this.turnBack();
      return;
    }
    if (this.phase === 'cross') this.timer = 0;
    this.walk(dt);
    this.place();
    if (!this.targets.length) this.arrive();
  }

  private farAway() {
    const along = (this.random() < 0.5 ? -1 : 1) * (8 + this.random() * 16);
    // The pavement ends at the next junction.
    const { road: { path, links }, metres } = this.crossing;
    const [back, front] = [metres - links[0].from.reach - 2, path.length - metres - links[0].to.reach - 2];
    return Math.max(-Math.min(back, this.room[0]), Math.min(front, this.room[1], along));
  }

  private come() {
    this.phase = 'come';
    this.targets = [
      { across: this.side * this.pavement, along: this.lane },
      { across: this.side * this.kerb, along: this.lane },
    ];
  }

  /** Goes back to the kerb behind, because the way stays blocked. */
  private turnBack() {
    this.side = this.side === 1 ? -1 : 1;
    this.cross();
  }

  private cross() {
    this.phase = 'cross';
    this.timer = 0;
    this.targets = [{ across: -this.side * this.kerb, along: this.lane }];
  }

  private arrive() {
    if (this.phase === 'come') {
      this.phase = 'wait';
      this.timer = 0.7;
    } else if (this.phase === 'cross') {
      this.side = this.side === 1 ? -1 : 1;
      this.phase = 'leave';
      this.targets = [
        { across: this.side * this.pavement, along: this.lane },
        { across: this.side * this.pavement, along: this.farAway() },
      ];
    } else {
      this.phase = 'rest';
      this.timer = 2 + this.random() * this.rest;
    }
  }

  private walk(dt: number) {
    const target = this.targets[0];
    const across = target.across - this.at.across;
    const along = target.along - this.at.along;
    const rest = Math.hypot(across, along);
    const step = WALK * dt;
    this.walking = true;
    this.walked += step;
    if (rest <= step) {
      this.at = { ...target };
      this.targets.shift();
      return;
    }
    this.facing = { across: across / rest, along: along / rest };
    this.at = { across: this.at.across + this.facing.across * step, along: this.at.along + this.facing.along * step };
  }
}
