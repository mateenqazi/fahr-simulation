import { engineSound, quiet, rainSound, speak, startSound, warn } from '../audio';
import { EXAM_JUNCTIONS, MAX_MINOR, routeAhead, type Mode, type Plan } from '../core/exam';
import type { CarLights, DashInfo } from '../render/car';
import { exitsByLane, turnsOfLane, type Town } from '../core/town';
import type { View } from '../render/View';
import { Controls, type Action } from './Controls';
import { $ } from './dom';
import { Drive } from './Drive';
import { Hud } from './Hud';
import { Report } from './report';
import { connectSettings, type Settings } from './settings';

/** What the navigation shows about the lanes, from left to right */
const lanesOf = ({ link, exit }: Plan) =>
  exitsByLane(link).map((exits, lane) => ({ turns: turnsOfLane(link, lane), fits: exits.includes(exit) })).reverse();

type Screen = 'menu' | 'drive' | 'pause' | 'report';

/** Connects everything: screens, keys, the drive, the picture and the sound. */
export class Game {
  screen: Screen = 'menu';
  drive: Drive;
  private readonly hud = new Hud(warn);
  private readonly report = new Report();
  private readonly controls = new Controls(() => this.screen === 'drive', (action) => this.act(action));
  private last = performance.now() / 1000;

  private readonly settings: Settings;

  constructor(private readonly view: View, private readonly town: Town) {
    this.drive = new Drive('free', undefined, town);
    for (const credit of document.querySelectorAll('.credit')) credit.toggleAttribute('hidden', !town.credit);
    $('rule').textContent = `Drive through ${EXAM_JUNCTIONS} junctions and pull over safely on the right. One serious fault or more than ${MAX_MINOR} minor faults ends the exam.`;
    this.connectButtons();
    let place: string | undefined;
    this.settings = connectSettings((s) => {
      place ??= s.place;
      if (s.place !== place) return location.reload();
      view.setConditions(s);
      view.setQuality(s.quality);
      view.setMirrorView(s.mirrorView);
    });
    addEventListener('keydown', (e) => e.code === 'Escape' && this.togglePause());
    addEventListener('blur', () => this.screen === 'drive' && this.show('pause'));
  }

  /** Shows the menu when the graphics card is ready. */
  async open() {
    const { car, traffic, pedestrians } = this.drive;
    const info = this.dashInfo({ braking: false, signal: 0, blink: false, head: false });
    await this.view.prepare(car, info, { cars: traffic.cars, people: pedestrians.people });
    this.show('menu');
    this.view.onFrame((seconds) => this.frame(seconds));
  }

  private connectButtons() {
    $('startExam').onclick = () => this.start('exam');
    $('startFree').onclick = () => this.start('free');
    $('resume').onclick = () => this.show('drive');
    $('end').onclick = () => this.finish();
    $('again').onclick = () => this.start(this.drive.mode);
    $('toMenu').onclick = () => {
      this.drive = new Drive('free', undefined, this.town);
      this.show('menu');
    };
  }

  private show(screen: Screen) {
    this.screen = screen;
    document.body.dataset.screen = screen;
    this.controls.release();
    if (screen !== 'report') this.report.close();
    if (screen === 'drive') return;
    engineSound(0, 0, false);
    rainSound(false);
    quiet();
  }

  private start(mode: Mode) {
    startSound();
    this.drive = new Drive(mode, this.settings, this.town);
    this.view.camera.reset();
    this.hud.reset();
    this.show('drive');
  }

  private finish() {
    this.drive.exam.endDrive();
    // The map needs the size of the visible page.
    this.show('report');
    this.report.show(this.drive.exam);
  }

  private togglePause() {
    if (this.screen === 'drive') this.show('pause');
    else if (this.screen === 'pause') this.show('drive');
  }

  private act(action: Action) {
    const { drive, view } = this;
    if (action === 'signalLeft') drive.indicator.toggle(-1);
    if (action === 'signalRight') drive.indicator.toggle(1);
    if (action === 'reverse') drive.toggleReverse();
    if (action === 'handbrake') drive.toggleHandbrake();
    if (action === 'camera') {
      view.camera.inside = !view.camera.inside;
      document.body.dataset.camera = view.camera.inside ? 'inside' : 'outside';
    }
    if (action === 'lights') drive.lights = !drive.lights;
    if (action === 'wipers') drive.wipers = !drive.wipers;
    if (action === 'repeat') speak(drive.exam.lastSpeech);
  }

  private frame(seconds: number) {
    const dt = Math.min(0.1, Math.max(0, seconds - this.last));
    this.last = seconds;
    if (this.screen === 'drive') this.advance(dt);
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
    const { car, indicator, traffic, pedestrians } = this.drive;
    const others = { cars: traffic.cars, people: pedestrians.people };
    if (this.screen === 'menu') return this.view.drawMenu(dt, seconds, others);
    // In a pause, the picture stands still.
    const moved = this.screen === 'drive' ? dt : 0;
    const lights = { braking: this.controls.pedals.brake > 0, signal: indicator.side, blink: indicator.lit, head: this.drive.lights };
    this.view.drawDrive(moved, car, this.controls, lights, this.dashInfo(lights), others);
    this.hud.placeOnWheel(this.view.camera.hubOnScreen(car));
  }

  /** What the displays in the car show. */
  private dashInfo({ signal, blink, head }: CarLights): DashInfo {
    const { car, exam, town, wipers } = this.drive;
    const { plan } = exam;
    const { daytime, weather } = this.settings;
    return {
      town,
      route: routeAhead(town.network, car, plan),
      signal, blink, wipers,
      handbrake: !!car.handbrake,
      lights: head,
      abs: car.abs !== undefined,
      x: car.x, z: car.z, heading: car.heading, speed: car.speed, reverse: car.reverse,
      throttle: this.controls.pedals.throttle,
      limit: town.network.limitAt(car),
      next: plan?.announced ? { turn: plan.turn, metres: exam.metresToPlan(car) ?? 0, lanes: lanesOf(plan) } : null,
      daytime, weather,
      time: exam.time,
    };
  }
}
