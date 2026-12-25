import * as THREE from 'three/webgpu';
import type { Road } from '../../../core/town';
import { LIVE } from '../../conditions';
import { plate } from '../../geometry';
import { drawLine, drawPill, drawTown } from '../../mapDrawing';
import { drawLaneArrow } from '../../town/laneArrows';
import { FONT, type DashInfo } from './info';
import { Screen } from './Screen';

const WIDTH = 960;
const HEIGHT = 576;
export const NAVIGATION = { w: 0.285, h: (0.285 * HEIGHT) / WIDTH };
/** The map does not need more pictures than this per second. */
const SECONDS = 1 / 12;

/** Pixels for each metre, and where the car stands on the screen */
const ZOOM = 3.3;
const CAR = { x: WIDTH / 2, y: 400 };

const COLORS = { land: '#101f33', block: '#1a3050', edge: '#0a1626', road: '#4d657f', route: '#2f8dff', routeEdge: '#0b4fae', name: '#c9d6e2', water: '#1c5f96', forest: '#12302a', park: '#143629', zebra: '#aebccb' };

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

/** A dark map that turns with the car, with street names and the way ahead. */
export class NavigationScreen {
  readonly mesh: THREE.Mesh;
  private readonly screen = new Screen(WIDTH, HEIGHT, plate(NAVIGATION.w, NAVIGATION.h, 0.01), 0.95);
  private wait = 0;

  constructor() {
    this.mesh = this.screen.mesh;
  }

  update(dt: number, info: DashInfo) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = SECONDS;
    // At night, a bright screen would blind the driver.
    this.screen.brightness = 0.95 - 0.35 * LIVE.lamps.value;
    this.draw(info);
    this.screen.show();
  }

  private draw(d: DashInfo) {
    const c = this.screen.context;
    const { network, loaded } = d.town;
    /** Metres from the car to the corners of the screen */
    const reach = 190;
    c.fillStyle = COLORS.land;
    c.fillRect(0, 0, WIDTH, HEIGHT);

    c.save();
    c.translate(CAR.x, CAR.y);
    c.scale(ZOOM, ZOOM);
    c.rotate(-d.heading);
    c.translate(-d.x, -d.z);
    drawTown(c, d.town, d, reach, COLORS, [...loaded.values()].flatMap((square) => square.blocks));
    drawLine(c, d.route, 7, COLORS.routeEdge);
    drawLine(c, d.route, 5, COLORS.route);
    c.restore();

    const here = network.locate(d).road;
    this.drawNames(c, d);
    this.drawCar(c);
    this.drawStreet(c, here);
    if (d.next) this.drawNext(c, d.next);
  }

  /** The names lie along the streets and can always be read from the left. */
  private drawNames(c: Context, d: DashInfo) {
    const [cos, sin] = [Math.cos(-d.heading), Math.sin(-d.heading)];
    c.font = `600 25px ${FONT}`;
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
      c.strokeStyle = COLORS.land;
      c.lineWidth = 6;
      c.strokeText(name, 0, 0);
      c.fillStyle = COLORS.name;
      c.fillText(name, 0, 0);
      c.restore();
    }
  }

  private drawCar(c: Context) {
    c.save();
    c.translate(CAR.x, CAR.y);
    const shine = c.createRadialGradient(0, 0, 8, 0, 0, 62);
    shine.addColorStop(0, 'rgba(80,165,255,.45)');
    shine.addColorStop(1, 'rgba(80,165,255,0)');
    c.fillStyle = shine;
    c.fillRect(-62, -62, 124, 124);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#0b4fae';
    c.lineWidth = 5;
    c.lineJoin = 'round';
    c.beginPath();
    for (const [x, y] of [[0, -32], [23, 24], [0, 12], [-23, 24]]) c.lineTo(x, y);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  }

  private drawStreet(c: Context, { name }: Road) {
    if (!name) return;
    c.font = `600 30px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = c.measureText(name).width + 56;
    drawPill(c, WIDTH / 2 - w / 2, 18, w, 54, 27, 'rgba(6,14,25,.9)');
    c.fillStyle = '#ffffff';
    c.fillText(name, WIDTH / 2, 47);
  }

  private drawNext(c: Context, { turn, metres, lanes }: NonNullable<DashInfo['next']>) {
    drawPill(c, 20, 18, 168, lanes.length > 1 ? 330 : 206, 24, 'rgba(17,94,201,.96)');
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
    drawTurn(c, turn);
    c.restore();
    c.fillStyle = '#ffffff';
    c.font = `700 42px ${FONT}`;
    c.textAlign = 'center';
    c.fillText(`${Math.max(0, Math.round(metres / 5) * 5)} m`, 104, 190);
  }
}
