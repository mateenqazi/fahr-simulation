import { isSpeeding } from '../../../core/exam/checks/speed';
import * as THREE from 'three/webgpu';
import { plate } from '../../geometry';
import { AnalogGauge } from './AnalogGauge';
import { clockOf, degreesOf, FONT, type DashInfo } from './info';
import { Screen } from './Screen';
import { drawArrow, drawWarning, type Warning } from './WarningLights';

/** The picture in pixels and the panel in metres */
const WIDTH = 1200;
const HEIGHT = 460;
export const CLUSTER = { w: 0.305, h: (0.305 * HEIGHT) / WIDTH };
const METRE = WIDTH / CLUSTER.w;

const DIAL = { x: 236, y: 252, r: 188 };
const MIDDLE = WIDTH / 2;
const LAMPS: Warning[] = ['handbrake', 'abs', 'lights', 'wipers'];

/** Speeds in m/s at which the gears change */
const GEARS = [0, 5, 10, 16, 23, 100];
const gearOf = (v: number) => GEARS.findIndex((top, n) => n > 0 && v < top);

function engineSpeed(v: number, throttle: number) {
  const gear = gearOf(v);
  const share = (v - GEARS[gear - 1]) / (Math.min(GEARS[gear], 45) - GEARS[gear - 1]);
  return 850 + share * 2600 + throttle * 650;
}

/** Two round instruments; between them speed, limit, gear and warning lamps. */
export class InstrumentCluster {
  readonly group = new THREE.Group();
  private readonly rpm = new AnalogGauge({ marks: [0, 1, 2, 3, 4, 5, 6, 7], steps: 4, unit: '1/min × 1000', redFrom: 6 }, DIAL.r / METRE, 7);
  private readonly speed = new AnalogGauge({ marks: [0, 20, 40, 60, 80, 100, 120, 140, 160], steps: 4, unit: 'km/h' }, DIAL.r / METRE, 16);
  /** Only what changes; the scales below it are drawn once. */
  private readonly texts: Screen;
  private shown = '';

  constructor() {
    const back = new Screen(WIDTH, HEIGHT, plate(CLUSTER.w, CLUSTER.h, 0.012), 1);
    const c = back.context;
    c.fillStyle = '#050608';
    c.fillRect(0, 0, WIDTH, HEIGHT);
    this.rpm.draw(c, DIAL.x, DIAL.y, DIAL.r);
    this.speed.draw(c, WIDTH - DIAL.x, DIAL.y, DIAL.r);
    back.show();
    this.texts = new Screen(WIDTH, HEIGHT, plate(CLUSTER.w, CLUSTER.h, 0.012), 1.1, true);
    this.texts.mesh.position.z = 0.0004;
    this.texts.mesh.renderOrder = 1;
    const at = (x: number, y: number) => new THREE.Vector3((x - WIDTH / 2) / METRE, (HEIGHT / 2 - y) / METRE, 0.0008);
    this.rpm.needle.position.copy(at(DIAL.x, DIAL.y));
    this.speed.needle.position.copy(at(WIDTH - DIAL.x, DIAL.y));
    const glass = new THREE.Mesh(plate(CLUSTER.w, CLUSTER.h, 0.012), new THREE.MeshStandardMaterial({ color: '#000000', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.08, depthWrite: false }));
    glass.position.z = 0.006;
    glass.renderOrder = 2;
    this.group.add(back.mesh, this.texts.mesh, this.rpm.needle, this.speed.needle, glass);
  }

  update(dt: number, d: DashInfo) {
    const v = Math.abs(d.speed);
    this.rpm.update(dt, engineSpeed(v, d.throttle) / 1000);
    this.speed.update(dt, v * 3.6);

    const gear = d.reverse ? 'R' : d.handbrake && v < 0.2 ? 'P' : v < 0.2 ? 'D' : `D${gearOf(v)}`;
    const now = {
      kmh: Math.round(v * 3.6), over: isSpeeding(v, d.limit), gear, limit: d.limit, clock: clockOf(d), degrees: degreesOf(d),
      left: d.blink && d.signal < 0, right: d.blink && d.signal > 0,
      lamps: LAMPS.map((name) => d[name]),
    };
    // Drawing texts costs time; most pictures do not need it.
    const key = JSON.stringify(now);
    if (key === this.shown) return;
    this.shown = key;
    this.drawTexts(now);
  }

  private drawTexts(now: { kmh: number; over: boolean; gear: string; limit: number; clock: string; degrees: string; left: boolean; right: boolean; lamps: boolean[] }) {
    const { context: c } = this.texts;
    const text = (what: string, x: number, y: number, size: number, color: string, weight = 600) => {
      c.font = `${weight} ${size}px ${FONT}`;
      c.fillStyle = color;
      c.fillText(what, x, y);
    };
    c.clearRect(0, 0, WIDTH, HEIGHT);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    drawArrow(c, MIDDLE - 148, 44, -1, now.left);
    drawArrow(c, MIDDLE + 148, 44, 1, now.right);
    text(now.clock, MIDDLE - 46, 45, 34, '#e8eef2');
    text(now.degrees, MIDDLE + 58, 46, 27, '#9fb0bd', 500);

    text(String(now.kmh), MIDDLE - 14, 162, 142, now.over ? '#ff5a4a' : '#ffffff', 600);
    text('km/h', MIDDLE - 14, 248, 27, '#93a2ae', 500);
    // The speed limit
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#d0202a';
    c.lineWidth = 9;
    c.beginPath();
    c.arc(MIDDLE + 128, 232, 32, 0, 7);
    c.fill();
    c.stroke();
    text(String(now.limit), MIDDLE + 128, 234, 34, '#111111', 700);

    text(now.gear, MIDDLE - 14, 308, 50, '#4fd2ff');
    ['P', 'R', 'N', 'D'].forEach((letter, n) => text(letter, MIDDLE - 84 + n * 56, 365, 29, letter === now.gear[0] ? '#ffffff' : '#4a555e', 700));
    LAMPS.forEach((name, n) => drawWarning(c, name, MIDDLE - 105 + n * 70, 420, 44, now.lamps[n]));
    this.texts.show();
  }
}
