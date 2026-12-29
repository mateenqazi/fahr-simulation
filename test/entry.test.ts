import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/app/Game';
import { ENTRY_DURATION, entryAt } from '../src/core/entry';
import { PRACTICE_TOWN } from '../src/core/town';
import type { View } from '../src/render/View';
import type { DashInfo } from '../src/render/car';
import { engineSound, speak } from '../src/audio';

vi.mock('../src/audio', () => ({
  streetSound: vi.fn(), impactSound: vi.fn(), startSound: vi.fn(), engineSound: vi.fn(), quiet: vi.fn(), rainSound: vi.fn(), speak: vi.fn(), tick: vi.fn(), sirenSound: vi.fn(), parkingSound: vi.fn(), transitSound: vi.fn(), warn: vi.fn(),
}));
vi.mock('../src/app/report', () => ({ Report: class { close() {} } }));
vi.mock('../src/app/Hud', () => ({ Hud: class { reset() {} update() {} repeat() {} setEnglish() {} } }));
const menu = vi.hoisted(() => ({ settings: {} as Record<string, string>, change: (_: Record<string, string>) => {} }));
vi.mock('../src/app/settings', () => ({
  connectSettings: (_town: unknown, onChange: (s: unknown) => void) => {
    onChange(menu.settings);
    menu.change = (changes) => onChange(Object.assign(menu.settings, changes));
    return menu.settings;
  },
}));

