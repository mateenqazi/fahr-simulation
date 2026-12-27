import * as THREE from 'three/webgpu';
import type { Point } from '../../../core/town';

/** Right, up and out of the wall, in metres */
export type Spot = readonly [number, number, number];
/** A closed line on the ground (x, z) or on a wall (x, y) */
export type Ring = readonly (readonly [number, number])[];

/** `stone` is also plaster and timber, `glass` has lit rooms, `lamp` shines at night as it is painted. */
export const LAYERS = ['stone', 'roof', 'glass', 'lamp'] as const;
export type Layer = (typeof LAYERS)[number];

export type Arch = 'flat' | 'round' | 'pointed';
export interface WindowLook {
  arch?: Arch;
  /** Colour of the stone around it; without one, there is only glass. */
  frame?: string | null;
  /** Width of the frame, and how far it stands out of the wall */
  edge?: number;
  deep?: number;
  /** Metres between two bars */
  bars?: [number, number];
}

class Batch {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
}

const paints = new Map<string, THREE.Color>();
const paintOf = (name: string) => {
  if (!paints.has(name)) paints.set(name, new THREE.Color(name));
  return paints.get(name)!;
};

/** An even polygon around a place */
export const regular = (x: number, z: number, r: number, count: number, turn = 0): [number, number][] =>
  Array.from({ length: count }, (_, k) => [x + r * Math.cos(turn + (k * 2 * Math.PI) / count), z + r * Math.sin(turn + (k * 2 * Math.PI) / count)]);

export const rect = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

export const ringOf = (outline: readonly Point[]): [number, number][] => outline.map((p) => [p.x, p.z]);

const areaOf = (ring: Ring) => ring.reduce((sum, [x, y], k) => {
  const [a, b] = ring[(k + 1) % ring.length];
  return sum + x * b - a * y;
}, 0) / 2;

