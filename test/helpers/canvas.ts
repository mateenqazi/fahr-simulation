import { vi } from 'vitest';

/** Something that was drawn, with its middle in pixels of the page */
export interface Drawn {
  kind: 'circle' | 'box' | 'line' | 'text';
  x: number;
  y: number;
  color: string;
  /** Radius of a circle in pixels */
  radius: number;
  text: string;
}

type State = { m: [number, number, number, number, number, number]; fillStyle: string; strokeStyle: string; globalAlpha: number };

/** Draws nothing, but notes what would be drawn and where. */
class FakeContext {
  drawn: Drawn[] = [];
  fillStyle = '';
  strokeStyle = '';
  globalAlpha = 1;
  lineWidth = 1;
  private m: State['m'] = [1, 0, 0, 1, 0, 0];
  private readonly saved: State[] = [];
  private points: [number, number][] = [];
  private shape: { kind: 'circle' | 'box'; radius: number } | null = null;

  private at(x: number, y: number): [number, number] {
    const [a, b, c, d, e, f] = this.m;
    return [a * x + c * y + e, b * x + d * y + f];
  }
  private note(kind: Drawn['kind'], x: number, y: number, color: string, more: Partial<Drawn> = {}) {
    if (this.globalAlpha > 0.05) this.drawn.push({ kind, x, y, color, radius: 0, text: '', ...more });
  }
  private get middle(): [number, number] {
    const [xs, ys] = [this.points.map((p) => p[0]), this.points.map((p) => p[1])];
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }

  save() { this.saved.push({ m: [...this.m], fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, globalAlpha: this.globalAlpha }); }
  restore() { Object.assign(this, this.saved.pop()); }
  setTransform(...m: State['m']) { this.m = m; }
  translate(x: number, y: number) { [this.m[4], this.m[5]] = this.at(x, y); }
  scale(x: number, y: number) { const [a, b, c, d, e, f] = this.m; this.m = [a * x, b * x, c * y, d * y, e, f]; }
  rotate(r: number) {
    const [a, b, c, d, e, f] = this.m;
    const [cos, sin] = [Math.cos(r), Math.sin(r)];
    this.m = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, e, f];
  }
  beginPath() { this.points = []; this.shape = null; }
  moveTo(x: number, y: number) { this.points.push(this.at(x, y)); }
  lineTo(x: number, y: number) { this.points.push(this.at(x, y)); }
  closePath() {}
  arc(x: number, y: number, r: number) { this.points.push(this.at(x, y)); this.shape = { kind: 'circle', radius: r * Math.hypot(this.m[0], this.m[1]) }; }
  roundRect(x: number, y: number, w: number, h: number) { this.points.push(this.at(x, y), this.at(x + w, y + h)); this.shape = { kind: 'box', radius: 0 }; }
  fill() { if (this.points.length) this.note(this.shape?.kind ?? 'box', ...this.middle, this.fillStyle, { radius: this.shape?.radius ?? 0 }); }
  stroke() { if (this.points.length) this.note(this.shape?.kind ?? 'line', ...this.middle, this.strokeStyle, { radius: this.shape?.radius ?? 0 }); }
  fillRect() {}
  drawImage() {}
  setLineDash() {}
  strokeText() {}
  measureText(text: string) { return { width: text.length * 7 }; }
  fillText(text: string, x: number, y: number) { this.note('text', ...this.at(x, y), this.fillStyle, { text }); }
}

export class FakeCanvas {
  width = 0;
  height = 0;
  readonly style = {};
  readonly context = new FakeContext();
  constructor(readonly clientWidth = 0, readonly clientHeight = 0) {}
  getContext() { return this.context; }
  addEventListener() {}
}

/** What the map on the result page needs from a browser. `advance` lets the replay run on by one picture and returns what it shows. */
export function fakePage(canvas: FakeCanvas, reducedMotion = false) {
  const others: FakeCanvas[] = [];
  let next: ((now: number) => void) | null = null;
  let now = 0;
  vi.stubGlobal('document', { createElement: () => { const c = new FakeCanvas(); others.push(c); return c; } });
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (step: (now: number) => void) => { next = step; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { next = null; });
  return {
    /** The town below the replay */
    get ground() { return others[0].context.drawn; },
    advance(seconds: number) {
      canvas.context.drawn = [];
      now += seconds * 1000;
      next?.(now);
      return canvas.context.drawn;
    },
  };
}