// Use real input handling and drive state, replacing the browser, audio and graphics.
async function setup(reducedMotion = false, cabin?: Promise<void>) {
  menu.settings = { place: 'practice', street: '', drive: 'exam', daytime: 'day', weather: 'clear', hints: 'on', english: 'on' };
  const events = new EventTarget();
  const elements = new Map<string, { onclick?: () => void; style: { removeProperty(): void } }>();
  const element = (id: string): { onclick?: () => void } => {
    if (!elements.has(id)) elements.set(id, { style: { removeProperty() {} }, toggleAttribute() {}, hasAttribute: (name: string) => name !== 'hidden', getAttribute: () => 'group', focus() {}, querySelectorAll: () => [element('tab')] } as never);
    return elements.get(id)!;
  };
  vi.stubGlobal('document', {
    querySelectorAll: () => [], getElementById: element, body: { dataset: {}, toggleAttribute() {} }, fullscreenEnabled: false, addEventListener() {},
  });
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  let frame!: (time: number) => void;
  let info!: DashInfo;
  const camera = { inside: false, reset() {} };
  const [setConditions, setQuality] = [vi.fn(), vi.fn()];
  const game = new Game({
    camera, quality: { level: { quality: 'low' } }, prepare() {}, setConditions, setQuality, setMirrorView() {}, setPreparation() {}, goTo: async () => {}, isDriveReady: !cabin, whenDriveReady: () => cabin, drawMenu() {}, onFrame(fn: typeof frame) { frame = fn; },
    drawDrive(...args: unknown[]) { info = args[4] as DashInfo; },
  } as unknown as View, PRACTICE_TOWN);
  await game.open();
  let time = performance.now() / 1000;
  const click = (id: string) => element(id).onclick!();
  return {
    game, camera, setConditions, setQuality, dash: () => info,
    click,
    start(kind: string) {
      menu.settings.drive = kind;
      click('start');
    },
    key: (code: string) => events.dispatchEvent(Object.assign(new Event('keydown'), { code })),
    blur: () => events.dispatchEvent(new Event('blur')),
    run(seconds: number) {
      for (let i = 0; i < Math.round(30 * seconds); i++) frame(time += 1 / 30);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('starting a drive', () => {
  it('closes the door before switching views and checks the lamps before idling', () => {
    expect(entryAt(0)).toMatchObject({ open: 0, power: 0, cabin: false, running: false });
    expect(entryAt(3.2).open).toBe(1);
    expect(entryAt(5.42)).toMatchObject({ open: 0, cabin: true, fade: 1, power: 0 });
    expect(entryAt(6.08)).toMatchObject({ press: 1, check: true, running: false });
    expect(entryAt(6.33)).toMatchObject({ sweep: 1, running: true });
    expect(entryAt(ENTRY_DURATION)).toMatchObject({ press: 0, power: 1, settle: 1, check: false, sweep: 0, finished: true });
  });

  it('waits for the cabin when somebody starts at once, and then begins one time', async () => {
    let ready = () => {};
    const { game, start, run } = await setup(false, new Promise((done) => (ready = done)));
    start('exam');
    start('exam');
    run(1);
    expect(game.screen).toBe('menu');
    expect(document.body.dataset).toHaveProperty('loading');
    ready();
    await vi.waitFor(() => expect(game.screen).toBe('entry'));
    await vi.waitFor(() => expect(document.body.dataset).not.toHaveProperty('loading'));
    const { drive } = game;
    run(1);
    expect(game.drive).toBe(drive);
  });

  it('holds the exam, speech and controls until the driver is seated and the engine is running', async () => {
    const { game, start, camera, key, run, dash } = await setup();
    start('exam');
    key('KeyH');
    key('KeyC');
    key('ArrowUp');
    run(3);
    expect(camera.inside).toBe(true);
    expect(dash().entry?.open).toBe(1);
    expect(engineSound).not.toHaveBeenCalledWith(0, expect.any(Number), true);
    run(3.8);
    expect(game.drive.car).toMatchObject({ handbrake: true, speed: 0 });
    expect(game.drive.exam.time).toBe(0);
    expect(speak).not.toHaveBeenCalled();
    expect(dash().entry?.running).toBe(true);
    run(0.7);
    expect(game.screen).toBe('drive');
    expect(dash().entry).toBeUndefined();
    expect(game.drive.exam.time).toBeGreaterThan(0);
    expect(game.drive.exam.time).toBeLessThan(0.3);
    expect(speak).toHaveBeenCalled();
    key('KeyH');
    expect(game.drive.car.handbrake).toBe(false);
  });

  it('resumes the same pose after a pause and skips directly into free drive', async () => {
    const { game, click, start, key, run, dash, blur } = await setup();
    start('free');
    run(1.7);
    const before = dash().entry;
    blur();
    run(3);
    expect(game.screen).toBe('pause');
    expect(dash().entry).toEqual(before);
    click('resume');
    run(0.1);
    expect(game.screen).toBe('entry');
    expect(dash().entry!.time).toBeCloseTo(before!.time + 0.1);
    key('Space');
    run(0.1);
    expect(game.screen).toBe('drive');
    expect(dash().entry).toBeUndefined();
    expect(game.drive.mode).toBe('free');
    key('Escape');
    click('resume');
    expect(game.screen).toBe('drive');
  });

  it('can cancel the intro without an exam result and restart with a fresh clock', async () => {
    const { game, click, start, key, run, dash } = await setup();
    start('exam');
    run(4.5);
    key('Escape');
    click('end');
    expect(game.screen).toBe('menu');
    start('free');
    run(0.1);
    expect(dash().entry!.time).toBeCloseTo(0.1);
    click('skipEntry');
    expect(game.screen).toBe('drive');
  });

  it('honours reduced motion', async () => {
    const { game, start } = await setup(true);
    start('exam');
    expect(game.screen).toBe('drive');
  });
});

describe('help in the car', () => {
  const inDrive = async (kind: string) => {
    const all = await setup(true);
    all.start(kind);
    all.run(5);
    return all;
  };

  it('is missing in the real test: no way on the map, no direction, no view from outside', async () => {
    const { game, camera, key, dash } = await inDrive('exam');
    expect(game.drive.mode).toBe('exam');
    game.drive.exam.plan!.announced = true;
    key('KeyC');
    expect(camera.inside).toBe(true);
    expect(dash()).toMatchObject({ help: false, route: [], next: null });
  });

  it('shows arrows and the view from outside in the practice test, but the map only without a test', async () => {
    const { game, camera, key, dash, run } = await inDrive('practice');
    expect(game.drive.mode).toBe('exam');
    game.drive.exam.plan!.announced = true;
    run(0.1);
    expect(dash()).toMatchObject({ help: false, route: [], next: null });
    key('KeyC');
    expect(camera.inside).toBe(false);
    const free = await inDrive('free');
    expect(free.dash().help).toBe(true);
    expect(free.dash().route.length).toBeGreaterThan(1);
  });

  it('stays the same when one drives again', async () => {
    for (const [kind, help] of [['exam', false], ['free', true]] as const) {
      const { click, dash, run } = await inDrive(kind);
      click('again');
      run(0.5);
      expect(dash().help).toBe(help);
    }
  });
});

describe('settings in a pause', () => {
  it('change the help and the picture, but never the time and weather of the drive', async () => {
    const { key, start, setConditions, setQuality, run, dash } = await setup(true);
    start('free');
    run(1);
    key('Escape');
    setConditions.mockClear();
    menu.change({ quality: 'low', hints: 'off' });
    expect(setQuality).toHaveBeenLastCalledWith('low');
    expect(setConditions).not.toHaveBeenCalled();
    run(0.1);
    expect(dash().help).toBe(true);
  });

  it('close with Esc before the drive goes on', async () => {
    const { game, click, key, start } = await setup(true);
    start('exam');
    key('Escape');
    click('pauseSettings');
    key('Escape');
    expect(game.screen).toBe('pause');
    key('Escape');
    expect(game.screen).toBe('drive');
  });
});
