import type { Pedals } from '../core/car';
import type { Side } from '../core/exam';
import { TouchControls } from './TouchControls';
import { Wheel } from './wheel';
import { isHeld, keyboard, type Action, type Held } from './keymap';
export type { Action } from './keymap';

/** Buttons of a wheel, by their number: paddles for the signals, and the pad for looking around */
const BUTTONS: Record<number, Action> = { 4: 'signalLeft', 5: 'signalRight', 0: 'handbrake', 1: 'reverse', 2: 'lights', 3: 'wipers', 8: 'repeat', 9: 'camera', 10: 'mainBeam', 16: 'down', 17: 'up', 18: 'restart' };
const PAD = { mirror: 12, far: 13, left: 14, right: 15, flash: 11 };

/** Turns keys into pedals, looks and actions. */
export class Controls {
  private keys = new Set<string>();
  readonly wheel: Wheel;
  readonly touch = new TouchControls();

  constructor(private isDriving: () => boolean, onAction: (action: Action) => void) {
    this.wheel = new Wheel((button) => this.isDriving() && button in BUTTONS && onAction(BUTTONS[button]));
    addEventListener('keydown', (e) => {
      if (!this.isDriving() || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const command = keyboard.driving(e.code);
      if (command === undefined) return;
      e.preventDefault();
      // A key held through a pause or the intro must be released before it can drive the car.
      if (e.repeat && !this.keys.has(e.code)) return;
      this.keys.add(e.code);
      if (!e.repeat && !isHeld(command)) onAction(command);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  release() {
    this.keys.clear();
    this.touch.release();
  }

  get pedals(): Pedals {
    return this.touch.pedals(this.physicalPedals());
  }

  private physicalPedals(): Pedals {
    const wheel = this.wheel.pedals;
    const clutch = this.held('clutch') ? 1 : wheel?.clutch;
    const real = wheel && { ...wheel, clutch, analogClutch: wheel.clutch !== undefined && !this.held('clutch') };
    // The emergency brake key overrides a connected wheel.
    if (real) return this.held('hardBrake') ? { ...real, throttle: 0, brake: 1 } : real;
    return {
      clutch: clutch ?? 0,
      throttle: this.held('throttle') ? 1 : 0,
      brake: this.held('hardBrake') ? 1 : this.held('brake') ? 0.5 : 0,
      steer: Number(this.held('right')) - Number(this.held('left')),
    };
  }

  /** Looks with the keys; those with the buttons of a wheel are in `looks`. */
  get look() {
    return (Number(this.held('lookRight')) - Number(this.held('lookLeft'))) as Side;
  }

  get mirror() {
    return this.held('mirror');
  }

  /** Both kinds of looks, each with its own source */
  get looks() {
    const { wheel, look, mirror } = this;
    return { look, mirror, wheel: { look: (Number(wheel.isHeld(PAD.right)) - Number(wheel.isHeld(PAD.left))) as Side, mirror: wheel.isHeld(PAD.mirror) } };
  }

  /** Looks far ahead, for signs and lights that are small on a screen */
  get far() {
    return this.held('far') || this.wheel.isHeld(PAD.far);
  }

  /** Flashes the main beam as long as the lever is pulled */
  get flash() {
    return this.held('flash') || this.wheel.isHeld(PAD.flash);
  }

  private held(name: Held) {
    if ((name === 'clutch' || name === 'lookLeft' || name === 'lookRight' || name === 'mirror') && this.touch.held(name)) return true;
    return keyboard.keys(name).some((code) => this.keys.has(code));
  }
}
