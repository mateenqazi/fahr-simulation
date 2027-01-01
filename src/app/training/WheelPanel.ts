import { t } from '../../i18n';
import { h } from '../dom';
import { axesOf, movedAxis, Wheel, type Axis, type WheelSetup } from '../wheel';

type Step = { name: 'steer' | 'throttle' | 'brake' | 'clutch'; text: string };
const STEPS: Step[] = [
  { name: 'steer', text: 'Turn the wheel fully to the right and hold it.' },
  { name: 'throttle', text: 'Let the wheel go. Press the accelerator fully and hold it.' },
  { name: 'brake', text: 'Release the accelerator. Press the brake fully and hold it.' },
  { name: 'clutch', text: 'Release the brake. Press the clutch fully and hold it.' },
];
/** Seconds for which an axis has to stay at its end */
const HOLD = 0.6;

/** Finds out which axis of a wheel belongs to steering and pedals. */
export class WheelPanel {
  readonly root = h('div', { class: 'wheelPanel' });
  private readonly text = h('p', { role: 'status' });
  private readonly bars = { steer: h('i'), throttle: h('i'), brake: h('i'), clutch: h('i') };
  private timer = 0;
  private running: { device: string; rest: number[]; step: number; count: number; found: Partial<Record<Step['name'], Axis>>; best: Axis | null; held: number } | null = null;

  constructor(private readonly wheel: Wheel) {
    const bar = (name: Step['name'], title: string) => h('div', { class: 'axis' }, title, h('span', { class: name }, this.bars[name]));
    this.root.append(
      h('p', {}, 'Connect a steering wheel with pedals, or a gamepad, and press one of its buttons so that the browser finds it. Then set it up once.'),
      this.text, bar('steer', 'Steering'), bar('throttle', 'Accelerator'), bar('brake', 'Brake'), bar('clutch', 'Clutch'),
      h('div', { class: 'buttons' }, h('button', { onclick: () => this.begin() }, 'Set up'),
        h('button', { onclick: () => this.begin(true) }, 'Set up with clutch'), h('button', { class: 'second', onclick: () => {
        this.running = null;
        this.wheel.save(null);
      } }, 'Use the keyboard only')),
      h('p', {}, 'Manual gearbox: buttons 17 and 18 shift down and up, 19 restarts the engine. Use the clutch key if you have no clutch pedal.'),
      h('p', {}, 'Paddles: signals. Buttons 1 to 4: parking brake, reverse, headlights, wipers. Direction pad: up for the mirror, down to look far ahead, left and right for the shoulders. Stick presses: main beam, flash. The keys work at the same time. Force feedback is not supported by browsers.'),
    );
  }

  shown() {
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.update(), 50);
  }

  hidden() {
    clearInterval(this.timer);
    this.running = null;
  }

  private begin(withClutch = false) {
    const [device] = Wheel.devices();
    if (!device) return;
    this.running = { device: device.id, rest: axesOf(device), count: withClutch ? STEPS.length : STEPS.length - 1, step: 0, found: {}, best: null, held: 0 };
  }

  private update() {
    const { running, wheel } = this;
    const devices = Wheel.devices();
    const pedals = wheel.pedals;
    this.bars.steer.style.left = `${50 + (pedals?.steer ?? 0) * 46}%`;
    this.bars.throttle.style.width = `${(pedals?.throttle ?? 0) * 100}%`;
    this.bars.brake.style.width = `${(pedals?.brake ?? 0) * 100}%`;
    this.bars.clutch.style.width = `${(pedals?.clutch ?? 0) * 100}%`;
    if (!running) {
      this.text.textContent = t(pedals ? `Ready: ${wheel.setup!.id}` : devices.length ? `Found: ${devices[0].id}. Leave the wheel straight and the pedals free, then choose "Set up".` : 'No device found yet.');
      return;
    }
    const device = devices.find((d) => d.id === running.device);
    if (!device) {
      this.running = null;
      return;
    }
    const step = STEPS[running.step];
    this.text.textContent = `${t('{n} of {all}', { n: running.step + 1, all: running.count })}: ${t(step.text)}`;
    const used = Object.values(running.found).map((a) => a.axis);
    const now = movedAxis(running.rest, axesOf(device), used);
    if (!now) return void (running.held = 0);
    const isSame = running.best?.axis === now.axis && Math.abs(running.best.to - now.to) < 0.02;
    running.held = isSame ? running.held + 0.05 : 0;
    running.best = now;
    if (running.held < HOLD) return;
    running.found[step.name] = now;
    running.held = 0;
    running.best = null;
    running.step++;
    if (running.step < running.count) return;
    this.running = null;
    wheel.save({ id: running.device, ...running.found } as WheelSetup);
  }
}
