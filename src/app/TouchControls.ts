import { clamp } from '../core/math';
import type { Drive } from './Drive';
import type { Pedals } from '../core/car';
import { h } from './dom';
import { labels } from './KeyboardPanel';
import type { Action } from './keymap';

export type TouchMode = 'auto' | 'on' | 'off';
type Axis = 'steer' | 'brake' | 'throttle';
type Hold = Axis | 'clutch' | 'mirror' | 'lookLeft' | 'lookRight';

// The outer tenth of a pad reaches full travel without aiming for the border.
const EDGE = 0.1;
const CENTRE = 0.06;
export function travel(axis: Axis, fraction: number) {
  const position = clamp((fraction - EDGE) / (1 - 2 * EDGE));
  if (axis !== 'steer') return 1 - position;
  const signed = position * 2 - 1;
  return Math.abs(signed) <= CENTRE ? 0 : Math.sign(signed) * (Math.abs(signed) - CENTRE) / (1 - CENTRE);
}

/** One owner per pad. A second finger can never release another finger's input. */
export class TouchControls {
  private readonly owners = new Map<Hold, number>();
  private readonly pads = new Map<Hold, HTMLElement>();
  private readonly values = { steer: 0, brake: 0, throttle: 0 };
  private root?: HTMLElement;
  private readonly switches = new Map<Action, HTMLButtonElement>();

  update(drive: Drive) {
    if (!this.root) return;
    for (const [action, button] of this.switches) {
      const active = action === 'handbrake' ? drive.car.handbrake : action === 'reverse' ? drive.car.reverse
        : action === 'lights' ? drive.lights : action === 'wipers' ? drive.wipers
        : drive.indicator.side === (action === 'signalLeft' ? -1 : 1);
      const state = String(!!active);
      if (button.ariaPressed !== state) button.ariaPressed = state;
    }
  }

  held(id: Hold) { return this.owners.has(id); }

  pedals(base: Pedals): Pedals {
    const steering = this.held('steer');
    const braking = this.held('brake');
    const gas = this.held('throttle');
    if (!steering && !braking && !gas) return base;
    const brake = Math.max(base.brake, this.values.brake);
    return {
      ...base, brake, steer: steering ? this.values.steer : base.steer,
      throttle: brake > 0 ? 0 : gas ? this.values.throttle : base.throttle,
      isWheel: steering ? false : base.isWheel,
    };
  }

  release() {
    for (const [id, pointer] of this.owners) this.end(id, pointer);
  }

  private end(id: Hold, pointer: number) {
    if (this.owners.get(id) !== pointer) return;
    this.owners.delete(id);
    const pad = this.pads.get(id)!;
    pad.removeAttribute('data-held');
    pad.style.removeProperty('--travel');
    if (id === 'steer' || id === 'brake' || id === 'throttle') this.values[id] = 0;
    if (pad.hasPointerCapture(pointer)) pad.releasePointerCapture(pointer);
  }

  private pad(id: Hold, text: string) {
    const pad = h('button', { type: 'button', 'data-pad': id, 'aria-label': id === 'steer' ? 'Steer' : labels[id] }, text);
    this.pads.set(id, pad);
    let bounds: DOMRect;
    const move = (e: PointerEvent) => {
      if (this.owners.get(id) !== e.pointerId || (id !== 'steer' && id !== 'brake' && id !== 'throttle')) return;
      const horizontal = id === 'steer';
      const fraction = horizontal ? (e.clientX - bounds.left) / bounds.width : (e.clientY - bounds.top) / bounds.height;
      const value = this.values[id] = travel(id, fraction);
      pad.style.setProperty('--travel', (horizontal ? 50 + value * 40 : value * 100) + '%');
    };
    pad.onpointerdown = e => {
      if (e.button !== 0 || this.held(id)) return;
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      this.owners.set(id, e.pointerId);
      bounds = pad.getBoundingClientRect();
      pad.toggleAttribute('data-held', true);
      move(e);
    };
    pad.onpointermove = move;
    pad.onpointerup = pad.onpointercancel = pad.onlostpointercapture = e => this.end(id, e.pointerId);
    return pad;
  }

  configure(mode: TouchMode, act: (action: Action) => void, pause: () => void) {
    const enabled = mode === 'on' || (mode === 'auto' && navigator.maxTouchPoints > 0);
    if (!enabled) {
      this.release();
      this.root?.remove();
      this.root = undefined;
      this.pads.clear();
      this.switches.clear();
      return;
    }
    if (this.root) return;
    // Secondary touches (e.g. shifting with the clutch held) may not generate a click.
    const button = (label: string, text: string, run: () => void) => h('button', {
      type: 'button', 'aria-label': label, title: label,
      onpointerdown: (e: PointerEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        run();
      },
      onclick: (e: MouseEvent) => { if (!e.detail) run(); },
    }, text);
    const tap = (id: Action, text: string) => {
      const control = button(labels[id], text, () => act(id));
      if (['signalLeft', 'signalRight', 'lights', 'wipers', 'reverse', 'handbrake'].includes(String(id))) {
        this.switches.set(id, control);
      }
      return control;
    };
    const row = (...buttons: HTMLElement[]) => h('div', {}, ...buttons);
    this.root = h('div', { id: 'touchDrive', oncontextmenu: (e: Event) => e.preventDefault() },
      h('div', { class: 'touchLeft' },
        row(this.pad('lookLeft', '↖'), this.pad('mirror', 'Mirror'), this.pad('lookRight', '↗')),
        row(tap('signalLeft', '◀'), tap('handbrake', 'Ⓟ'), tap('reverse', 'R'), tap('signalRight', '▶')),
        this.pad('steer', '↔')),
      h('div', { class: 'touchRight' },
        row(tap('lights', 'Lights'), tap('wipers', 'Wipe'), button('Pause', 'Ⅱ', pause)),
        row(this.pad('brake', 'Brake'), this.pad('throttle', 'Gas'))),
      h('div', { class: 'touchManual' },
        row(this.pad('clutch', 'Clutch'), tap('down', '−'), tap('up', '+'), tap(0, 'N'), tap('restart', '↻'))));
    document.body.append(this.root);
  }
}
