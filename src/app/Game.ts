import { engineSound, quiet, rainSound, speak, startSound, warn } from '../audio';
import { entryAt } from '../core/entry';
import { EXAM_JUNCTIONS, MAX_MINOR, routeAhead, type Mode, type Plan } from '../core/exam';
import type { CarLights, DashInfo } from '../render/car';
import { exitsByLane, turnsOfLane, type Town } from '../core/town';
import type { OnStep, View } from '../render/View';
import { Controls, type Action } from './Controls';
import { $ } from './dom';
import { Drive } from './Drive';
import { Hud } from './Hud';
import { Report } from './report';
import { connectSettings, type Settings } from './settings';

/** What the navigation shows about the lanes, from left to right */
const lanesOf = ({ link, exit }: Plan) =>
  exitsByLane(link).map((exits, lane) => ({ turns: turnsOfLane(link, lane), fits: exits.includes(exit) })).reverse();

type Screen = 'menu' | 'entry' | 'drive' | 'pause' | 'report';

/** Connects everything: screens, keys, the drive, the picture and the sound. */
export class Game {
  screen: Screen = 'menu';
  drive: Drive;
  private readonly hud = new Hud(warn);
  private readonly report = new Report();
  private readonly controls = new Controls(() => this.screen === 'drive', (action) => this.act(action));
  private entryTime = 0;
  private pausedFrom: 'entry' | 'drive' = 'drive';
  private last = performance.now() / 1000;

  private readonly settings: Settings;
  /** Hints, notes about faults, directions on the screen and the map. The real test has none of them. */
  private help = true;