/** The line of an opening, against the clock from the lower left corner */
export function opening(w: number, h: number, arch: Arch, steps = w > 6 ? 12 : 5): [number, number][] {
  const r = w / 2;
  if (arch === 'flat') return [[-r, 0], [r, 0], [r, h], [-r, h]];
  const line: [number, number][] = [[-r, 0], [r, 0]];
  if (arch === 'round') {
    for (let k = 0; k <= steps; k++) line.push([r * Math.cos((Math.PI * k) / steps), h - r + r * Math.sin((Math.PI * k) / steps)]);
    return line;
  }
  // Two arcs around the opposite corners meet in the point.
  const spring = h - w * 0.866;
  const side = Array.from({ length: 5 }, (_, k): [number, number] => [-r + w * Math.cos((Math.PI * k) / 12), spring + w * Math.sin((Math.PI * k) / 12)]);
  return [...line, ...side, ...side.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
}

/**
 * Collects the parts of one building in few large pieces. All places are seen from a wall: x to the right, y up and z
 * towards the person who looks at it. `at` and `front` give such a view on another wall of the same building.
 */
export class Kit {
  private count = 0;

  constructor(
    private readonly batches: Record<Layer, Batch> = { stone: new Batch(), roof: new Batch(), glass: new Batch(), lamp: new Batch() },
    private readonly matrix = new THREE.Matrix4(),
    /** Metres of the wall that `front` has found */
    readonly width = 0,
  ) {}

  /** `turn` in radians against the clock, seen from above */
  at(x: number, y: number, z: number, turn = 0) {
    const local = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
    return new Kit(this.batches, this.matrix.clone().multiply(local));
  }

  /** The wall between two corners that follow each other with the clock; the house is on the right of this way. */
  front(from: readonly [number, number], to: readonly [number, number]) {
    const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
    const local = new THREE.Matrix4().makeRotationY(Math.atan2(dz, -dx)).setPosition((from[0] + to[0]) / 2, 0, (from[1] + to[1]) / 2);
    return new Kit(this.batches, this.matrix.clone().multiply(local), Math.hypot(dx, dz));
  }

  /** All walls of a ground plan */
  fronts(ring: Ring) {
    const line = areaOf(ring) > 0 ? ring : [...ring].reverse();
    return line.map((p, k) => this.front(p, line[(k + 1) % line.length])).filter((wall) => wall.width > 0.05);
  }

  /** One flat piece. `out` is a direction on its visible side, so nobody has to think about the order of the corners. */
  face(points: readonly Spot[], out: Spot, paint: string, layer: Layer = 'stone', uvs?: readonly (readonly [number, number])[]) {
    const [a, b, c] = points.map((p) => new THREE.Vector3(...p));
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (!normal.lengthSq()) return this;
    let order = points.map((_, k) => k);
    if (normal.dot(new THREE.Vector3(...out)) < 0) {
      normal.negate();
      order = order.reverse();
    }
    const u = new THREE.Vector3(normal.z, 0, -normal.x);
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
    u.normalize();
    const v = normal.clone().cross(u);
    const at = (k: number) => uvs?.[k] ?? [new THREE.Vector3(...points[k]).dot(u), new THREE.Vector3(...points[k]).dot(v)] as const;
    for (let k = 1; k < order.length - 1; k++) for (const n of [order[0], order[k], order[k + 1]]) this.corner(layer, points[n], normal, at(n), paintOf(paint));
    return this;
  }

  private corner(layer: Layer, [x, y, z]: Spot, normal: THREE.Vector3, uv: readonly [number, number], { r, g, b }: { r: number; g: number; b: number }) {
    const batch = this.batches[layer];
    const p = new THREE.Vector3(x, y, z).applyMatrix4(this.matrix);
    const n = normal.clone().transformDirection(this.matrix);
    batch.position.push(p.x, p.y, p.z);
    batch.normal.push(n.x, n.y, n.z);
    batch.uv.push(...uv);
    batch.color.push(r, g, b);
  }

  /** x and z are the middle, y is the bottom. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, paint: string, layer: Layer = 'stone') {
    const [l, r, b, f] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
    // Nobody sees the back of what lies on a wall.
    if (this.width && layer === 'stone' && b > -0.6 && b < 0.12) {
      this.face([[l, y, f], [r, y, f], [r, y + h, f], [l, y + h, f]], [0, 0, 1], paint).face([[l, y + h, b], [r, y + h, b], [r, y + h, f], [l, y + h, f]], [0, 1, 0], paint);
      for (const s of [-1, 1]) this.face([[x + (s * w) / 2, y, b], [x + (s * w) / 2, y, f], [x + (s * w) / 2, y + h, f], [x + (s * w) / 2, y + h, b]], [s, 0, 0], paint);
      return y > 1.5 ? this.face([[l, y, b], [r, y, b], [r, y, f], [l, y, f]], [0, -1, 0], paint) : this;
    }
    return this.prism(rect(l, b, r, f), y, y + h, paint, { layer, bottom: y > 1.5 });
  }

  prism(ring: Ring, y0: number, y1: number, paint: string, { top = paint, layer = 'stone', bottom = false }: { top?: string | null; layer?: Layer; bottom?: boolean } = {}) {
    this.loft(ring, y0, ring, y1, paint, layer);
    if (top) this.flat(ring, y1, top, layer);
    if (bottom) this.flat(ring, y0, paint, layer, -1);
    return this;
  }

  /** Walls from one line to another with as many corners */
  loft(low: Ring, y0: number, high: Ring, y1: number, paint: string, layer: Layer = 'stone') {
    const sign = areaOf(low) > 0 ? 1 : -1;
    low.forEach(([ax, az], k) => {
      const m = (k + 1) % low.length;
      const [[bx, bz], [cx, cz], [dx, dz]] = [low[m], high[m], high[k]];
      if (Math.hypot(bx - ax, bz - az) < 0.01) return;
      const out: Spot = [(bz - az) * sign, 0.001, (ax - bx) * sign];
      if (Math.hypot(cx - dx, cz - dz) < 0.01) this.face([[ax, y0, az], [bx, y0, bz], [cx, y1, cz]], out, paint, layer);
      else {
        // A twisted wall is not flat: two triangles
        this.face([[ax, y0, az], [bx, y0, bz], [cx, y1, cz]], out, paint, layer);
        this.face([[ax, y0, az], [cx, y1, cz], [dx, y1, dz]], out, paint, layer);
      }
    });
    return this;
  }

  /** A pointed roof on any line */
  cone(ring: Ring, y0: number, x: number, y1: number, z: number, paint: string, layer: Layer = 'roof') {
    return this.loft(ring, y0, ring.map(() => [x, z] as const), y1, paint, layer);
  }

  flat(ring: Ring, y: number, paint: string, layer: Layer = 'stone', up = 1) {
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []))
      this.face([a, b, c].map((k): Spot => [ring[k][0], y, ring[k][1]]), [0, up, 0], paint, layer);
    return this;
  }

  /** A plate with any line on the wall, from z0 to its front at z1; for gables and arches */
  panel(line: Ring, z0: number, z1: number, paint: string, { layer = 'stone', back = false }: { layer?: Layer; back?: boolean } = {}) {
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(line.map(([x, y]) => new THREE.Vector2(x, y)), [])) {
      const at = (z: number) => [a, b, c].map((k): Spot => [line[k][0], line[k][1], z]);
      this.face(at(z1), [0, 0, 1], paint, layer);
      if (back) this.face(at(z0), [0, 0, -1], paint, layer);
    }
    const sign = areaOf(line) > 0 ? 1 : -1;
    line.forEach(([ax, ay], k) => {
      const [bx, by] = line[(k + 1) % line.length];
      this.face([[ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1]], [(by - ay) * sign, (ax - bx) * sign, 0], paint, layer);
    });
    return this;
  }

  /** A roof over four corners; the ridge goes from the middle of the first side (left, right) to the middle of the opposite one (right, left). */
  gable([a, b, c, d]: Ring, y0: number, y1: number, paint: string, { hip = 0, wall }: { hip?: number; wall?: string } = {}) {
    const mid = (p: readonly number[], q: readonly number[]): [number, number] => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const [f, g] = [mid(a, b), mid(c, d)];
    const go = (p: readonly number[], q: readonly number[], t: number): Spot => [p[0] + (q[0] - p[0]) * t, y1, p[1] + (q[1] - p[1]) * t];
    const [p, q] = [go(f, g, hip), go(g, f, hip)];
    const low = ([x, z]: readonly [number, number]): Spot => [x, y0, z];
    this.face([low(b), low(c), q], [0, 1, 0], paint, 'roof').face([low(b), q, p], [0, 1, 0], paint, 'roof');
    this.face([low(d), low(a), p], [0, 1, 0], paint, 'roof').face([low(d), p, q], [0, 1, 0], paint, 'roof');
    for (const [m, n, tip, back] of [[a, b, p, g], [c, d, q, f]] as const) {
      if (!hip && !wall) continue;
      this.face([low(m), low(n), tip], hip ? [0, 1, 0] : [tip[0] - back[0], 0, tip[2] - back[1]], hip ? paint : wall!, hip ? 'roof' : 'stone');
    }
    return this;
  }

  /** A round body from a line of radius and height, from the bottom to the top */
  lathe(profile: Ring, x: number, z: number, paint: string, { count = 20, layer = 'stone', stretch = 1 }: { count?: number; layer?: Layer; stretch?: number } = {}) {
    let along = 0;
    for (let k = 0; k < profile.length - 1; k++) {
      const [[r0, y0], [r1, y1]] = [profile[k], profile[k + 1]];
      const long = Math.hypot(r1 - r0, y1 - y0);
      const spot = (n: number, r: number, y: number): Spot => [x + r * stretch * Math.cos((n * 2 * Math.PI) / count), y, z + r * Math.sin((n * 2 * Math.PI) / count)];
      const normal = (n: number) => {
        const a = (n * 2 * Math.PI) / count;
        return new THREE.Vector3(((y1 - y0) * Math.cos(a)) / stretch, r0 - r1, (y1 - y0) * Math.sin(a)).normalize();
      };
      const wide = (2 * Math.PI * Math.max(r0, r1)) / count;
      for (let n = 0; n < count; n++) {
        const corners: [number, number, number, number][] = [[n, r0, y0, along], [n, r1, y1, along + long], [n + 1, r1, y1, along + long], [n + 1, r0, y0, along]];
        const put = (list: number[]) => list.forEach((m) => {
          const [step, r, y, v] = corners[m];
          this.corner(layer, spot(step, r, y), normal(step), [step * wide, v], paintOf(paint));
        });
        if (r0 > 0.001) put([0, 1, 3]);
        if (r1 > 0.001) put([1, 2, 3]);
      }
      along += long;
    }
    return this;
  }

  /** y is the bottom of the glass, z the wall. */
  window(x: number, y: number, z: number, w: number, h: number, { arch = 'flat', frame = '#b9826c', edge = 0.18, deep = 0.14, bars = [0.62, 0.8] }: WindowLook = {}) {
    const steps = w > 6 ? 12 : w > 2.2 ? 5 : 4;
    const line = opening(w, h, arch, steps);
    // The rooms and the size of the panes travel in the vertex colour.
    const seed = (Math.sin(++this.count * 12.9898 + x * 3.1 + y * 7.7 + this.matrix.elements[12] * 0.37) * 43758.5453) % 1;
    const own = { r: Math.abs(seed), g: bars[0] / 8, b: bars[1] / 8 };
    const normal = new THREE.Vector3(0, 0, 1);
    for (const face of THREE.ShapeUtils.triangulateShape(line.map(([a, b]) => new THREE.Vector2(a, b)), []))
      for (const k of face) this.corner('glass', [x + line[k][0], y + line[k][1], z + 0.03], normal, line[k], own);
    if (!frame) return this;
    const outer = opening(w + 2 * edge, h + edge, arch, steps);
    const spot = ([a, b]: readonly [number, number], out: number): Spot => [x + a, y + b, z + out];
    line.forEach((a, k) => {
      if (k === 0) return;
      const m = (k + 1) % line.length;
      const [b, c, d] = [line[m], outer[m], outer[k]];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.001) return;
      const out: Spot = [b[1] - a[1], a[0] - b[0], 0];
      this.face([spot(a, deep), spot(b, deep), spot(c, deep), spot(d, deep)], [0, 0, 1], frame);
      this.face([spot(a, 0), spot(b, 0), spot(b, deep), spot(a, deep)], [-out[0], -out[1], 0], frame);
      // From the street one does not see the outer edge of high windows.
      if (y < 7 || deep > 0.3) this.face([spot(d, 0), spot(c, 0), spot(c, deep), spot(d, deep)], out, frame);
    });
    // A door has no sill.
    if (y > 0.5) this.box(w + 2 * edge + 0.1, 0.16, deep + 0.12, x, y - 0.16, z + (deep + 0.12) / 2, frame);
    return this;
  }

  /** A beam on the wall from one place to another */
  beam(x0: number, y0: number, x1: number, y1: number, z: number, paint: string, thick = 0.2, deep = 0.06) {
    const long = Math.hypot(x1 - x0, y1 - y0);
    const [nx, ny] = [((y1 - y0) / long) * thick / 2, ((x0 - x1) / long) * thick / 2];
    return this.panel([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]], z, z + deep, paint);
  }

  /** One geometry for each layer that is not empty */
  build() {
    return LAYERS.flatMap((layer) => {
      const { position, normal, uv, color } = this.batches[layer];
      if (!position.length) return [];
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      return [{ layer, geometry }];
    });
  }
}

/** Places of `count` things between two ends */
export const spread = (count: number, from: number, to: number) => Array.from({ length: count }, (_, k) => from + ((k + 0.5) / count) * (to - from));
