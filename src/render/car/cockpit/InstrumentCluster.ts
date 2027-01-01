import { displayedKmh } from '../../../core/car/speed';
import { gearLabel } from '../../../core/car/powertrain';
import { isSpeeding } from '../../../core/exam/checks/speed';
import { LIVE } from '../../conditions';
import { plate } from '../../geometry';
import { FONT, type DashInfo } from './info';
import { Screen } from './Screen';
import { drawArrow, drawWarning, type Warning } from './WarningLights';

const WIDTH = 1000, HEIGHT = 348;
export const CLUSTER = { w: 0.302, h: 0.302 * HEIGHT / WIDTH };
const LAMPS: Warning[] = ['handbrake', 'abs', 'lights', 'mainBeam', 'wipers'];
const GEARS = [0, 5, 10, 16, 23, 45];
const BAR = '#cfd9df';

/** A single instrument ribbon. The physical shroud and support are built with the dashboard. */
export class InstrumentCluster {
  private readonly screen = new Screen(WIDTH, HEIGHT, plate(CLUSTER.w, CLUSTER.h, 0.01), 1);
  readonly group = this.screen.mesh;
  private shown = '';
  private rpm = 850;

  update(dt: number, d: DashInfo) {
    const v = Math.abs(d.speed), speed = displayedKmh(d.speed);
    const gear = Math.min(5, 1 + GEARS.slice(1, 5).filter((threshold) => v >= threshold).length);
    const fraction = (v - GEARS[gear - 1]) / (GEARS[gear] - GEARS[gear - 1]);
    if (d.motion) this.rpm = d.motion.rpm;
    else this.rpm += (850 + fraction * 2600 + d.throttle * 650 - this.rpm) * Math.min(dt * 8, 1);
    const power = d.entry?.power ?? 1;
    const bars = Math.round(d.entry ? 5 * power + 27 * d.entry.sweep : this.rpm / 200);
    const mode = d.manualGear !== undefined ? gearLabel(d.manualGear) : d.reverse ? 'R' : d.handbrake && v < 0.2 ? 'P' : v < 0.2 ? 'D' : 'D' + (d.motion?.gear ?? gear);
    const over = d.help && isSpeeding(v, d.limit);
    const lamps = LAMPS.map((key) => d.entry?.check || !!d[key]);
    this.screen.brightness = (0.95 - LIVE.lamps.value * 0.45) * power;
    const key = [speed, mode, d.limit, over, d.signal * Number(d.blink), bars, ...lamps].join('/');
    if (this.shown === key) return;
    this.shown = key;
    const c = this.screen.context;
    const text = (value: string, x: number, y: number, px: number, color = '#f5fbff', weight = 600) => {
      c.font = weight + ' ' + px + 'px ' + FONT;
      c.fillStyle = color;
      c.fillText(value, x, y);
    };
    const gradient = c.createLinearGradient(0, 0, 0, HEIGHT);
    gradient.addColorStop(0, '#142932');
    gradient.addColorStop(0.65, '#061117');
    gradient.addColorStop(1, '#04090e');
    c.fillStyle = gradient;
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    // Flank the speed with a round limit sign and the current gear.
    c.beginPath();
    c.arc(211, 171, 60, 0, Math.PI * 2);
    c.fillStyle = '#ffffff';
    c.fill();
    c.strokeStyle = '#f34540';
    c.lineWidth = 14;
    c.stroke();
    text(String(d.limit), 211, 173, 71, '#11171d', 800);
    text(String(speed), 500, 142, 171, over ? '#ff674f' : '#f5fbff');
    text('km/h', 500, 235, 36, '#b8cbd3', 500);
    text(mode, 789, 169, 97, BAR);
    for (const s of [-1, 1] as const) {
      c.save();
      c.translate(500 + s * 165, 153);
      c.scale(1.7, 1.7);
      drawArrow(c, 0, 0, s, d.blink && d.signal === s);
      c.restore();
    }
    for (let i = 0; i < 32; i++) {
      c.fillStyle = i < bars ? BAR : i > 27 ? '#894241' : '#304650';
      c.fillRect(106 + i * 25, 318, 19, 9);
    }
    LAMPS.forEach((lamp, i) => drawWarning(c, lamp, 340 + i * 80, 284, 58, lamps[i]));
    this.screen.show();
  }
}
