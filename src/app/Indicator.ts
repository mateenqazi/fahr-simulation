import type { Side } from '../core/exam';

const PERIOD = 0.7;

/** The turn signal. It stops by itself when the steering wheel comes back. */
export class Indicator {
  side: Side = 0;
  lit = false;
  private turned = false;
  private time = 0;

  constructor(private onTick: (lit: boolean) => void) {}

  toggle(side: Side) {
    this.side = this.side === side ? 0 : side;
    this.turned = false;
    this.time = 0;
  }

  update(dt: number, steer: number) {
    if (this.side && steer * this.side > 0.2) this.turned = true;
    if (this.turned && Math.abs(steer) < 0.05) {
      this.side = 0;
      this.turned = false;
    }
    this.time += dt;
    const lit = !!this.side && this.time % PERIOD < PERIOD / 2;
    if (this.side && lit !== this.lit) this.onTick(lit);
    this.lit = lit;
  }
}
