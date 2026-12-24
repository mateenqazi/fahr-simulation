import * as THREE from 'three';
import './style.css';
import { stepCar, type CarState, type Pedals } from './car';
import { buildCar, EYE } from './carView';
import { Exam, EXAM_JUNCTIONS, MAX_MINOR, START, type Mode } from './exam';
import { buildTown } from './scene';
import { engineSound, quiet, speak, startSound, tick, warn } from './sound';
import { limitAt } from './town';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 600);
camera.rotation.order = 'YXZ';
const town = buildTown();
const carView = buildCar();
town.scene.add(carView.group);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  // In a narrow window, look wider so that the mirror stays in view.
  const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(38)) / camera.aspect);
  camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(wide), 62, 90);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

type Screen = 'menu' | 'drive' | 'pause' | 'report';
let screen: Screen = 'menu';
let exam = new Exam('free');
let car: CarState = { ...START };
let signal: -1 | 0 | 1 = 0;
let signalUsed = false;
let blinkTime = 0;
let blinkOn = false;
let inside = true;
let yaw = 0;
let shownFaults = 0;
let toastTimer = 0;
const chase = new THREE.Vector3();
const keys = new Set<string>();

function show(next: Screen) {
  screen = next;
  document.body.dataset.screen = next;
  keys.clear();
  if (next !== 'drive') {
    engineSound(0, 0, false);
    quiet();
  }
}

function start(mode: Mode) {
  startSound();
  exam = new Exam(mode);
  car = { ...START };
  signal = 0;
  signalUsed = false;
  yaw = 0;
  shownFaults = 0;
  chase.set(0, 0, 0);
  $('toast').classList.remove('on');
  show('drive');
}

function report() {
  const list = $('faults');
  list.replaceChildren();
  const exammed = exam.mode === 'exam';
  $('verdict').textContent = !exammed ? 'Drive finished' : exam.failed ? 'Nicht bestanden' : 'Bestanden';
  $('verdict').className = exammed ? (exam.failed ? 'bad' : 'good') : '';
  $('verdictEn').textContent = !exammed ? '' : exam.failed ? 'Not passed' : 'Passed. Well done!';
  const minutes = Math.floor(exam.time / 60);
  const seconds = String(Math.floor(exam.time % 60)).padStart(2, '0');
  $('summary').textContent =
    `${exam.passed} junctions · ${minutes}:${seconds} min · ${exam.faults.length} ${exam.faults.length === 1 ? 'fault' : 'faults'}`;
  const groups = new Map<string, { de: string; en: string; serious: boolean; count: number }>();
  for (const f of exam.faults) {
    const g = groups.get(f.id);
    if (g) g.count++;
    else groups.set(f.id, { ...f, count: 1 });
  }
  if (!groups.size) list.append(Object.assign(document.createElement('li'), { textContent: 'No faults.' }));
  for (const g of [...groups.values()].sort((a, b) => Number(b.serious) - Number(a.serious))) {
    const li = document.createElement('li');
    if (g.serious) li.className = 'serious';
    const de = Object.assign(document.createElement('b'), { textContent: g.de + (g.count > 1 ? ` (${g.count}×)` : '') });
    const en = Object.assign(document.createElement('span'), { textContent: g.en });
    li.append(de, en);
    list.append(li);
  }
  show('report');
}

const DRIVE_KEYS = /^(Arrow|Space|Key[WASDQEZXRCI]$)/;
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (screen === 'drive') show('pause');
    else if (screen === 'pause') show('drive');
    return;
  }
  if (screen !== 'drive' || e.metaKey || e.ctrlKey || !DRIVE_KEYS.test(e.code)) return;
  e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyQ' || e.code === 'KeyE') {
    const side = e.code === 'KeyQ' ? -1 : 1;
    signal = signal === side ? 0 : side;
    signalUsed = false;
    blinkTime = 0;
  }
  if (e.code === 'KeyR' && Math.abs(car.speed) < 0.3) car.reverse = !car.reverse;
  if (e.code === 'KeyC') inside = !inside;
  if (e.code === 'KeyI') speak(exam.lastSpeech);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => screen === 'drive' && show('pause'));

$('startExam').onclick = () => start('exam');
$('startFree').onclick = () => start('free');
$('resume').onclick = () => show('drive');
$('end').onclick = report;
$('again').onclick = () => start(exam.mode);
$('toMenu').onclick = () => show('menu');

const down = (...codes: string[]) => codes.some((c) => keys.has(c));

