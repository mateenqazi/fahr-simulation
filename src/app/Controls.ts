import type { Pedals } from '../core/car';
import type { Side } from '../core/exam';
import { Wheel } from './wheel';

/** Keys that are held down while driving. `code` is the place on the keyboard, not the letter. */
const HELD = {
  throttle: ['ArrowUp', 'KeyW'],
  clutch: ['ShiftLeft', 'ShiftRight'],
  brake: ['ArrowDown', 'KeyS'],
  hardBrake: ['Space'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  lookLeft: ['KeyZ'],
  lookRight: ['KeyX'],
  mirror: ['KeyM'],
  far: ['KeyF'],
  flash: ['KeyG'],
};

const PRESSED = {
  KeyQ: 'signalLeft',
  KeyE: 'signalRight',
  KeyR: 'reverse',
  KeyN: 0, Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6,
  KeyJ: 'down', KeyK: 'up', KeyT: 'restart',
  KeyH: 'handbrake',
  KeyC: 'camera',
  KeyI: 'repeat',
  KeyL: 'lights',
  KeyB: 'mainBeam',
  KeyP: 'wipers',
} as const;
export type Action = (typeof PRESSED)[keyof typeof PRESSED];

/** Buttons of a wheel, by their number: paddles for the signals, and the pad for looking around */
const BUTTONS: Record<number, Action> = { 4: 'signalLeft', 5: 'signalRight', 0: 'handbrake', 1: 'reverse', 2: 'lights', 3: 'wipers', 8: 'repeat', 9: 'camera', 10: 'mainBeam', 16: 'down', 17: 'up', 18: 'restart' };
const PAD = { mirror: 12, far: 13, left: 14, right: 15, flash: 11 };

const USED = new Set([...Object.values(HELD).flat(), ...Object.keys(PRESSED)]);

/** Turns keys into pedals, looks and actions. */
export class Controls {
  private keys = new Set<string>();
  readonly wheel: Wheel;

  constructor(private isDriving: () => boolean, onAction: (action: Action) => void) {
    this.wheel = new Wheel((button) => this.isDriving() && button in BUTTONS && onAction(BUTTONS[button]));
    addEventListener('keydown', (e) => {
      if (!this.isDriving() || e.metaKey || e.ctrlKey || !USED.has(e.code)) return;
      e.preventDefault();
      // A key held through a pause or the intro must be released before it can drive the car.
      if (e.repeat && !this.keys.has(e.code)) return;
      this.keys.add(e.code);
      if (!e.repeat && e.code in PRESSED) onAction(PRESSED[e.code as keyof typeof PRESSED]);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  release() {
    this.keys.clear();
  }

  get pedals(): Pedals {
    const wheel = this.wheel.pedals;
    const clutch = this.held('clutch') ? 1 : wheel?.clutch;
    const real = wheel && { ...wheel, clutch, analogClutch: wheel.clutch !== undefined && !this.held('clutch') };
    // The space key still brakes in an emergency.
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

  private held(name: keyof typeof HELD) {
    return HELD[name].some((code) => this.keys.has(code));
  }
}
