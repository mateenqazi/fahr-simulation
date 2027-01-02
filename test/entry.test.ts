import { keyboard } from '../src/app/keymap';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/app/Game';
import { checkpoints, MOST_TRIES, type Attempt } from '../src/app/recovery';
import { ENTRY_DURATION, entryAt } from '../src/core/entry';
import { PRACTICE_TOWN } from '../src/core/town';
import type { View } from '../src/render/View';
import type { DashInfo } from '../src/render/car';
import { engineSound, speak } from '../src/audio';

vi.mock('../src/audio', () => ({
  streetSound: vi.fn(), impactSound: vi.fn(), startSound: vi.fn(), engineSound: vi.fn(), quiet: vi.fn(), rainSound: vi.fn(), speak: vi.fn(), tick: vi.fn(), sirenSound: vi.fn(), parkingSound: vi.fn(), transitSound: vi.fn(), warn: vi.fn(),
}));
vi.mock('../src/app/KeyboardPanel', () => ({ connectKeyboard() {} }));
vi.mock('../src/app/report', () => ({ Report: class { close() {} show() {} } }));
vi.mock('../src/app/Hud', () => ({ Hud: class { refreshHintKey() {} reset() {} update() {} repeat() {} setEnglish() {} } }));
const menu = vi.hoisted(() => ({ settings: {} as Record<string, string>, change: (_: Record<string, string>) => {} }));
vi.mock('../src/app/settings', () => ({
  connectSettings: (_town: unknown, onChange: (s: unknown) => void) => {
    onChange(menu.settings);
    menu.change = (changes) => onChange(Object.assign(menu.settings, changes));
    return menu.settings;
  },
}));

// Use real input handling and drive state, replacing the browser, audio and graphics.
async function setup(reducedMotion = false, cabin?: Promise<void>, attempt?: Attempt) {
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
  let lose!: (why: string) => void;
  const camera = { inside: false, reset() {} };
  const [setConditions, setQuality] = [vi.fn(), vi.fn()];
  const game = new Game({
    camera, quality: { level: { quality: 'low' } }, prepare() {}, setConditions, setQuality, setMirrorView() {}, setPreparation() {}, goTo: async () => {}, isDriveReady: !cabin, whenDriveReady: () => cabin, drawMenu() {}, onLost(tell: (why: string) => void) { lose = tell; }, onFrame(fn: typeof frame) { frame = fn; },
    drawDrive(...args: unknown[]) { info = args[4] as DashInfo; },
  } as unknown as View, PRACTICE_TOWN, attempt);
  await game.open();
  let time = performance.now() / 1000;
  const click = (id: string) => element(id).onclick!();
  return {
    element, lose: (why: string) => lose(why),
    game, camera, setConditions, setQuality, dash: () => info,
    click,
    start(kind: string) {
      menu.settings.drive = kind;
      click('start');
    },
    release: (code: string) => events.dispatchEvent(Object.assign(new Event('keyup'), { code })),
    key: (code: string) => events.dispatchEvent(Object.assign(new Event('keydown'), { code })),
    blur: () => events.dispatchEvent(new Event('blur')),
    run(seconds: number) {
      for (let i = 0; i < Math.round(30 * seconds); i++) frame(time += 1 / 30);
    },
  };
}

