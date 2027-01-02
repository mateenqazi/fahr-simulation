import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectSettings, loadSettings, type Settings } from '../src/app/settings';
import { trafficLine } from '../src/app/trafficLine';
import { PRACTICE_TOWN } from '../src/core/town';

const page = readFileSync('index.html', 'utf8');
const part = (from: string, to: string) => page.slice(page.indexOf(from), page.indexOf(to, page.indexOf(from)));
const menu = part('<main', '</main>');
const settings = part('<section id="settings"', '</section>');
const IN_MENU = ['drive', 'place', 'street', 'daytime', 'week', 'weather'];
const IN_SETTINGS = ['minutes', 'exercise', 'preparation', 'density', 'hazards', 'handling', 'transmission', 'touch', 'hints', 'english', 'quality', 'mirrorView'];

const storage = new Map<string, string>();
const save = (values: unknown) => storage.set('fahrsimulation', JSON.stringify(values));

/** A field as it is in the page: a list, a switch or a group of radio buttons */
function field(id: string) {
  const [tag] = page.match(new RegExp(`<[^>]* id="${id}"[^>]*>`)) ?? [''];
  const type = tag.startsWith('<fieldset') ? 'fieldset' : tag.includes('checkbox') ? 'checkbox' : 'other';
  const radios = [...page.matchAll(new RegExp(`name="${id}" value="(\\w+)"`, 'g'))].map(([, value]) => ({ value, checked: false }));
  return { type, value: '', checked: false, textContent: '', options: [{ value: 'practice' }], radios, querySelectorAll: () => radios, toggleAttribute() {}, replaceChildren() {}, onchange: (_: unknown) => {} };
}
const fields = new Map<string, ReturnType<typeof field>>();
const at = (id: string) => fields.get(id) ?? fields.set(id, field(id)).get(id)!;

beforeEach(() => {
  storage.clear();
  fields.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal('document', { getElementById: at });
  vi.stubGlobal('Option', class {});
});
afterEach(() => void vi.unstubAllGlobals());

describe('the main page', () => {
  it('has only the important choices; the others are in the settings', () => {
    const ids = [...menu.matchAll(/<(?:select|fieldset|input)[^>]* id="(\w+)"/g)].map(([, id]) => id);
    expect(ids).toEqual(IN_MENU);
    for (const id of IN_SETTINGS) expect(settings).toContain(`id="${id}"`);
    expect(menu).not.toContain('id="rule"');
    expect(menu).not.toContain('<kbd>');
  });

  it('offers every value that the game knows', () => {
    for (const [key, value] of [['daytime', 'morning'], ['daytime', 'noon'], ['daytime', 'day'], ['week', 'free'], ['drive', 'practice']]) expect(menu).toContain(`name="${key}" value="${value}"`);
    for (const value of ['auto', 'quiet', 'light', 'normal', 'dense', 'rush']) expect(settings).toContain(`<option value="${value}">`);
  });

  it('connects each tab with its group', () => {
    const groups = [...settings.matchAll(/aria-controls="(\w+)"/g)].map(([, id]) => id);
    expect(groups).toHaveLength(6);
    for (const id of groups) expect(settings).toContain(`role="tabpanel" id="${id}"`);
  });
});

describe('saved choices', () => {
  it('begin with the real test on a workday, with traffic that fits the time', () => {
    expect(loadSettings()).toMatchObject({ drive: 'exam', daytime: 'day', week: 'workday', density: 'auto', hints: 'off', handling: 'realistic', transmission: 'automatic' });
  });

  it('come back on the next visit', () => {
    const chosen = { transmission: 'manual', drive: 'free', daytime: 'noon', week: 'free', density: 'rush', hints: 'off' };
    save(chosen);
    expect(loadSettings()).toMatchObject(chosen);
  });

  it('fall back when the storage is broken', () => {
    const usual = loadSettings();
    save({ drive: 'fly', daytime: 7, week: null, density: 'huge', place: 5, street: {} });
    expect(loadSettings()).toEqual(usual);
    for (const text of ['{', 'null', '3']) {
      storage.set('fahrsimulation', text);
      expect(loadSettings()).toEqual(usual);
    }
  });

  it('show in the page and are saved at once', () => {
    save({ place: 'practice', week: 'free', hazards: 'off', hints: 'on' });
    const seen: Settings[] = [];
    connectSettings(PRACTICE_TOWN, (s) => seen.push({ ...s }));
    expect(at('week').radios.find((r) => r.checked)?.value).toBe('free');
    expect([at('hazards').checked, at('hints').checked]).toEqual([false, true]);
    expect(at('touch').value).toBe('auto');
    at('touch').onchange({ target: { value: 'on' } });
    expect(loadSettings().touch).toBe('on');
    at('daytime').onchange({ target: { value: 'noon' } });
    at('hazards').onchange({ target: { value: 'on', checked: true } });
    at('density').onchange({ target: { value: 'light' } });
    expect(loadSettings()).toMatchObject({ place: 'practice', week: 'free', daytime: 'noon', hazards: 'on', density: 'light' });
    expect(seen.at(-1)).toEqual(loadSettings());
    expect(at('trafficLine').textContent).toBe('Chosen in the settings: only a few cars');
  });
});

describe('the line about the traffic', () => {
  it.each([
    ['morning', 'workday', 'Rush hour: many cars at junctions'],
    ['evening', 'workday', 'Workday, evening: a lot of traffic'],
    ['noon', 'free', 'Busiest time of the day: many cars at junctions'],
    ['night', 'free', 'Free day, night: the streets are almost empty'],
  ] as const)('fits a %s on a %s', (daytime, week, text) => {
    expect(trafficLine({ daytime, week, density: 'auto' })).toBe(text);
  });
});
