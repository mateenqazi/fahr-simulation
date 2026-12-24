import { HALF_ROAD, type Crossing, type Dir } from '../town';

const WALK = 1.35;
/** Where people walk and where they wait, measured from the middle of the road. */
const PAVEMENT = HALF_ROAD + 2.8;
const KERB = HALF_ROAD + 0.5;

type Phase = 'rest' | 'come' | 'wait' | 'cross' | 'leave';
/** `across` is measured from the middle of the road, `along` from the middle of the zebra. */
interface Spot {
  across: number;
  along: number;
}

/** A person who walks to the zebra, crosses, walks on, and comes back later. */
export class Pedestrian {
  phase: Phase = 'rest';
  /** Metres walked, for the movement of the legs. */
  walked = 0;
  walking = false;
  private at: Spot;
  private targets: Spot[] = [];
  private facing: Spot = { across: 0, along: 1 };
  private timer: number;

  constructor(readonly crossing: Crossing, private side: 1 | -1, private lane: number, private random: () => number) {
    this.at = { across: side * PAVEMENT, along: this.farAway() };
    this.timer = random() * 6;
  }

  get x() {
    return this.crossing.x + (this.crossing.vertical ? this.at.across : this.at.along);
  }

  get z() {
    return this.crossing.z + (this.crossing.vertical ? this.at.along : this.at.across);
  }

  get heading() {
    const { across, along } = this.facing;
    const [dx, dz] = this.crossing.vertical ? [across, along] : [along, across];
    return Math.atan2(dx, -dz);
  }

  get isOnRoad() {
    return Math.abs(this.at.across) < HALF_ROAD;
  }

  /** Does a car in direction `heading` have to let this person cross first? */
  isInWayOf(heading: Dir) {
    if (this.phase !== 'cross') return this.phase === 'wait';
    // Seen by the driver: positive is to the right of the centre line, where the car drives.
    const view = heading < 2 ? 1 : -1;
    const walksLeft = -this.side * view < 0;
    return !walksLeft || this.at.across * view > -0.5;
  }

  /** `mayCross` is asked at the kerb; `isBlocked` while walking on the road. */
  update(dt: number, mayCross: () => boolean, isBlocked: () => boolean) {
    this.walking = false;
    if (this.phase === 'rest' || this.phase === 'wait') {
      this.timer -= dt;
      if (this.timer > 0) return;
      if (this.phase === 'rest') this.come();
      else if (mayCross()) this.cross();
      return;
    }
    if (this.phase === 'cross' && isBlocked()) return;
    this.walk(dt);
    if (!this.targets.length) this.arrive();
  }

  private farAway() {
    return (this.random() < 0.5 ? -1 : 1) * (8 + this.random() * 16);
  }

  private come() {
    this.phase = 'come';
    this.targets = [
      { across: this.side * PAVEMENT, along: this.lane },
      { across: this.side * KERB, along: this.lane },
    ];
  }

  private cross() {
    this.phase = 'cross';
    this.targets = [{ across: -this.side * KERB, along: this.lane }];
  }

  private arrive() {
    if (this.phase === 'come') {
      this.phase = 'wait';
      this.timer = 0.7;
    } else if (this.phase === 'cross') {
      this.side = this.side === 1 ? -1 : 1;
      this.phase = 'leave';
      this.targets = [
        { across: this.side * PAVEMENT, along: this.lane },
        { across: this.side * PAVEMENT, along: this.farAway() },
      ];
    } else {
      this.phase = 'rest';
      this.timer = 2 + this.random() * 10;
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