  constructor(private readonly view: View, private readonly town: Town) {
    this.drive = new Drive('free', undefined, town);
    for (const credit of document.querySelectorAll('.credit')) credit.toggleAttribute('hidden', !town.credit);
    $('rule').textContent = `Drive through ${EXAM_JUNCTIONS} junctions and pull over safely on the right. One serious fault or more than ${MAX_MINOR} minor faults ends the test. In the real test, there are no hints and no map, and you see your faults only at the end.`;
    this.connectButtons();
    let start: string | undefined;
    this.settings = connectSettings(town, (s) => {
      start ??= s.place + s.street;
      if (s.place + s.street !== start) return location.reload();
      view.setConditions(s);
      view.setQuality(s.quality);
      view.setMirrorView(s.mirrorView);
    });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return;
      if (e.code === 'Escape') this.togglePause();
      if (this.screen === 'entry' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        this.beginDriving();
      }
    });
    addEventListener('blur', () => {
      if (this.screen === 'drive' || this.screen === 'entry') this.togglePause();
    });
  }

  /** Shows the menu when the graphics card is ready. */
  async open(onStep: OnStep = () => {}) {
    const { car, traffic, pedestrians } = this.drive;
    const info = this.dashInfo({ braking: false, signal: 0, blink: false, head: false });
    await this.view.prepare(car, info, { cars: traffic.cars, people: pedestrians.people }, onStep);
    this.show('menu');
    this.view.onFrame((seconds) => this.frame(seconds));
  }

  private connectButtons() {
    $('startExam').onclick = () => this.start('exam', false);
    $('startPractice').onclick = () => this.start('exam', true);
    $('startFree').onclick = () => this.start('free', true);
    $('skipEntry').onclick = () => this.beginDriving();
    $('resume').onclick = () => this.show(this.pausedFrom);
    $('end').onclick = () => {
      if (this.pausedFrom === 'entry') this.show('menu');
      else this.finish();
    };
    $('again').onclick = () => this.start(this.drive.mode, this.help);
    $('toMenu').onclick = () => {
      this.drive = new Drive('free', undefined, this.town);
      this.show('menu');
    };
  }

  private show(screen: Screen) {
    this.screen = screen;
    document.body.dataset.screen = screen;
    const entering = screen === 'entry' || (screen === 'pause' && this.pausedFrom === 'entry');
    document.body.toggleAttribute('data-entering', entering);
    if (!entering) $('view').style.removeProperty('opacity');
    if (screen === 'pause') $('end').textContent = entering ? 'Back to menu' : 'End the drive';
    this.controls.release();
    if (screen !== 'report') this.report.close();
    if (screen === 'drive') return;
    engineSound(0, 0, false);
    rainSound(false);
    quiet();
  }

  private start(mode: Mode, help: boolean) {
    startSound();
    this.help = help;
    this.drive = new Drive(mode, this.settings, this.town);
    this.view.camera.reset();
    this.view.camera.inside = true;
    document.body.dataset.camera = 'inside';
    this.hud.reset(help, this.settings.english === 'on');
    this.entryTime = 0;
    this.show('entry');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.beginDriving();
  }

  private beginDriving() {
    if (this.screen !== 'entry') return;
    this.show('drive');
    this.hud.update(0, this.drive, this.drive.driver(this.controls), this.settings.hints === 'on');
  }

  private finish() {
    this.drive.exam.endDrive();
    // The map needs the size of the visible page.
    this.show('report');
    this.report.show(this.drive.exam);
  }

  private togglePause() {
    if (this.screen === 'drive' || this.screen === 'entry') {
      this.pausedFrom = this.screen;
      this.show('pause');
    } else if (this.screen === 'pause') this.show(this.pausedFrom);
  }

  private act(action: Action) {
    const { drive, view } = this;
    if (action === 'signalLeft') drive.indicator.toggle(-1);
    if (action === 'signalRight') drive.indicator.toggle(1);
    if (action === 'reverse') drive.toggleReverse();
    if (action === 'handbrake') drive.toggleHandbrake();
    // An examiner sits in the car: there is no view from outside.
    if (action === 'camera' && this.help) {
      view.camera.inside = !view.camera.inside;
      document.body.dataset.camera = view.camera.inside ? 'inside' : 'outside';
    }
    if (action === 'lights') drive.lights = !drive.lights;
    if (action === 'wipers') drive.wipers = !drive.wipers;
    if (action === 'repeat') {
      speak(drive.exam.lastSpeech);
      this.hud.repeat();
    }
  }

  private frame(seconds: number) {
    const dt = Math.min(0.1, Math.max(0, seconds - this.last));
    this.last = seconds;
    if (this.screen === 'entry') {
      this.entryTime += dt;
      const shot = entryAt(this.entryTime);
      $('view').style.opacity = String(1 - shot.fade);
      engineSound(0, shot.sweep, shot.running);
      rainSound(this.settings.weather === 'rain');
      if (shot.finished) this.beginDriving();
    } else if (this.screen === 'drive') this.advance(dt);
    if (this.screen === 'menu') this.drive.moveOthers(dt, seconds, null);
    this.draw(dt, seconds);
  }

  private advance(dt: number) {
    const { drive, controls } = this;
    const pedals = controls.pedals;
    drive.update(dt, pedals, controls);
    this.hud.update(dt, drive, drive.driver(controls), this.settings.hints === 'on');
    for (const text of drive.exam.speech.splice(0)) speak(text);
    engineSound(drive.car.speed, pedals.throttle, true);
    rainSound(this.settings.weather === 'rain');
    if (drive.exam.finished) this.finish();
  }

  private draw(dt: number, seconds: number) {
    const { shown: car, behind, indicator, traffic, pedestrians } = this.drive;
    const others = { cars: traffic.cars, people: pedestrians.people, behind: this.screen === 'menu' ? 0 : behind };
    if (this.screen === 'menu') return this.view.drawMenu(dt, seconds, others);
    // In a pause, the picture stands still.
    const moved = this.screen === 'drive' || this.screen === 'entry' ? dt : 0;
    const lights = { braking: this.controls.pedals.brake > 0, signal: indicator.side, blink: indicator.lit, head: this.drive.lights };
    const info = this.dashInfo(lights);
    if (this.screen === 'entry' || (this.screen === 'pause' && this.pausedFrom === 'entry')) {
      info.entry = entryAt(this.entryTime);
    }
    this.view.drawDrive(moved, car, this.controls, lights, info, others);
  }

  /** What the displays in the car show. */
  private dashInfo({ signal, blink, head }: CarLights): DashInfo {
    const { car, exam, town, wipers } = this.drive;
    const { plan } = exam;
    const { daytime, weather } = this.settings;
    return {
      town, help: this.help,
      route: this.help ? routeAhead(town.network, car, plan) : [],
      signal, blink, wipers,
      handbrake: !!car.handbrake,
      lights: head,
      abs: car.abs !== undefined,
      x: car.x, z: car.z, heading: car.heading, speed: car.speed, reverse: car.reverse,
      throttle: this.controls.pedals.throttle,
      limit: town.network.limitAt(car),
      next: this.help && plan?.announced ? { turn: plan.turn, metres: exam.metresToPlan(car) ?? 0, lanes: lanesOf(plan) } : null,
      daytime, weather,
      time: exam.time,
    };
  }
}
