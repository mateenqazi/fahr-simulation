import * as THREE from 'three/webgpu';
import { positionWorld, texture, uniform } from 'three/tsl';
import type { Land, Point, Town } from '../../core/town';

/** Pixels and metres of a side; one pixel is two metres wide. */
const PIXELS = 1024;
const METRES = 2048;
/** The picture is drawn anew when the driver has moved this far from its middle. */
const STEP = 450;

const COLORS: Record<Land['kind'], string> = { water: '#0000ff', forest: '#ff0000', park: '#00ff00' };

/** A picture of rivers, forests and parks around the driver. The lawn reads from it what grows there. */
export class LandMap {
  private readonly context: CanvasRenderingContext2D;
  private readonly picture: THREE.CanvasTexture;
  private readonly corner = uniform(new THREE.Vector2());
  private middle: Point = { x: Infinity, z: Infinity };
  /** Blue: water, red: forest, green: park */
  readonly node;

  constructor(private readonly town: Town) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PIXELS;
    this.context = canvas.getContext('2d')!;
    this.picture = new THREE.CanvasTexture(canvas);
    this.picture.flipY = false;
    this.picture.generateMipmaps = false;
    this.picture.minFilter = THREE.LinearFilter;
    this.node = texture(this.picture, positionWorld.xz.sub(this.corner).div(METRES));
  }

  update(p: Point) {
    if (Math.hypot(p.x - this.middle.x, p.z - this.middle.z) < STEP) return;
    this.middle = { x: p.x, z: p.z };
    this.corner.value.set(p.x - METRES / 2, p.z - METRES / 2);
    const c = this.context;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000000';
    c.fillRect(0, 0, PIXELS, PIXELS);
    const scale = PIXELS / METRES;
    c.setTransform(scale, 0, 0, scale, -this.corner.value.x * scale, -this.corner.value.y * scale);
    const list = [...this.town.landNear(p, METRES / 2)];
    // Water lies on top.
    for (const kind of ['forest', 'park', 'water'] as const)
      for (const l of list) if (l.kind === kind) fillLand(c, l, COLORS[kind]);
    // The edge of the picture is repeated outside of it: it has to be empty.
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.strokeStyle = '#000000';
    c.lineWidth = 4;
    c.strokeRect(0, 0, PIXELS, PIXELS);
    this.picture.needsUpdate = true;
  }
}

/** Fills an area and leaves its islands free. */
export function fillLand(c: CanvasRenderingContext2D, { rings }: Land, color: string) {
  c.fillStyle = color;
  c.beginPath();
  for (const ring of rings) {
    ring.forEach(({ x, z }, n) => (n ? c.lineTo(x, z) : c.moveTo(x, z)));
    c.closePath();
  }
  c.fill('evenodd');
}
