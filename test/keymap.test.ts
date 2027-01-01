import { afterEach, expect, it, vi } from 'vitest';
import { Controls, type Action } from '../src/app/Controls';
import { labels } from '../src/app/KeyboardPanel';
import { commands, keyboard, Keymap } from '../src/app/keymap';
import { words } from '../src/i18n/de';

afterEach(() => {
  keyboard.reset();
  vi.unstubAllGlobals();
});

it('provides translated bindings for every command and preserves original shortcuts', () => {
  expect(commands.filter(id => !words[labels[id]])).toEqual([]);
  expect(keyboard.keys('throttle')).toEqual(['ArrowUp', 'KeyW']);
  expect(keyboard.keys('clutch')).toEqual(['ShiftLeft', 'ShiftRight']);
  expect(keyboard.driving('Space')).toBe('hardBrake');
  expect(keyboard.keys('intro')).toContain('Space');
  expect(keyboard.driving('KeyN')).toBe(0);
  for (let gear = 1; gear <= 6; gear++) expect(keyboard.driving('Digit' + gear)).toBe(gear);
});

it('rejects collisions including neutral, secondary slots and pause across contexts', () => {
  expect(keyboard.assign('left', 1, 'KeyN')).toBe(0);
  expect(keyboard.assign('left', 0, 'KeyA')).toBe('left');
  expect(keyboard.assign('pause', 0, 'Enter')).toBe('intro');
  expect(keyboard.keys('left')).toEqual(['ArrowLeft', 'KeyA']);
  expect(keyboard.assign('left', 0, '')).toBeUndefined();
  expect(keyboard.label('left')).toBe('A');
  expect(keyboard.assign('right', 1, 'ArrowLeft')).toBeUndefined();
  expect(() => keyboard.assign('right', 1, 'Escape')).toThrow();
});

it('persists edits, resets defaults and tolerates blocked or corrupt storage', () => {
  let saved = '';
  vi.stubGlobal('localStorage', { setItem: (_: string, value: string) => { saved = value; } });
  keyboard.assign('restart', 0, 'Numpad0');
  expect(keyboard.save()).toBe(true);
  expect(new Keymap(saved).driving('Numpad0')).toBe('restart');
  for (const bad of ['{', '{}', saved.replace('Numpad0', 'KeyN'), saved.replace('Numpad0', 'ControlLeft')]) {
    expect(new Keymap(bad).driving('KeyT')).toBe('restart');
  }
  vi.stubGlobal('localStorage', undefined);
  expect(keyboard.save()).toBe(false);
  expect(keyboard.driving('Numpad0')).toBe('restart');
  keyboard.reset();
  expect(keyboard.driving('KeyT')).toBe('restart');
});

it('dispatches held and discrete keys, ignores repeats through pause and clears released inputs', () => {
  const events = new EventTarget();
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  const actions: Action[] = [];
  let driving = true;
  const controls = new Controls(() => driving, action => actions.push(action));
  const send = (code: string, repeat = false, type = 'keydown') =>
    events.dispatchEvent(Object.assign(new Event(type), { code, repeat }));
  keyboard.assign('clutch', 0, 'KeyU');
  keyboard.assign(1, 0, 'Numpad1');
  send('KeyU');
  send('Numpad1');
  send('Numpad1', true);
  send('Digit1');
  send('KeyN');
  expect(actions).toEqual([1, 0]);
  expect(controls.pedals.clutch).toBe(1);
  send('KeyU', false, 'keyup');
  expect(controls.pedals.clutch).toBe(0);
  send('KeyW');
  expect(controls.pedals.throttle).toBe(1);
  controls.release();
  driving = false;
  send('KeyQ');
  driving = true;
  send('KeyW', true);
  expect(controls.pedals.throttle).toBe(0);
  expect(actions).toEqual([1, 0]);
});
