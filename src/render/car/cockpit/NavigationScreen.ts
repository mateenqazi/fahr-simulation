import * as THREE from 'three/webgpu';
import { roadStudy } from '../../../core/roadStudy';
import { nameOn, addressesOf, type Landmark } from '../../../core/town';
import { LIVE } from '../../conditions';
import { plate } from '../../geometry';
import { drawLine, drawPill, drawTown } from '../../mapDrawing';
import { drawLaneArrow } from '../../town/laneArrows';
import { clockOf, degreesOf, FONT, type DashInfo } from './info';
import { Screen } from './Screen';

const WIDTH = 960;
const HEIGHT = 508;
export const NAVIGATION = { w: 0.292, h: (0.292 * HEIGHT) / WIDTH };
/** The map does not need more pictures than this per second. */
const SECONDS = 1 / 12;

/** Pixels for each metre, and where the car stands on the screen */
const ZOOM = 3.75;
const CAR = { x: WIDTH / 2, y: 342 };

const COLORS = { land: '#ccd4ce', block: '#b3bfb9', edge: '#a5b4b1', road: '#f5f4e9', route: '#00a991', routeEdge: '#116959', name: '#344344', water: '#78b6c8', forest: '#87aa90', park: '#9ac09b', zebra: '#8fa29e' };
const NIGHT = { ...COLORS, land: '#152932', block: '#243c42', edge: '#0d1920', road: '#51666a', route: '#5be3c2', name: '#d3e2e1', water: '#245570', forest: '#12312b', park: '#183a34' };

const LANDMARKS: Record<Landmark['kind'], string> = { mall: '#b04a87', university: '#345bb2', tramStop: '#157658', church: '#8a5a9e', school: '#c98a1b', hospital: '#c8323a', culture: '#a5563a', public: '#33689c', tower: '#4a5a66', park: '#3f8a48' };

type Context = CanvasRenderingContext2D;

/** An arrow for the next direction, 100 high, around the point 0, 0 */
function drawTurn(c: Context, turn: 'straight' | 'left' | 'right') {
  const s = turn === 'left' ? -1 : 1;
  c.strokeStyle = c.fillStyle = '#ffffff';
  c.lineWidth = 15;
  c.lineJoin = c.lineCap = 'round';
  c.beginPath();
  if (turn === 'straight') {
    c.moveTo(0, 48);
    c.lineTo(0, -14);
  } else {
    c.moveTo(-s * 24, 48);
    c.lineTo(-s * 24, 4);
    c.quadraticCurveTo(-s * 24, -18, -s * 2, -18);
    c.lineTo(s * 10, -18);
  }
  c.stroke();
  c.beginPath();
  if (turn === 'straight') for (const [x, y] of [[0, -54], [-28, -12], [28, -12]]) c.lineTo(x, y);
  else for (const [x, y] of [[s * 50, -18], [s * 8, -46], [s * 8, 10]]) c.lineTo(x, y);
  c.fill();
}

