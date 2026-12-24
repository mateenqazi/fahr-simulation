import * as THREE from 'three/webgpu';
import type { Town } from '../../core/town';
import type { Daytime, Weather } from '../../core/conditions';

/** Everything that the displays of the car show. */
export interface DashInfo {
  /** For the map */
  town: Town;
  x: number;
  z: number;
  heading: number;
  /** m/s */
  speed: number;
  throttle: number;
  limit: number;
  reverse: boolean;
  braking: boolean;
  /** -1 left, 0 none, 1 right */
  signal: number;
  blink: boolean;
  /** The next direction of the examiner */
  next: { turn: 'straight' | 'left' | 'right'; metres: number } | null;
  /** Is it dark or hard to see? Then the map has dark colours. */
  dark: boolean;
  /** The low beam of this car */
  lights: boolean;
  wipers: boolean;
  abs: boolean;
  daytime: Daytime;
  weather: Weather;
  /** Seconds since the start of the drive */
  time: number;
}

const GEARS = [0, 5, 10, 16, 23, 100];
const CLOCK: Record<Daytime, number> = { day: 14 * 60 + 5, evening: 19 * 60 + 40, night: 22 * 60 + 15 };
const DEGREES: Record<Daytime, number> = { day: 21, evening: 17, night: 9 };

/** A screen with its own picture. */
export function makeScreen(w: number, h: number, wide: number, bright: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color().setScalar(bright), fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, (wide * h) / w), material);
  return { mesh, context: canvas.getContext('2d')!, done: () => (texture.needsUpdate = true) };
}

const FONT = 'system-ui, sans-serif';

function dial(c: CanvasRenderingContext2D, x: number, share: number, marks: string[], big: string, unit: string, hot = 1) {
  const [from, to] = [Math.PI * 0.75, Math.PI * 2.25];
  const at = (t: number) => from + (to - from) * t;
  c.lineWidth = 9;
  c.strokeStyle = '#243342';
  c.beginPath();
  c.arc(x, 134, 100, from, to);
  c.stroke();
  c.strokeStyle = share > hot ? '#ff5a4a' : '#58b7ff';
  c.beginPath();
  c.arc(x, 134, 100, from, at(Math.min(1, share)));
  c.stroke();
  c.font = `500 17px ${FONT}`;
  c.fillStyle = '#b8c6d2';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  marks.forEach((m, k) => {
    const a = at(k / (marks.length - 1));
    c.fillText(m, x + Math.cos(a) * 76, 134 + Math.sin(a) * 76);
    c.strokeStyle = '#8295a5';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x + Math.cos(a) * 92, 134 + Math.sin(a) * 92);
    c.lineTo(x + Math.cos(a) * 106, 134 + Math.sin(a) * 106);
    c.stroke();
  });
  const a = at(Math.min(1, share));
  c.strokeStyle = '#ff6a4d';
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(x + Math.cos(a) * 46, 134 + Math.sin(a) * 46);
  c.lineTo(x + Math.cos(a) * 97, 134 + Math.sin(a) * 97);
  c.stroke();
  c.fillStyle = '#ffffff';
  c.font = `600 48px ${FONT}`;
  c.fillText(big, x, 128);
  c.font = `500 16px ${FONT}`;
  c.fillStyle = '#93a5b4';
  c.fillText(unit, x, 162);
}

function triangle(c: CanvasRenderingContext2D, x: number, y: number, side: number, lit: boolean) {
  c.fillStyle = lit ? '#37e06f' : '#1c2a26';
  c.beginPath();
  c.moveTo(x + side * 24, y);
  c.lineTo(x, y - 18);
  c.lineTo(x, y - 8);
  c.lineTo(x - side * 18, y - 8);
  c.lineTo(x - side * 18, y + 8);
  c.lineTo(x, y + 8);
  c.lineTo(x, y + 18);
  c.fill();
}

