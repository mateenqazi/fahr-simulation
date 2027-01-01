import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Drive } from '../src/app/Drive';
import { Hud } from '../src/app/Hud';
import { QUIET } from './helpers/robot';

vi.mock('../src/audio', () => ({ tick: () => {} }));

/** As much of a page as the displays need */
class Item {
  textContent = '';
  children: Item[] = [];
  readonly classes = new Set<string>();
  readonly classList = { toggle: (name: string, on: boolean) => void (on ? this.classes.add(name) : this.classes.delete(name)) };
  append(...items: Item[]) { this.children.push(...items); }
  replaceChildren(...items: Item[]) { this.children = items; }
  setAttribute() {}
  remove() {}
  get lastElementChild() { return this.children.at(-1); }
}
const page = new Map<string, Item>();
const at = (id: string) => page.get(id) ?? page.set(id, new Item()).get(id)!;

beforeEach(() => {
  page.clear();
  vi.stubGlobal('document', { getElementById: at, createElement: () => new Item() });
});
afterEach(() => void vi.unstubAllGlobals());

function show(help: boolean, english = true) {
  const warn = vi.fn();
  const [hud, drive] = [new Hud(warn), new Drive('exam')];
  hud.reset(help, english);
  // A fault, a direction, and a driver who has forgotten the parking brake
  drive.exam.plan!.announced = true;
  for (let k = 0; k < 400; k++) drive.exam.update(1 / 60, { ...drive.car, speed: 15.5 }, QUIET);
  const pass = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.1) hud.update(0.1, drive, QUIET, true);
  };
  pass(1);
  return { hud, drive, warn, pass };
}

describe('the screen during the test', () => {
  it('shows all help in the practice test', () => {
    const { drive, warn } = show(true);
    expect(drive.exam.faults.length).toBeGreaterThan(0);
    expect(at('notes').children).toHaveLength(drive.exam.faults.length);
    expect(warn).toHaveBeenCalled();
    expect(at('progress').textContent).toBe('In town · 0:06 of 20:00 min');
    expect(at('arrow').textContent).not.toBe('');
    expect(at('hint').classes.has('on')).toBe(true);
  });

  it('shows and says nothing about faults in the real test, but keeps them for the result', () => {
    const { drive, warn } = show(false);
    expect(drive.exam.faults.length).toBeGreaterThan(0);
    expect(at('notes').children).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
    for (const id of ['progress', 'arrow']) expect(at(id).textContent, id).toBe('');
    expect(at('hint').classes.has('on')).toBe(false);
    expect(at('dash').classes.has('over')).toBe(false);
  });

  it('lets the words of the examiner disappear in the real test, until they are repeated or new', () => {
    const { hud, drive, pass } = show(false);
    const isGone = () => at('say').classes.has('over');
    expect(isGone()).toBe(false);
    pass(10);
    expect(isGone()).toBe(true);
    hud.repeat();
    pass(1);
    expect(isGone()).toBe(false);
    pass(10);
    drive.exam.lastSpeech = { de: 'Neu', en: 'New' };
    pass(0.1);
    expect(isGone()).toBe(false);
  });

  it('always shows the words with help, and the English text only when it is wanted', () => {
    show(true).pass(20);
    expect(at('say').classes.has('over')).toBe(false);
    expect(at('sayEn').textContent).not.toBe('');
    show(true, false);
    expect(at('sayDe').textContent).not.toBe('');
    expect(at('sayEn').textContent).toBe('');
  });
});

it('clears the free drive introduction when coaching is off and repeats it on request', () => {
  const hud = new Hud(() => {});
  const drive = new Drive('free');
  hud.reset();
  hud.update(10, drive, QUIET, false);
  expect(at('say').classes.has('over')).toBe(true);
  hud.repeat();
  hud.update(0.1, drive, QUIET, false);
  expect(at('say').classes.has('over')).toBe(false);
});

it('leaves unchanged dashboard text in place between frames', () => {
  const drive = new Drive('free');
  const hud = new Hud(() => {});
  hud.update(.016, drive, QUIET, false);
  let writes = 0;
  for (const id of ['speed', 'gear', 'limit']) {
    const item = at(id);
    let value = item.textContent;
    Object.defineProperty(item, 'textContent', { get: () => value, set: s => { writes++; value = s; } });
  }
  for (let n = 0; n < 60; n++) hud.update(.016, drive, QUIET, false);
  expect(writes).toBe(0);
  drive.car.speed = 10;
  hud.update(.016, drive, QUIET, false);
  expect(at('speed').textContent).toBe('36');
});
