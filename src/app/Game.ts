import { engineSound, quiet, speak, startSound, warn } from '../audio';
import { MAX_MINOR, type Mode } from '../core/exam';
import { View } from '../render/View';
import { Controls, type Action } from './Controls';
import { $ } from './dom';
import { Drive } from './Drive';
import { Hud } from './Hud';
import { fillReport } from './report';

type Screen = 'menu' | 'drive' | 'pause' | 'report';

/** Connects everything: screens, keys, the drive, the picture and the sound. */
export class Game {
  screen: Screen = 'menu';
  drive = new Drive('free');
  private readonly view = new View($<HTMLCanvasElement>('view'));
  private readonly hud = new Hud(warn);
  private readonly controls = new Controls(() => this.screen === 'drive', (action) => this.act(action));
  private last = performance.now() / 1000;

  constructor() {
    $('rule').textContent = `You pass with no serious fault and at most ${MAX_MINOR} small ones.`;
    this.connectButtons();
    addEventListener('keydown', (e) => e.code === 'Escape' && this.togglePause());
    addEventListener('blur', () => this.screen === 'drive' && this.show('pause'));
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
      this.drive = new Drive('free');
      this.show('menu');
    };
  }

  private show(screen: Screen) {
    this.screen = screen;
    document.body.dataset.screen = screen;
    this.controls.release();
    if (screen === 'drive') return;
    engineSound(0, 0, false);
    quiet();
  }

  private start(mode: Mode) {
    startSound();
    this.drive = new Drive(mode);
    this.view.camera.reset();
    this.hud.reset();
    this.show('drive');
  }

  private finish() {
    fillReport(this.drive.exam);
    this.show('report');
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
    if (action === 'camera') view.camera.inside = !view.camera.inside;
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
    drive.update(dt, pedals, controls.look);
    this.hud.update(dt, drive);
    for (const text of drive.exam.speech.splice(0)) speak(text);
    engineSound(drive.car.speed, pedals.throttle, true);
    if (drive.exam.finished) this.finish();
  }

  private draw(dt: number, seconds: number) {
    const { car, exam, indicator, traffic, pedestrians } = this.drive;
    const others = { cars: traffic.cars, people: pedestrians.people };
    if (this.screen === 'menu') return this.view.drawMenu(seconds, others);
    this.view.drawDrive(dt, exam.time, car, this.controls.look, {
      braking: this.controls.pedals.brake > 0,
      signal: indicator.side,
      blink: indicator.lit,
    }, others);
  }
}
