import * as THREE from 'three/webgpu';
import { positionWorld, texture, uniform } from 'three/tsl';
import type { Land, Point, Town } from '../../core/town';
import { fillLand } from '../mapDrawing';

/** Pixels and metres of a side; one pixel is two metres wide. */
const PIXELS = 1024;
const METRES = 2048;
/** The picture is drawn anew when the driver has moved this far from its middle. */
const STEP = 450;

const COLORS: Record<Land['kind'], string> = { water: '#0000ff', forest: '#ff0000', park: '#00ff00' };

/** In front of shops and stations, nobody has a lawn: it is paved up to the walls. So many metres around each of them. */
const PAVED = { color: '#ff00ff', shop: 17, metro: 22 };

/** A picture of rivers, forests and parks around the driver. The lawn reads from it what grows there. */
export class LandMap {
  private readonly masks = new Map<string, HTMLImageElement>();
  private dirty = false;
  private readonly context: CanvasRenderingContext2D;
  private readonly picture: THREE.CanvasTexture;
  private readonly corner = uniform(new THREE.Vector2());
  private middle: Point = { x: Infinity, z: Infinity };
  /** Blue: water, red: forest, green: park, red with blue: paved */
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
    if (!this.dirty && Math.hypot(p.x - this.middle.x, p.z - this.middle.z) < STEP) return;
    this.dirty = false;
    this.middle = { x: p.x, z: p.z };
    this.corner.value.set(p.x - METRES / 2, p.z - METRES / 2);
    const c = this.context;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000000';
    c.fillRect(0, 0, PIXELS, PIXELS);
    const scale = PIXELS / METRES;
    c.setTransform(scale, 0, 0, scale, -this.corner.value.x * scale, -this.corner.value.y * scale);
    const { life } = this.town;
    if (life) {
      c.fillStyle = PAVED.color;
      c.beginPath();
      const around = (at: Point, radius: number) => {
        c.moveTo(at.x + radius, at.z);
        c.arc(at.x, at.z, radius, 0, 2 * Math.PI);
      };
      for (const shop of life.shops.near(p, METRES / 2)) around(shop, PAVED.shop);
      for (const entrance of life.metro.near(p, METRES / 2)) around(entrance, PAVED.metro);
      c.fill();
    }
    if (this.town.cover) {
      const nearby = new Set<string>();
      for (const [i,j] of this.town.cover) {
        const x = i * 4000, z = j * 4000;
        if (Math.abs(x + 2000 - p.x) > 2000 + METRES/2 || Math.abs(z + 2000 - p.z) > 2000 + METRES/2) continue;
        const key = i + '_' + j;
        nearby.add(key);
        const mask = this.masks.get(key);
        if (mask) {
          if (mask.complete && mask.naturalWidth) c.drawImage(mask, x, z, 4000, 4000);
        } else {
          const image = new Image();
          image.onload = () => { this.dirty = true; };
          image.src = import.meta.env.BASE_URL + 'maps/frankfurt/observations/cover' + key + '.webp';
          this.masks.set(key, image);
        }
      }
      for (const key of this.masks.keys()) if (!nearby.has(key)) this.masks.delete(key);
    }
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
