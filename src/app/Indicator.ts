import type { CarState } from '../core/car';
import type { Side } from '../core/exam';
import { angleBetween } from '../core/town';

const PERIOD = 0.7;
/** The car has turned when its direction has changed by this many radians. Steering into the next lane is less. */
const TURN = 0.5;

/** The turn signal. It stops by itself when the steering wheel comes back after a turn or in the next lane. */
export class Indicator {
  side: Side = 0;
  lit = false;
  private done = false;
  /** Direction of the car when the signal began */
  private from: number | null = null;
  private time = 0;

  constructor(private onTick: (lit: boolean) => void) {}

  toggle(side: Side) {
    this.side = this.side === side ? 0 : side;
    this.done = false;
    this.from = null;
    this.time = 0;
  }

  /** `changed` is the side to which the car has just gone into another lane. */
  update(dt: number, { steer, heading }: Pick<CarState, 'steer' | 'heading'>, changed: Side = 0) {
    this.from ??= heading;
    if (this.side && (changed === this.side || angleBetween(this.from, heading) * this.side > TURN)) this.done = true;
    if (this.side && this.done && Math.abs(steer) < 0.05) this.toggle(this.side);
    this.time += dt;
    const lit = !!this.side && this.time % PERIOD < PERIOD / 2;
    if (this.side && lit !== this.lit) this.onTick(lit);
    this.lit = lit;
  }
}
