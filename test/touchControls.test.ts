import { afterEach, expect, it, vi } from 'vitest';
import { Controls, type Action } from '../src/app/Controls';
import { travel } from '../src/app/TouchControls';

afterEach(() => vi.unstubAllGlobals());

it('centres small steering movements and reaches full travel inside the edges', () => {
  expect(travel('steer', 0.51)).toBe(0);
  expect(travel('steer', 0.3)).toBeCloseTo(-travel('steer', 0.7));
  expect(travel('steer', -1)).toBe(-1);
  expect(travel('steer', 1.2)).toBe(1);
  expect(travel('brake', 0.1)).toBe(1);
  expect(travel('throttle', 0.5)).toBeCloseTo(0.5);
  expect(travel('brake', 1.1)).toBe(0);
});

function setup() {
  const pads = new Map<string, HTMLButtonElement>();
  const append = vi.fn();
  vi.stubGlobal('navigator', { maxTouchPoints: 5 });
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('document', {
    body: { append },
    createElement: () => ({
      setAttribute(this: HTMLButtonElement, key: string, value: string) {
        if (key === 'data-pad' || key === 'aria-label') pads.set(value, this);
      },
      append, remove() {}, toggleAttribute() {}, removeAttribute() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      setPointerCapture() {}, hasPointerCapture: () => false,
      style: { setProperty() {}, removeProperty() {} },
    }),
  });
  const actions: Action[] = [];
  const controls = new Controls(() => true, action => actions.push(action));
  controls.touch.configure('auto', action => actions.push(action), () => controls.release());
  function send(id: string, pointerId: number, event: 'onpointerdown' | 'onpointermove' | 'onpointerup' | 'onpointercancel' | 'onlostpointercapture' = 'onpointerdown', position = 10) {
    const pad = pads.get(id)!;
    pad[event]!.call(pad, { pointerId, button: 0, clientX: position, clientY: position, preventDefault() {} } as PointerEvent);
  }
  return { controls, actions, send };
}

it('steers and accelerates independently, giving the brake priority until released', () => {
  const { controls, send } = setup();
  send('steer', 1);
  send('throttle', 2);
  expect(controls.pedals).toMatchObject({ steer: -1, throttle: 1 });
  send('steer', 1, 'onpointermove', 90);
  send('brake', 3);
  expect(controls.pedals).toMatchObject({ steer: 1, throttle: 0, brake: 1 });
  send('brake', 3, 'onpointerup');
  expect(controls.pedals).toMatchObject({ steer: 1, throttle: 1, brake: 0 });
  send('throttle', 2, 'onpointercancel');
  send('steer', 1, 'onlostpointercapture');
  expect(controls.pedals).toMatchObject({ steer: 0, throttle: 0, brake: 0 });
});

it('ignores a second finger on the same pad and releases every input on pause', () => {
  const { controls, actions, send } = setup();
  send('clutch', 1);
  send('clutch', 2);
  send('clutch', 2, 'onpointerup');
  send('Shift up', 3);
  expect(actions).toEqual(['up']);
  expect(controls.pedals.clutch).toBe(1);
  send('lookLeft', 4);
  expect(controls.look).toBe(-1);
  send('throttle', 5);
  send('Pause', 6);
  send('throttle', 5, 'onpointermove');
  expect(controls.look).toBe(0);
  expect(controls.pedals).toMatchObject({ clutch: 0, throttle: 0 });
});

it('clears held controls when touch is disabled', () => {
  const { controls, send } = setup();
  send('mirror', 1);
  send('brake', 2);
  expect(controls.mirror).toBe(true);
  controls.touch.configure('off', vi.fn(), vi.fn());
  expect(controls.mirror).toBe(false);
  expect(controls.pedals.brake).toBe(0);
});
