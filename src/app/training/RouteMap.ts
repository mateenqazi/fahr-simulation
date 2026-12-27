import { isFast, type SavedRoute } from '../../core/routing';
import type { Link, Point, Pose, Town } from '../../core/town';
import { drawLine, drawTown, type MapColors } from '../../render/mapDrawing';

const COLORS: MapColors = { land: '#e7ebe4', block: '#cfd4d2', edge: '#aeb9bd', road: '#ffffff', zebra: '#8d999f', water: '#a6cbe6', forest: '#bfd6b6', park: '#d3e5c8' };
const [BLUE, GREEN, INK, FAST] = ['#144e8c', '#1b7a3d', '#10202e', '#b3541e'];
/** Pixels for each metre */
const ZOOM = { least: 0.015, most: 6, start: 1.1 };

export interface Shown {
  start: Pose | null;
  via: readonly Pose[];
  links: readonly Link[];
}

/** A map of the town that can be moved and zoomed. A click chooses a place. */
export class RouteMap {
  private middle: Point;
  private scale = ZOOM.start;
  private shown: Shown = { start: null, via: [], links: [] };
  private request = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly town: Town, onChoose: (p: Point) => void) {
    this.middle = { x: town.start.x, z: town.start.z };
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(-e.deltaY * 0.0016), e.offsetX, e.offsetY);
    }, { passive: false });
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size === 1) this.moved = 0;
    });
    canvas.addEventListener('pointermove', (e) => this.drag(e));
    const end = (e: PointerEvent) => {
      const wasOne = this.pointers.size === 1;
      if (!this.pointers.delete(e.pointerId) || !wasOne || this.moved > 5 || e.type === 'pointercancel') return;
      onChoose(this.toTown(e.offsetX, e.offsetY));
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('keydown', (e) => {
      const step = 60 / this.scale;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (move) this.middle = { x: this.middle.x + move[0], z: this.middle.z + move[1] };
      else if (e.key === '+' || e.key === '-') this.zoom(e.key === '+' ? 1.3 : 1 / 1.3);
      else if (e.key === 'Enter') onChoose(this.middle);
      else return;
      e.preventDefault();
      this.redraw();
    });
    new ResizeObserver(() => this.redraw()).observe(canvas);
  }

  zoom(by: number, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2) {
    const before = this.toTown(x, y);
    this.scale = Math.min(ZOOM.most, Math.max(ZOOM.least, this.scale * by));
    const after = this.toTown(x, y);
    this.middle = { x: this.middle.x + before.x - after.x, z: this.middle.z + before.z - after.z };
    this.redraw();
  }

  /** Shows a route. With `fit`, all of it comes into the picture. */
  show(shown: Shown, fit = false) {
    this.shown = shown;
    if (fit) this.fit();
    this.redraw();
  }

  lookAt(p: Point) {
    this.canvas.scrollIntoView({ block: "nearest" });
    this.middle = { x: p.x, z: p.z };
    this.scale = Math.max(this.scale, ZOOM.start);
    this.redraw();
  }

  private fit() {
    const { start, via, links } = this.shown;
    const points = [...(start ? [start] : []), ...via, ...links.flatMap((_, i) => this.routeLine(i))];
    if (!points.length) return;
    const [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    this.middle = { x: (left + right) / 2, z: (top + bottom) / 2 };
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.scale = Math.min(2.5, Math.max(ZOOM.least, Math.min((w - 60) / Math.max(1, right - left), (h - 60) / Math.max(1, bottom - top))));
  }

  private routeLine(index: number) {
    const { links, start, via } = this.shown;
    const { path } = links[index];
    const end = via.at(-1);
    const from = index === 0 && start ? path.project(start).along : 0;
    const to = index === links.length - 1 && end ? path.project(end).along : path.length;
    return path.section(from, to);
  }

  private drag(e: PointerEvent) {
    const before = this.pointers.get(e.pointerId);
    if (!before) return;
    const now = { x: e.offsetX, y: e.offsetY };
    const others = [...this.pointers].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    this.pointers.set(e.pointerId, now);
    if (others.length) {
      // Two fingers zoom.
      const far = (p: { x: number; y: number }) => Math.hypot(p.x - others[0].x, p.y - others[0].y);
      this.moved = 99;
      return this.zoom(far(now) / Math.max(1, far(before)), (now.x + others[0].x) / 2, (now.y + others[0].y) / 2);
    }
    this.moved += Math.hypot(now.x - before.x, now.y - before.y);
    if (this.moved <= 5) return;
    this.middle = { x: this.middle.x - (now.x - before.x) / this.scale, z: this.middle.z - (now.y - before.y) / this.scale };
    this.redraw();
  }

  private toTown(x: number, y: number): Point {
    return { x: this.middle.x + (x - this.canvas.clientWidth / 2) / this.scale, z: this.middle.z + (y - this.canvas.clientHeight / 2) / this.scale };
  }

  private toScreen({ x, z }: Point) {
    return { x: (x - this.middle.x) * this.scale + this.canvas.clientWidth / 2, y: (z - this.middle.z) * this.scale + this.canvas.clientHeight / 2 };
  }

  redraw() {
    cancelAnimationFrame(this.request);
    this.request = requestAnimationFrame(() => this.draw());
  }

  private draw() {
    const { canvas, town, scale, middle, shown } = this;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w) return;
    const sharp = devicePixelRatio || 1;
    [canvas.width, canvas.height] = [Math.round(w * sharp), Math.round(h * sharp)];
    const c = canvas.getContext('2d')!;
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    c.fillStyle = COLORS.land;
    c.fillRect(0, 0, w, h);
    const reach = Math.hypot(w, h) / 2 / scale;
    c.save();
    c.translate(w / 2, h / 2);
    c.scale(scale, scale);
    c.translate(-middle.x, -middle.z);
    drawTown(c, town, middle, reach, COLORS, scale > 0.8 ? [...town.loaded.values()].flatMap((s) => s.blocks) : [], 1.3 / scale);
    // Fast roads are what one looks for on a large map.
    for (const road of town.network.roadsNear(middle, reach)) if (road.links.some(l => !l.closed && isFast(l))) drawLine(c, road.path.points, 2.2 / scale, FAST);
    c.globalAlpha = 0.8;
    shown.links.forEach((_, i) => drawLine(c, this.routeLine(i), Math.max(3.5, 5 / scale), BLUE));
    c.globalAlpha = 1;
    c.restore();
    if (scale > 0.7) this.drawNames(c);
    if (scale > 0.18) {
      c.font = 'bold 12px system-ui';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const labels: { x: number; y: number }[] = [];
      for (const mark of town.landmarksNear(middle, reach)) {
        if (mark.kind !== 'mall' && mark.kind !== 'university') continue;
        const at = this.toScreen(mark);
        if (labels.some(p => Math.abs(p.x - at.x) < 190 && Math.abs(p.y - at.y) < 20)) continue;
        labels.push(at);
        c.strokeStyle = '#fff';
        c.lineWidth = 4;
        c.fillStyle = mark.kind === 'mall' ? '#923466' : '#234c98';
        c.strokeText(mark.name, at.x, at.y, 182);
        c.fillText(mark.name, at.x, at.y, 182);
      }
    }
    shown.via.forEach((p, n) => this.pin(c, p, String(n + 1), BLUE));
    if (shown.start) this.pin(c, shown.start, 'S', GREEN);
  }

  private drawNames(c: CanvasRenderingContext2D) {
    c.font = '600 11px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const written: { x: number; y: number }[] = [];
    for (const { name, path } of this.town.network.roadsNear(this.middle, Math.hypot(this.canvas.clientWidth, this.canvas.clientHeight) / 2 / this.scale)) {
      if (!name || c.measureText(name).width > path.length * this.scale) continue;
      const place = path.pose(path.length / 2);
      const at = this.toScreen(place);
      if (written.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 70)) continue;
      written.push(at);
      const angle = place.heading - Math.PI / 2;
      c.save();
      c.translate(at.x, at.y);
      c.rotate(Math.cos(angle) < 0 ? angle + Math.PI : angle);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 3;
      c.strokeText(name, 0, 0);
      c.fillStyle = '#3f4d57';
      c.fillText(name, 0, 0);
      c.restore();
    }
  }

  /** A round pin with an arrow in the direction of travel */
  private pin(c: CanvasRenderingContext2D, p: Pose, text: string, color: string) {
    const { x, y } = this.toScreen(p);
    c.save();
    c.translate(x, y);
    c.rotate(p.heading);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, -19);
    c.lineTo(6, -9);
    c.lineTo(-6, -9);
    c.fill();
    c.restore();
    c.beginPath();
    c.arc(x, y, 10, 0, 7);
    c.fillStyle = color;
    c.strokeStyle = '#fff';
    c.lineWidth = 2;
    c.fill();
    c.stroke();
    c.fillStyle = '#fff';
    c.font = '700 11px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, x, y + 0.5);
    c.strokeStyle = INK;
  }
}

export type { SavedRoute };
