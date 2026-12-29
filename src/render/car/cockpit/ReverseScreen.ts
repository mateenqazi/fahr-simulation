import * as THREE from 'three/webgpu';
import { CAR, guides, onPicture, reversed, ZONES, zoneOf, type Spot, type Zone } from '../../../core/car';
import { plate } from '../../geometry';
import { FONT, type DashInfo } from './info';
import { NAVIGATION } from './NavigationScreen';
import { Screen } from './Screen';

const [WIDTH, HEIGHT] = [960, 508];
/** Each zone has its colour, its kind of line and its words, so that nobody has to tell the colours apart. */
const LOOK: Record<Zone, { color: string; dash: number[]; wide: number; text: string }> = {
  stop: { color: '#ff4a3d', dash: [], wide: 11, text: 'STOP' },
  near: { color: '#ffc62e', dash: [30, 14], wide: 8, text: '1.5 m' },
  clear: { color: '#46e08a', dash: [10, 16], wide: 7, text: '3.5 m' },
};
/** Pictures of the lines in a second */
const EVERY = 1 / 20;

export type RearInfo = NonNullable<DashInfo['rear']>;

/** The central display in reverse: the picture of the rear camera, and over it the way of the car. */
export class ReverseScreen {
  readonly group = new THREE.Group();
  private readonly lines = new Screen(WIDTH, HEIGHT, plate(NAVIGATION.w, NAVIGATION.h, 0.01), 0.95, true);
  private readonly picture: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private wait = 0;
  private shown = '';

  constructor(texture: THREE.Texture) {
    this.picture = new THREE.Mesh(plate(NAVIGATION.w, NAVIGATION.h, 0.01), new THREE.MeshBasicMaterial({ map: texture, fog: false }));
    this.picture.position.z = 0.0008;
    this.lines.mesh.position.z = 0.0016;
    this.lines.mesh.renderOrder = 3;
    this.group.add(this.picture, this.lines.mesh);
    this.group.visible = false;
  }

  update(dt: number, rear: RearInfo | null | undefined) {
    this.group.visible = !!rear;
    if (!rear) {
      this.wait = 0;
      this.shown = '';
      return;
    }
    this.wait -= dt;
    const now = `${rear.steer.toFixed(3)} ${rear.pivot} ${rear.room.toFixed(1)}`;
    if (this.wait > 0 || now === this.shown) return;
    this.wait = EVERY;
    this.shown = now;
    drawGuides(this.lines.context, rear);
    this.lines.show();
  }
}

/** Draws the lines of the way, the borders of the zones with their distance, and a warning in words. */
export function drawGuides(c: CanvasRenderingContext2D, { steer, pivot, room }: RearInfo) {
  c.clearRect(0, 0, WIDTH, HEIGHT);
  const line = (spots: readonly Spot[]) => {
    c.beginPath();
    let isOpen = false;
    for (const spot of spots) {
      const p = onPicture(spot);
      if (!p) {
        isOpen = false;
        continue;
      }
      if (isOpen) c.lineTo(p.x * WIDTH, p.y * HEIGHT);
      else c.moveTo(p.x * WIDTH, p.y * HEIGHT);
      isOpen = true;
    }
  };
  /** A dark edge below, so that a line can be seen on snow and on asphalt */
  const stroke = (color: string, wide: number, dash: number[]) => {
    c.setLineDash([]);
    c.strokeStyle = 'rgba(4,10,14,.75)';
    c.lineWidth = wide + 6;
    c.stroke();
    c.setLineDash(dash);
    c.strokeStyle = color;
    c.lineWidth = wide;
    c.stroke();
    c.setLineDash([]);
  };
  c.lineCap = 'butt';
  c.lineJoin = 'round';
  let from = 0;
  for (const { name, to } of ZONES) {
    const { color, dash, wide } = LOOK[name];
    const sides = guides(steer, pivot, from, to);
    for (const side of [sides.left, sides.right]) {
      line(side);
      stroke(color, wide, dash);
    }
    // The bumper after this distance
    const across = Array.from({ length: 7 }, (_, k) => reversed({ right: (k / 6 - 0.5) * CAR.width, back: CAR.length / 2 }, to, steer, pivot));
    line(name === 'stop' ? across : [...across.slice(0, 2)]);
    stroke(color, wide, []);
    if (name !== 'stop') {
      line(across.slice(5));
      stroke(color, wide, []);
    }
    from = to;
  }
  c.font = `700 30px ${FONT}`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.lineWidth = 7;
  for (const { name, to } of ZONES) {
    const p = onPicture(reversed({ right: CAR.width / 2, back: CAR.length / 2 }, to, steer, pivot));
    if (!p || p.x < 0 || p.x > 0.9 || p.y < 0.05 || p.y > 0.95) continue;
    c.strokeStyle = 'rgba(4,10,14,.85)';
    c.strokeText(LOOK[name].text, p.x * WIDTH + 16, p.y * HEIGHT);
    c.fillStyle = LOOK[name].color;
    c.fillText(LOOK[name].text, p.x * WIDTH + 16, p.y * HEIGHT);
  }
  // What the sensors say, and that they are no replacement for looking
  const zone = room === Infinity ? null : zoneOf(room);
  c.fillStyle = 'rgba(5,16,22,.86)';
  c.fillRect(0, 0, WIDTH, 52);
  c.textAlign = 'center';
  c.fillStyle = zone ? LOOK[zone].color : '#f4f8fa';
  c.fillText(zone === 'stop' ? 'Stop: something is behind the car' : zone ? `Something is ${room.toFixed(1)} m away` : 'Look around: the camera does not see everything', WIDTH / 2, 27, WIDTH - 40);
}