function pedals(): Pedals {
  return {
    throttle: down('ArrowUp', 'KeyW') ? 1 : 0,
    brake: down('Space') ? 1 : down('ArrowDown', 'KeyS') ? 0.6 : 0,
    steer: Number(down('ArrowRight', 'KeyD')) - Number(down('ArrowLeft', 'KeyA')),
  };
}

const lookSide = () => (Number(down('KeyX')) - Number(down('KeyZ'))) as -1 | 0 | 1;

function step(dt: number) {
  const p = pedals();
  if (stepCar(car, p, dt)) exam.crash();
  exam.update(dt, car, { signal, look: lookSide() });

  // The indicator stops by itself when the steering wheel comes back.
  if (signal && car.steer * signal > 0.2) signalUsed = true;
  if (signalUsed && Math.abs(car.steer) < 0.05) {
    signal = 0;
    signalUsed = false;
  }
  blinkTime += dt;
  const on = !!signal && blinkTime % 0.7 < 0.35;
  if (signal && on !== blinkOn) tick(on);
  blinkOn = on;
}

const ARROWS = { straight: '↑', right: '↱', left: '↰' };
function hud(dt: number) {
  const kmh = Math.round(Math.abs(car.speed) * 3.6);
  const limit = limitAt(car.x, car.z);
  $('speed').textContent = String(kmh);
  $('speed').classList.toggle('over', kmh > limit + 4);
  $('limit').textContent = String(limit);
  $('gear').textContent = car.reverse ? 'R' : 'D';
  $('left').classList.toggle('on', blinkOn && signal < 0);
  $('right').classList.toggle('on', blinkOn && signal > 0);
  $('sayDe').textContent = exam.lastSpeech.de;
  $('sayEn').textContent = exam.lastSpeech.en;
  $('arrow').textContent = exam.plan?.announced ? ARROWS[exam.plan.turn] : '';
  $('progress').textContent = exam.mode === 'exam' ? `Junction ${Math.min(exam.passed + 1, EXAM_JUNCTIONS)} of ${EXAM_JUNCTIONS}` : 'Free drive';

  for (const text of exam.speech.splice(0)) speak(text);
  if (exam.faults.length > shownFaults) {
    const f = exam.faults[exam.faults.length - 1];
    shownFaults = exam.faults.length;
    $('toastDe').textContent = f.de;
    $('toastEn').textContent = f.en;
    $('toast').classList.toggle('serious', f.serious);
    $('toast').classList.add('on');
    toastTimer = 4;
    warn();
  }
  toastTimer -= dt;
  if (toastTimer <= 0) $('toast').classList.remove('on');
}

function placeCamera(dt: number) {
  if (screen === 'menu') {
    const t = performance.now() / 14000;
    camera.position.set(150 + Math.sin(t) * 95, 38, 150 + Math.cos(t) * 95);
    camera.lookAt(150, 4, 150);
    return;
  }
  yaw += (-lookSide() * 1.75 - yaw) * Math.min(1, dt * 9);
  if (inside) {
    // Lean a little towards the side window when looking over the shoulder.
    const eye = EYE.clone();
    eye.x -= yaw * 0.05;
    camera.position.copy(eye.applyEuler(carView.group.rotation).add(carView.group.position));
    camera.rotation.set(-0.06, -car.heading + yaw, 0);
    return;
  }
  const back = car.heading - yaw;
  const want = new THREE.Vector3(car.x - Math.sin(back) * 7.5, 3.2, car.z + Math.cos(back) * 7.5);
  if (chase.lengthSq() === 0) chase.copy(want);
  chase.lerp(want, Math.min(1, dt * 6));
  camera.position.copy(chase);
  camera.lookAt(car.x, 1.2, car.z);
}

const STEP = 1 / 120;
let rest = 0;
let last = performance.now();
let frame = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (screen === 'drive') {
    rest += dt;
    while (rest >= STEP && !exam.finished) {
      step(STEP);
      rest -= STEP;
    }
    hud(dt);
    const p = pedals();
    engineSound(car.speed, p.throttle, true);
    if (exam.finished) report();
  }
  const outside = screen === 'menu' || !inside;
  carView.update(car, !outside, down('ArrowDown', 'KeyS', 'Space'), signal, blinkOn);
  placeCamera(dt);
  town.update(screen === 'menu' ? now / 1000 : exam.time, camera.position.x, camera.position.z);
  if (!outside && frame++ % 2 === 0) carView.renderMirror(renderer, town.scene);
  renderer.render(town.scene, camera);
});

$('rule').textContent = `You pass with no serious fault and at most ${MAX_MINOR} small ones.`;
show('menu');
if (import.meta.env.DEV) Object.assign(window, { sim: { state: () => ({ screen, car, exam, signal }), renderer } });