/** Speed, engine speed, gear, indicators and warning lamps. 768 x 256 */
export function drawCluster(c: CanvasRenderingContext2D, d: DashInfo) {
  const v = Math.abs(d.speed);
  const gear = GEARS.findIndex((top, n) => n > 0 && v < top);
  const share = (v - GEARS[gear - 1]) / (Math.min(GEARS[gear], 45) - GEARS[gear - 1]);
  const rpm = 850 + share * 2600 + d.throttle * 650;
  c.fillStyle = '#070b10';
  c.fillRect(0, 0, 768, 256);
  const kmh = Math.round(v * 3.6);
  dial(c, 132, rpm / 6000, ['0', '1', '2', '3', '4', '5', '6'], (rpm / 1000).toFixed(1), '1000/min', 0.75);
  dial(c, 636, (v * 3.6) / 160, ['0', '20', '40', '60', '80', '100', '120', '140', '160'], String(kmh), 'km/h', (d.limit + 4) / 160);
  triangle(c, 290, 36, -1, d.blink && d.signal < 0);
  triangle(c, 478, 36, 1, d.blink && d.signal > 0);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#ffffff';
  c.font = `600 64px ${FONT}`;
  c.fillText(d.reverse ? 'R' : `D${v < 0.2 ? '' : gear}`, 384, 104);
  // Speed limit
  c.fillStyle = '#ffffff';
  c.strokeStyle = '#d0202a';
  c.lineWidth = 7;
  c.beginPath();
  c.arc(384, 176, 28, 0, 7);
  c.fill();
  c.stroke();
  c.fillStyle = '#111111';
  c.font = `700 28px ${FONT}`;
  c.fillText(String(d.limit), 384, 178);
  c.font = `600 17px ${FONT}`;
  const lamp = (x: number, text: string, on: boolean, color: string) => {
    c.fillStyle = on ? color : '#1c262e';
    c.fillText(text, x, 232);
  };
  lamp(282, 'LICHT', d.lights, '#46d680');
  lamp(352, 'BREMSE', d.braking, '#ff5545');
  lamp(416, 'ABS', d.abs, '#ffb52e');
  lamp(486, 'WISCHER', d.wipers, '#6fb9ff');
}

/** A map that turns with the car, and the next direction. 640 x 384 */
export function drawMap(c: CanvasRenderingContext2D, d: DashInfo) {
  const { dark } = d;
  c.fillStyle = dark ? '#15202b' : '#dfe6df';
  c.fillRect(0, 0, 640, 384);
  c.save();
  c.beginPath();
  c.rect(0, 0, 640, 384);
  c.clip();
  c.translate(400, 250);
  c.scale(2.1, 2.1);
  c.rotate(-d.heading);
  c.translate(-d.x, -d.z);
  c.lineCap = 'round';
  for (const [width, color] of [[13, dark ? '#0b131b' : '#b4beb6'], [10, dark ? '#4a5a69' : '#ffffff']] as const) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const { path } of d.town.network.roads) path.points.forEach(({ x, z }, n) => (n ? c.lineTo(x, z) : c.moveTo(x, z)));
    c.stroke();
  }
  c.fillStyle = '#e2a93b';
  for (const z of d.town.crossings) c.fillRect(z.x - 3, z.z - 3, 6, 6);
  c.restore();
  c.fillStyle = '#2f8cff';
  c.strokeStyle = '#ffffff';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(400, 226);
  c.lineTo(418, 268);
  c.lineTo(400, 258);
  c.lineTo(382, 268);
  c.closePath();
  c.fill();
  c.stroke();

  c.fillStyle = 'rgba(12,22,32,.92)';
  c.fillRect(0, 0, 178, 384);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#ffffff';
  const minutes = CLOCK[d.daytime] + Math.floor(d.time / 60);
  c.font = `600 34px ${FONT}`;
  c.fillText(`${Math.floor(minutes / 60) % 24}:${String(minutes % 60).padStart(2, '0')}`, 89, 36);
  c.font = `500 21px ${FONT}`;
  c.fillStyle = '#9fb2c2';
  c.fillText(`${DEGREES[d.daytime] - (d.weather === 'clear' ? 0 : 4)} °C`, 89, 70);
  if (!d.next) return;
  c.strokeStyle = c.fillStyle = '#58b7ff';
  c.lineWidth = 15;
  c.lineJoin = 'round';
  const s = d.next.turn === 'right' ? 1 : -1;
  c.beginPath();
  c.moveTo(89, 258);
  if (d.next.turn === 'straight') c.lineTo(89, 160);
  else {
    c.moveTo(89 - s * 26, 258);
    c.lineTo(89 - s * 26, 180);
    c.lineTo(89 + s * 16, 180);
  }
  c.stroke();
  c.beginPath();
  if (d.next.turn === 'straight') {
    c.moveTo(89, 116);
    c.lineTo(61, 164);
    c.lineTo(117, 164);
  } else {
    c.moveTo(89 + s * 56, 180);
    c.lineTo(89 + s * 14, 152);
    c.lineTo(89 + s * 14, 208);
  }
  c.fill();
  c.fillStyle = '#ffffff';
  c.font = `600 40px ${FONT}`;
  c.fillText(`${Math.max(0, Math.round(d.next.metres / 5) * 5)} m`, 89, 312);
}