/** The way around an island to an exit, with its number, around the point 0, 0 */
function drawRing(c: Context, { exit, turned }: { exit: number; turned: number }) {
  const radius = 27;
  // From the entry below, against the clock, to the exit
  const end = turned - Math.PI / 2;
  c.strokeStyle = 'rgba(255,255,255,.35)';
  c.lineWidth = 11;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(0, 0, radius, 0, Math.PI * 2);
  c.stroke();
  c.strokeStyle = c.fillStyle = '#ffffff';
  c.beginPath();
  c.moveTo(0, 54);
  c.lineTo(0, radius);
  c.stroke();
  c.beginPath();
  c.arc(0, 0, radius, Math.PI / 2, end, true);
  c.stroke();
  c.save();
  c.rotate(turned);
  c.beginPath();
  for (const [x, y] of [[0, -56], [-19, -30], [19, -30]]) c.lineTo(x, y);
  c.fill();
  c.restore();
  c.font = `700 34px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(exit), 0, 2);
}

/** A heading-up map that turns with the car, with street names and the way ahead. */
export class NavigationScreen {
  readonly mesh: THREE.Mesh;
  private readonly screen = new Screen(WIDTH, HEIGHT, plate(NAVIGATION.w, NAVIGATION.h, 0.01), 0.95);
  private wait = 0;

  constructor() {
    this.mesh = this.screen.mesh;
  }

  update(dt: number, info: DashInfo) {
    this.screen.brightness = (0.9 - 0.45 * LIVE.lamps.value) * (info.entry?.power ?? 1);
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = SECONDS;
    if (info.help) this.draw(info);
    else this.drawClock(info);
    this.screen.show();
  }

  /** The navigation is off: only the time and the temperature. */
  private drawClock(d: DashInfo) {
    const c = this.screen.context;
    c.fillStyle = '#0a1820';
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#f5fbff';
    c.font = `600 150px ${FONT}`;
    c.fillText(clockOf(d), WIDTH / 2, HEIGHT / 2 - 30);
    c.fillStyle = '#86ebd2';
    c.font = `500 56px ${FONT}`;
    c.fillText(degreesOf(d), WIDTH / 2, HEIGHT / 2 + 85);
  }

  private draw(d: DashInfo) {
    const c = this.screen.context;
    const { network, loaded } = d.town;
    /** Metres from the car to the corners of the screen */
    const reach = 190;
    const colors = d.daytime === 'night' ? NIGHT : COLORS;
    c.fillStyle = colors.land;
    c.fillRect(0, 0, WIDTH, HEIGHT);

    c.save();
    c.translate(CAR.x, CAR.y);
    c.scale(ZOOM, ZOOM);
    c.rotate(-d.heading);
    c.translate(-d.x, -d.z);
    drawTown(c, d.town, d, reach, colors, [...loaded.values()].flatMap((square) => square.blocks));
    drawLine(c, d.route, 8, colors.routeEdge);
    drawLine(c, d.route, 5.8, colors.route);
    // World coordinates keep the icon on the simulated vehicle as the map turns.
    for (const tram of d.trams ?? []) {
      c.save();
      c.translate(tram.x, tram.z);
      c.rotate(tram.heading);
      drawPill(c, -3.2, -8, 6.4, 16, 1.8, '#ffffff');
      drawPill(c, -2.6, -7.4, 5.2, 14.8, 1.4, '#a02c68');
      drawPill(c, -1.9, -6.5, 3.8, 2.4, 0.5, '#fff0b0');
      drawPill(c, -1.9, -2.5, 3.8, 1.3, 0.4, '#fff');
      drawPill(c, -1.9, 1, 3.8, 1.3, 0.4, '#fff');
      c.restore();
    }
    c.restore();

    const { link, along, right } = network.linkOf(d, d.heading);
    this.drawNames(c, d, colors);
    this.drawLandmarks(c, d, colors);
    this.drawCar(c);
    const street = nameOn(link, along);
    this.drawStreet(c, street, addressesOf(d.town)?.nearestNumber(d, street));
    const guide = roadStudy(link, along, right, d.plan ?? null);
    if (guide && network.onRoad(d)) {
      const top = guide.detail ? 392 : 441;
      drawPill(c, 12, top, WIDTH - 24, HEIGHT - top - 8, 16, 'rgba(5,24,34,.97)');
      c.textBaseline = 'middle';
      c.textAlign = 'center';
      c.fillStyle = '#ffdb91';
      c.font = '700 43px ' + FONT;
      c.fillText(guide.title, WIDTH / 2, top + 29, WIDTH - 56);
      c.fillStyle = '#ffffff';
      c.font = '650 44px ' + FONT;
      c.fillText(guide.detail, WIDTH / 2, top + 80, WIDTH - 56);
    }
    drawPill(c, WIDTH - 155, 18, 137, 99, 18, 'rgba(6,23,29,.92)');
    c.fillStyle = '#ffffff';
    c.font = '650 39px ' + FONT;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(clockOf(d), WIDTH - 86, 47);
    c.fillStyle = '#86ebd2';
    c.font = '600 32px ' + FONT;
    c.fillText(degreesOf(d), WIDTH - 86, 90);
    if (d.next) this.drawNext(c, d.next);
  }

  /** The names lie along the streets and can always be read from the left. */
  private drawNames(c: Context, d: DashInfo, colors: typeof COLORS) {
    const [cos, sin] = [Math.cos(-d.heading), Math.sin(-d.heading)];
    c.font = `600 28px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    for (const { name, path } of d.town.network.roadsNear(d, 190)) {
      // A quarter of the way: there the names of crossing streets do not meet, and the car does not hide them for long.
      const p = path.pose(path.length * 0.25);
      const [dx, dz] = [p.x - d.x, p.z - d.z];
      const [x, y] = [CAR.x + (dx * cos - dz * sin) * ZOOM, CAR.y + (dx * sin + dz * cos) * ZOOM];
      // A name that is longer than its street would lie on the next one.
      if (name.length * 14 > path.length * ZOOM) continue;
      if (!name || x < -60 || y < 40 || x > WIDTH + 60 || y > HEIGHT + 60 || Math.hypot(x - CAR.x, y - CAR.y) < 60) continue;
      let angle = p.heading - d.heading - Math.PI / 2;
      if (Math.cos(angle) < -0.01) angle += Math.PI;
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.strokeStyle = colors.land;
      c.lineWidth = 6;
      c.strokeText(name, 0, 0);
      c.fillStyle = colors.name;
      c.fillText(name, 0, 0);
      c.restore();
    }
  }

  /** Churches, schools, towers and parks with their real names */
  private drawLandmarks(c: Context, d: DashInfo, colors: typeof COLORS) {
    const [cos, sin] = [Math.cos(-d.heading), Math.sin(-d.heading)];
    c.font = `700 28px ${FONT}`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    // The street above, the time on the right, and the next direction on the left stay free.
    const taken = [[WIDTH / 2 - 290, 0, 580, 90], [WIDTH - 170, 0, 170, 125], [CAR.x - 40, CAR.y - 40, 80, 80], ...(d.next ? [[0, 0, 200, 360]] : [])];
    const near = d.town.landmarksNear(d, 170).sort((a, b) => Math.hypot(a.x - d.x, a.z - d.z) - Math.hypot(b.x - d.x, b.z - d.z));
    // Give stations and landmarks priority, then fill free space with the closest businesses.
    const shops = [...d.town.life?.shops.near(d, 120) ?? d.town.details?.businesses.near(d, 120) ?? []]
      .filter(p => p.name && Math.hypot(p.x - d.x, p.z - d.z) <= 120)
      .sort((a, b) => Math.hypot(a.x - d.x, a.z - d.z) - Math.hypot(b.x - d.x, b.z - d.z))
      .slice(0, 6).map(p => ({ ...p, kind: 'business' as const }));
    for (const { kind, name, x: px, z: pz } of [...near, ...shops]) {
      const [dx, dz] = [px - d.x, pz - d.z];
      const [x, y] = [CAR.x + (dx * cos - dz * sin) * ZOOM, CAR.y + (dx * sin + dz * cos) * ZOOM];
      const text = name.length > 26 ? `${name.slice(0, 25).trimEnd()}…` : name;
      const box = [x - 14, y - 16, 40 + c.measureText(text).width, 32];
      if (box[0] < 6 || box[1] < 6 || box[0] + box[2] > WIDTH - 6 || y > HEIGHT - 20) continue;
      if (taken.some((t) => t[0] < box[0] + box[2] && box[0] < t[0] + t[2] && t[1] < box[1] + box[3] && box[1] < t[1] + t[3])) continue;
      taken.push(box);
      c.fillStyle = kind === 'business' ? '#b9672d' : LANDMARKS[kind];
      c.strokeStyle = colors.land;
      c.lineWidth = 6;
      c.beginPath();
      c.arc(x, y, 12, 0, Math.PI * 2);
      c.stroke();
      c.fill();
      c.strokeText(text, x + 20, y);
      c.fillStyle = colors.name;
      c.fillText(text, x + 20, y);
    }
  }

  private drawCar(c: Context) {
    c.save();
    c.translate(CAR.x, CAR.y);
    const shine = c.createRadialGradient(0, 0, 8, 0, 0, 62);
    shine.addColorStop(0, 'rgba(0,132,132,.45)');
    shine.addColorStop(1, 'rgba(0,132,132,0)');
    c.fillStyle = shine;
    c.fillRect(-62, -62, 124, 124);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#005c57';
    c.lineWidth = 5;
    c.lineJoin = 'round';
    c.beginPath();
    for (const [x, y] of [[0, -32], [23, 24], [0, 12], [-23, 24]]) c.lineTo(x, y);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  }

  /** The street and, as soon as the houses are known, the nearest number */
  private drawStreet(c: Context, street: string, number?: string | null) {
    if (!street) return;
    const name = number ? `${street} ${number}` : street;
    c.font = `700 43px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = Math.min(549, c.measureText(name).width + 64);
    drawPill(c, WIDTH / 2 - w / 2, 18, w, 64, 18, 'rgba(6,14,25,.9)');
    c.fillStyle = '#ffffff';
    c.fillText(name, WIDTH / 2, 50, w - 42);
  }

  private drawNext(c: Context, { turn, ring, metres, lanes }: NonNullable<DashInfo['next']>) {
    drawPill(c, 20, 18, 168, lanes.length > 1 ? 330 : 206, 24, 'rgba(0,97,88,.98)');
    // The lanes from left to right; those for this direction are white.
    if (lanes.length > 1)
      lanes.forEach(({ turns, fits }, n) => {
        c.save();
        c.translate(104 + (n - lanes.length / 2) * 66 + 8, 222);
        c.fillStyle = c.strokeStyle = fits ? '#ffffff' : 'rgba(255,255,255,.3)';
        drawLaneArrow(c, turns, 50, 94);
        c.restore();
      });
    c.save();
    c.translate(104, 92);
    if (ring) drawRing(c, ring);
    else drawTurn(c, turn);
    c.restore();
    c.fillStyle = '#ffffff';
    c.font = `700 42px ${FONT}`;
    c.textAlign = 'center';
    c.fillText(`${Math.max(0, Math.round(metres / 5) * 5)} m`, 104, 190);
  }
}