afterEach(() => {
  keyboard.reset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('starting a drive', () => {
  it('uses the chosen intro and pause keys and retains Escape as a fallback', async () => {
    const { game, start, key, click } = await setup();
    keyboard.assign('intro', 0, 'KeyU');
    keyboard.assign('pause', 0, 'KeyV');
    start('exam');
    await vi.waitFor(() => expect(game.screen).toBe('entry'));
    key('Space');
    expect(game.screen).toBe('entry');
    key('KeyU');
    expect(game.screen).toBe('drive');
    key('KeyV');
    expect(game.screen).toBe('pause');
    click('resume');
    expect(game.screen).toBe('drive');
    key('Escape');
    expect(game.screen).toBe('pause');
  });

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

describe('a lost picture', () => {
  const storage = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  };
  async function lost(kind: string, attempt?: Attempt) {
    const [local, tab, reload] = [storage(), storage(), vi.fn()];
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', tab);
    vi.stubGlobal('location', { reload });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const app = await setup(true, undefined, attempt);
    app.start(kind);
    app.run(1);
    return { ...app, reload, tab: () => JSON.parse(tab.getItem('fahrsimulation-recovery') ?? 'null'), part: (id: string) => app.element(id) as unknown as { hidden: boolean; textContent: string } };
  }

  it('stops the drive and the sound at once and keeps the place, but never loads the page by itself', async () => {
    const { game, lose, run, reload, click, tab, part } = await lost('exam');
    expect(game.screen).toBe('drive');
    game.drive.car.x += 3;
    const { time } = game.drive.exam;
    lose('WebGPU: unknown');
    expect(game.screen).toBe('lost');
    expect(engineSound).toHaveBeenLastCalledWith(0, 0, false);
    run(5);
    expect(game.drive.exam.time).toBe(time);
    expect(checkpoints.read()!.pose.x).toBeCloseTo(game.drive.car.x);
    expect(part('lostDrive').textContent).toContain('without a grade');
    expect(reload).not.toHaveBeenCalled();
    click('lostResume');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(tab()).toEqual({ tries: 1, resume: true });
  });

  it('offers no more tries after the last one', async () => {
    const { lose, part, reload } = await lost('free', { tries: MOST_TRIES, resume: false });
    lose('WebGL: unknown');
    lose('WebGL: unknown');
    expect(part('lostRetry').hidden).toBe(true);
    expect(part('lostResume').hidden).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it('goes on with the drive as practice, and forgets it at its end', async () => {
    const { game, lose, element, click } = await lost('exam');
    const { seed } = game.drive.session!;
    lose('WebGPU: unknown');
    const again = await setup(true, undefined, { tries: 1, resume: true });
    expect((again.element('resumeDrive') as unknown as { hidden: boolean }).hidden).toBe(false);
    again.click('resumeStart');
    expect(again.game.screen).toBe('drive');
    expect(again.game.drive.session).toMatchObject({ kind: 'free', seed });
    expect(again.game.drive.exam.mode).toBe('free');
    void element; void click;
    again.click('end');
    expect(checkpoints.read()).toBeNull();
  });
});

it('drives a manual car from the menu with keyboard clutch, gear selection and reverse camera', async () => {
  const { game, start, key, release, run, dash } = await setup();
  menu.change({ transmission: 'manual' });
  start('free');
  run(8);
  expect(dash().manualGear).toBe(0);
  key('Digit1');
  expect(game.drive.car.manual?.gear).toBe(0);
  key('ShiftLeft');
  key('KeyR');
  run(.1);
  expect(dash().rear).toBeTruthy();
  key('KeyN');
  key('KeyK');
  key('KeyH');
  key('ArrowUp');
  run(.3);
  release('ShiftLeft');
  run(1.4);
  expect(game.drive.car.speed).toBeGreaterThan(1);
  expect(dash().manualGear).toBe(1);
  expect(dash().rear).toBeNull();
  key('ShiftRight');
  key('Digit2');
  run(.1);
  expect(dash().manualGear).toBe(2);
  key('KeyR');
  expect(game.drive.car.reverse).toBe(false);
  key('KeyJ');
  expect(game.drive.car.manual?.gear).toBe(1);
});

it('uses fresh webcam angles only in the cockpit and gives manual looks priority', async () => {
  const { game, camera, start } = await setup(true);
  start('exam');
  menu.change({ observation: 'webcam' });
  const webcam = game['looking'].webcam;
  webcam.state = 'on';
  const at = performance.now() / 1000;
  webcam.onSample({ at, yaw: 18, pitch: 8, confidence: 1, faces: 1 });
  expect(game['eyes']).toMatchObject({ head: { right: expect.any(Number) }, look: 0, mirror: false });
  expect(game.drive.observer.at(game.drive.exam.time).gaze).toBe('forward');
  camera.inside = false;
  expect(game['eyes']).not.toHaveProperty('head');
  camera.inside = true;
  menu.change({ headView: 'off' });
  expect(game['eyes']).not.toHaveProperty('head');
  menu.change({ headView: 'on' });
  const now = game.drive.exam.time;
  game.drive.observer.add({ at: now, gaze: 'leftShoulder', confidence: 1, source: 'keyboard' }, now);
  expect(game['eyes']).toMatchObject({ look: -1 });
  game.drive.observer.add({ at: now, gaze: 'forward', confidence: 1, source: 'keyboard' }, now);
  webcam.onSample({ at: at + 0.1, yaw: 18, pitch: 8, confidence: 0.1, faces: 1 });
  expect(game['eyes']).toMatchObject({ head: undefined, look: 0, mirror: false });
});
