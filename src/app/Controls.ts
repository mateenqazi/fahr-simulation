import type { Pedals } from '../core/car';
import type { Side } from '../core/exam';

/** Keys that are held down while driving. `code` is the place on the keyboard, not the letter. */
const HELD = {
  throttle: ['ArrowUp', 'KeyW'],
  brake: ['ArrowDown', 'KeyS'],
  hardBrake: ['Space'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  lookLeft: ['KeyZ'],
  lookRight: ['KeyX'],
  mirror: ['KeyM'],
};

const PRESSED = {
  KeyQ: 'signalLeft',
  KeyE: 'signalRight',
  KeyR: 'reverse',
  KeyH: 'handbrake',
  KeyC: 'camera',
  KeyI: 'repeat',
  KeyL: 'lights',
  KeyP: 'wipers',
} as const;
export type Action = (typeof PRESSED)[keyof typeof PRESSED];

const USED = new Set([...Object.values(HELD).flat(), ...Object.keys(PRESSED)]);

/** Turns keys into pedals, looks and actions. */
export class Controls {
  private keys = new Set<string>();

  constructor(private isDriving: () => boolean, onAction: (action: Action) => void) {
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
    return {
      throttle: this.held('throttle') ? 1 : 0,
      brake: this.held('hardBrake') ? 1 : this.held('brake') ? 0.5 : 0,
      steer: Number(this.held('right')) - Number(this.held('left')),
    };
  }

  get look() {
    return (Number(this.held('lookRight')) - Number(this.held('lookLeft'))) as Side;
  }

  get mirror() {
    return this.held('mirror');
  }

  private held(name: keyof typeof HELD) {
    return HELD[name].some((code) => this.keys.has(code));
  }
}
