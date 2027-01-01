import { clamp } from '../core/math';
import type { Pedals } from '../core/car';

/** One axis of a steering wheel or a set of pedals: the values at rest and at the end */
export interface Axis {
  axis: number;
  from: number;
  to: number;
}
export interface WheelSetup {
  /** The name of the device */
  id: string;
  /** `from` is the middle, `to` the value on the right */
  steer: Axis;
  throttle: Axis;
  brake: Axis;
  clutch?: Axis;
}

const KEY = 'fahrsimulation-wheel';
/** Movements smaller than this are noise. */
const DEAD = { steer: 0.015, pedal: 0.04 };

const isAxis = (a: unknown): a is Axis => !!a && typeof a === 'object' && ['axis', 'from', 'to'].every((k) => Number.isFinite((a as Record<string, unknown>)[k]));
export function readSetup(data: unknown): WheelSetup | null {
  const s = data as Partial<WheelSetup> | null;
  if (!s || typeof s.id !== 'string' || !isAxis(s.steer) || !isAxis(s.throttle) || !isAxis(s.brake)) return null;
  const c = s.clutch;
  if (c !== undefined && (!isAxis(c) || !Number.isInteger(c.axis) || c.axis < 0 || c.from === c.to ||
    [s.steer.axis, s.throttle.axis, s.brake.axis].includes(c.axis))) return null;
  return s as WheelSetup;
}

/** How far an axis is moved: 0 at rest, 1 at the end */
export const shareOf = (value: number, { from, to }: Axis) => (to === from ? 0 : (value - from) / (to - from));

export function pedalsFrom(axes: readonly number[], setup: WheelSetup): Pedals {
  const pedal = (a: Axis) => {
    const share = clamp(shareOf(axes[a.axis] ?? a.from, a));
    return share < DEAD.pedal ? 0 : (share - DEAD.pedal) / (1 - DEAD.pedal);
  };
  const turned = clamp(shareOf(axes[setup.steer.axis] ?? setup.steer.from, setup.steer), -1, 1);
  // Soft around the middle: small movements keep the car straight.
  const steer = Math.abs(turned) < DEAD.steer ? 0 : Math.sign(turned) * Math.abs(turned) ** 1.25;
  return { steer, throttle: pedal(setup.throttle), brake: pedal(setup.brake), ...(setup.clutch && { clutch: pedal(setup.clutch) }), isWheel: true };
}

/** All axes, and behind them the buttons: gamepads have their triggers there. */
export const axesOf = (g: Pick<Gamepad, 'axes' | 'buttons'>) => [...g.axes, ...g.buttons.map((b) => b.value)];

/** The axis that has moved most since a moment before, or null when none has moved clearly */
export function movedAxis(before: readonly number[], now: readonly number[], except: readonly number[] = []): Axis | null {
  let best: Axis | null = null;
  now.forEach((to, axis) => {
    const from = before[axis] ?? 0;
    if (except.includes(axis) || Math.abs(to - from) < 0.35) return;
    if (!best || Math.abs(to - from) > Math.abs(best.to - best.from)) best = { axis, from, to };
  });
  return best;
}

/** A steering wheel or gamepad that the browser knows. It has to be set up once, because every wheel numbers its pedals differently. */
export class Wheel {
  setup: WheelSetup | null;
  private pressed = new Set<number>();

  constructor(private readonly onButton: (button: number) => void = () => {}) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      // Not set up
    }
    this.setup = readSetup(saved);
  }

  static devices(): Gamepad[] {
    return (globalThis.navigator?.getGamepads?.() ?? []).filter((g): g is Gamepad => !!g?.connected);
  }

  save(setup: WheelSetup | null) {
    this.setup = setup;
    try {
      if (setup) localStorage.setItem(KEY, JSON.stringify(setup));
      else localStorage.removeItem(KEY);
    } catch {
      // It works for this visit.
    }
  }

  private get device() {
    return this.setup ? Wheel.devices().find((g) => g.id === this.setup!.id) ?? null : null;
  }

  /** The position of the wheel and pedals, or null without a device */
  get pedals(): Pedals | null {
    const { device, setup } = this;
    return device && setup ? pedalsFrom(axesOf(device), setup) : null;
  }

  isHeld(button: number) {
    return !!this.device?.buttons[button]?.pressed;
  }

  /** Reports buttons at the moment when they are pressed. */
  poll() {
    const { device } = this;
    if (!device) return;
    // Button-backed pedals (including gamepad triggers) must not also shift or toggle a switch.
    const { throttle, brake, clutch } = this.setup!;
    device.buttons.forEach((b, n) => {
      const axis = device.axes.length + n;
      const assigned = clutch?.axis === axis || throttle.axis === axis || brake.axis === axis;
      if (b.pressed && !assigned && !this.pressed.has(n)) this.onButton(n);
      if (b.pressed) this.pressed.add(n);
      else this.pressed.delete(n);
    });
  }
}
