import type { Vehicle } from '../car/geometry';
import { Fall } from './Fall';
import { seeded } from '../random';
import { isFord, placeOn, type Crossing, type Point } from '../town';
import { paceOf, WALK } from './pace';

/** Where people like to walk, in metres from the edge of the road, and where else when a house leaves less room */
const PAVEMENTS = [2.8, 2.4, 2, 1.6, 1.2, 0.8] as const;
/** Where they wait. At a round corner the kerb is farther back, up to the second figure. */
const KERB = [0.5, 2] as const;

/** What a person has to know about the ground */
export interface Ground {
  /** Is there room for a person: no house, and not on a road? The houses load later than the streets. */
  isFree(p: Point): boolean;
  isRoad(p: Point): boolean;
}
const OPEN: Ground = { isFree: () => true, isRoad: () => false };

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
  /** Metres per second */
  readonly pace: number;
  /** Metres from the kerb to the places where one waits on both sides */
  private readonly kerbs: Record<1 | -1, number>;

  /**
   * With `isStray`, there is no zebra: cars have priority until the person is on the road. `room` is how many metres
   * the pavement is free to both sides of the crossing.
   */
  constructor(readonly crossing: Crossing, private side: 1 | -1, private lane: number, private random: () => number, readonly isStray = false, private readonly rest = 10, private readonly room: readonly [back: number, front: number] = [Infinity, Infinity], private readonly ground = OPEN) {
    this.pace = paceOf(seeded(Math.round(crossing.x * 73 + crossing.z * 179 + lane * 10 + side)));
    const kerb = (s: 1 | -1) => {
      for (let far: number = KERB[0]; far < KERB[1]; far += 0.25) if (!ground.isRoad(this.spot({ across: s * (crossing.road.half + far), along: lane }))) return far;
      return KERB[0];
    };
    this.kerbs = { 1: kerb(1), [-1]: kerb(-1) } as Record<1 | -1, number>;
    this.at = this.wayTo(this.farAway());
    this.timer = random() * (0.6 * rest);
    this.place();
  }

  private get kerb() {
    return this.crossing.road.half + this.kerbs[this.side];
  }

  private spot({ across, along }: Spot): Point {
    const { x, z, across: a } = placeOn(this.crossing.road, this.crossing.metres + along);
    return { x: x + a.x * across, z: z + a.z * across };
  }

  /** The end of a walk along the pavement, at most as far as `along`: where a house stands in the way, nearer to the kerb or shorter. */
  private wayTo(along: number): Spot {
    const { crossing: { road: { half } }, side, lane, ground } = this;
    const isFree = (far: number, at: number) => ground.isFree(this.spot({ across: side * (half + far), along: at }));
    const [dir, long] = [Math.sign(along - lane), Math.abs(along - lane)];
    let best = { far: this.kerbs[side], metres: 0 };
    for (const far of PAVEMENTS) {
      if (far < this.kerbs[side] || PAVEMENTS.some((f) => f <= far && f >= this.kerbs[side] && !isFree(f, lane))) continue;
      let metres = 0;
      while (metres < long && isFree(far, lane + dir * Math.min(long, metres + 0.5))) metres = Math.min(long, metres + 0.5);
      if (metres > best.metres) best = { far, metres };
      if (metres === long) break;
    }
    return { across: side * (half + best.far), along: lane + dir * best.metres };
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
      // The houses may have come after this person. Once in a second is enough.
      if (this.phase === 'rest' && Math.floor(this.timer) !== Math.floor(this.timer + dt) && !this.ground.isFree(this)) this.settle();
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

  /** Seconds until somebody who stands on the pavement now could be at the kerb; Infinity for everybody else */
  get secondsToKerb() {
    return this.phase === 'rest' && !this.fall ? (Math.abs(this.at.along - this.lane) + Math.abs(Math.abs(this.at.across) - this.kerb)) / this.pace : Infinity;
  }

  /** Goes to the crossing now instead of a little later. */
  call() {
    if (this.phase !== 'rest' || this.fall || this.isStray) return false;
    this.timer = 0;
    return true;
  }

  private settle() {
    this.at = this.wayTo(this.at.along);
    this.place();
  }

  private come() {
    this.settle();
    this.phase = 'come';
    this.targets = [
      { across: this.at.across, along: this.lane },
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
      const end = this.wayTo(this.farAway());
      this.targets = [{ across: end.across, along: this.lane }, end];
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
    // Before the lights change, slow people hurry: the seconds of the program count on that.
    const step = dt * (this.phase === 'cross' && isFord(this.crossing) ? Math.max(WALK, this.pace) : this.pace);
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
