import { displayedKmh } from '../core/car/speed';
import { brakingExample } from '../core/exam/braking';
import { t } from '../i18n';
import { CAR, sizeOf, type Size } from '../core/car';
import { BEFORE_TURN, frameAt, stepsOn, type Exam, type Fault, type Frame } from '../core/exam';
import { exitsInRing, ringWay, isAllowed, laneAt, laneLine, lanePoint, lightState, paintedBand, type Barrier, type Block, type Link, type Point, type Pose, type Town } from '../core/town';
import { drawLine, drawPill, drawTown, type MapColors } from '../render/mapDrawing';

const COLORS: MapColors = { land: '#e7ebe4', block: '#cfd4d2', edge: '#bcc5c8', road: '#ffffff', zebra: '#8d999f', water: '#a6cbe6', forest: '#bfd6b6', park: '#d3e5c8' };
const INK = '#10202e';
const BLUE = '#144e8c';
const RED = '#c1121c';
const GREEN = '#1b7a3d';
const AMBER = '#8a5a00';
const GREY = '#5d696f';
const FONT = 'system-ui, sans-serif';

/** Free pixels around the whole route, and around a scene with its names */
const MARGIN = { whole: 36, scene: 50 };
/**
 * Pixels for each metre: at most for the whole route, and for one fault. A scene that does not fit goes below `least`
 * only for what matters, and never below `far`.
 */
const WHOLE = 3;
const CLOSE = { far: 1, least: 3, most: 8 };
/** Seconds for which the last picture of a replay stays */
const REST = 1.5;
/** While the car stands, the replay runs faster. */
const STANDING = { speed: 0.2, faster: 5 };
/** Seconds for which a look stays on the screen, and before it, in which the replay does not run faster: a short look would flash by. */
const LOOK = { stays: 1, ahead: 0.3 };
const PIN = 12;
/** Small cars are hard to see: the wider the scene, the larger they are drawn. */
const larger = (scale: number) => (scale < 2 ? 2 : scale < 5 ? 1.4 : 1);
const BLINK = 0.7;

interface Sight {
  /** The middle of the picture, in metres */
  x: number;
  z: number;
  scale: number;
}

/** Something on the road that belongs to a fault, with its name */
interface Mark extends Pose {
  text: string;
  color: string;
}

function boxOf(points: readonly Point[]) {
  const [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { x: (left + right) / 2, z: (top + bottom) / 2, w: right - left, h: bottom - top };
}

type Pixel = { x: number; y: number };

/** The nearest place for a pin that does not cover another one and lies in the picture */
function freePlace(at: Pixel, taken: readonly Pixel[], { clientWidth, clientHeight }: HTMLCanvasElement): Pixel {
  for (let ring = 0; ring < 6; ring++)
    for (let k = 0; k < Math.max(1, ring * 8); k++) {
      const angle = (k * Math.PI) / 4 / Math.max(1, ring);
      const p = { x: at.x + Math.sin(angle) * ring * 25, y: at.y - Math.cos(angle) * ring * 25 };
      if (p.x < PIN || p.y < PIN || p.x > clientWidth - PIN || p.y > clientHeight - PIN) continue;
      if (taken.every((t) => Math.hypot(t.x - p.x, t.y - p.y) > 2 * PIN)) return p;
    }
  return at;
}

const NAMES = { mirror: 'Mirror', signal: 'Signal', shoulder: 'Shoulder' };
/** The places before a turn for the mirror, the signal and the shoulder check */
export function stepsBefore({ id, place: { link, x, z, exit } }: Fault): Mark[] {
  if (!BEFORE_TURN.has(id) || id === 'forbiddenTurn' || id === 'turnLane' || id === 'signalWrong') return [];
  const lane = laneAt(link, link.path.project({ x, z }).right);
  const marks = stepsOn(link).map(({ step, along }) => ({ text: NAMES[step], color: GREEN, ...lanePoint(link, along, lane) }));
  if (!link.to.round) return marks;
  // In a roundabout, the signal and the shoulder check come only before the exit.
  const { way, signal, leave } = ringWay(link, exit ?? exitsInRing(link)[0]);
  const into = Math.max(signal, Math.min(leave / 2, 7));
  return [marks[0], { ...marks[1], ...way.pose(into) }, { ...marks[2], ...way.pose(Math.max((into + leave) / 2, leave - 4)) }];
}

/** A map on the result page: the whole route with a pin for each fault, or the replay of one fault. */
export class FaultMap {
  private readonly context: CanvasRenderingContext2D;
  /** The town does not change while a replay runs: it is drawn once. */
  private readonly ground = document.createElement('canvas');
  private exam: Exam | null = null;
  private fault: Fault | null = null;
  private frames: readonly Frame[] = [];
  /** The right places for the steps before a turn, and the place of a look that came too early */
  private steps: readonly Mark[] = [];
  private look: readonly Mark[] = [];
  private sight: Sight = { x: 0, z: 0, scale: 1 };
  private pins: { fault: Fault; x: number; y: number }[] = [];
  private playing = false;
  private example?: ReturnType<typeof brakingExample>;
  private comparing = false;
  slow = false;

  get canCompare() { return !!this.example; }

  compare(enabled: boolean) {
    this.comparing = enabled && !!this.example;
    if (this.comparing) this.clock = Math.max(0, this.example!.start - this.frames[0].time - .5);
    this.draw();
  }

  stepFrame(direction: -1 | 1) {
    if (!this.frames.length) return;
    const time = this.frames[0].time + this.clock;
    const frames = direction === 1 ? this.frames : [...this.frames].reverse();
    const next = frames.find(f => (f.time - time) * direction > .0001);
    this.clock = next ? next.time - this.frames[0].time : direction === 1 ? this.duration : 0;
    this.play(false);
  }
  /** Seconds since the beginning of the scene */
  private clock = 0;
  private last = 0;
  private request = 0;

  constructor(private readonly canvas: HTMLCanvasElement, onChoose: (fault: Fault) => void) {
    this.context = canvas.getContext('2d')!;
    const pinAt = (e: MouseEvent) => this.pins.find((p) => Math.hypot(p.x - e.offsetX, p.y - e.offsetY) < PIN + 4);
    canvas.addEventListener('click', (e) => {
      const pin = pinAt(e);
      if (pin) onChoose(pin.fault);
    });
    canvas.addEventListener('mousemove', (e) => (canvas.style.cursor = pinAt(e) ? 'pointer' : ''));
    new ResizeObserver(() => this.exam && this.show(this.fault, true)).observe(canvas);
  }

  get isPlaying() {
    return this.playing;
  }

  open(exam: Exam) {
    this.exam = exam;
  }

  close() {
    cancelAnimationFrame(this.request);
    this.exam = this.fault = null;
    this.playing = false;
  }

  togglePlaying() {
    if (!this.fault) return false;
    this.play(!this.playing);
    return this.playing;
  }

  /** Shows one fault, or with null the whole route. With `keep`, the replay goes on where it was. */
  show(fault: Fault | null, keep = false) {
    const { canvas, exam } = this;
    if (!exam || !canvas.clientWidth) return;
    const time = (this.frames[0]?.time ?? 0) + this.clock;
    this.fault = fault;
    this.frames = (fault && exam.recorder.scenes.get(fault)) || [];
    this.steps = fault ? stepsBefore(fault) : [];
    this.look = fault ? this.lookOf(fault) : [];
    this.pins = [];
    const sharp = devicePixelRatio || 1;
    for (const c of [canvas, this.ground]) {
      c.width = Math.round(canvas.clientWidth * sharp);
      c.height = Math.round(canvas.clientHeight * sharp);
    }
    this.sight = fault ? this.sightOf(fault) : this.wholeRoute(exam);
    // A long scene begins where the car comes into the picture.
    const first = this.frames.findIndex((f) => this.isVisible(f));
    this.frames = this.frames.slice(Math.max(0, first));
    this.example = fault?.decision && brakingExample(fault.id, fault.place.time, fault.decision.grip, this.frames);
    if (!keep) this.comparing = false;
    this.drawGround(exam.town, [...exam.town.loaded.values()].flatMap((s) => s.blocks));
    if (fault) void this.addHouses(exam.town, fault);
    if (keep) {
      this.clock = Math.max(0, time - (this.frames[0]?.time ?? time));
      return this.draw();
    }
    // Without moving pictures, the scene begins at the fault itself.
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.clock = isCalm && fault && this.frames.length ? Math.max(0, fault.place.time - this.frames[0].time) : 0;
    this.play(!!fault && !isCalm);
  }

  /** Houses far behind the driver are not loaded any more. */
  private async addHouses(town: Town, fault: Fault) {
    const blocks = await town.blocksNear(this.sight, this.reach);
    if (this.fault !== fault || !blocks.length) return;
    this.drawGround(town, blocks);
    this.draw();
  }

  private play(on: boolean) {
    cancelAnimationFrame(this.request);
    this.playing = on && this.frames.length > 1;
    this.last = performance.now();
    this.draw();
    if (this.playing) this.request = requestAnimationFrame(this.step);
  }

  private readonly step = (now: number) => {
    this.clock += Math.min(0.1, Math.max(0, now - this.last) / 1000) * (this.slow ? .25 : !this.comparing && this.isBoring() ? STANDING.faster : 1);
    this.last = now;
    const end = this.comparing && this.example ? Math.max(this.duration, this.example.stop - this.frames[0].time) : this.duration;
    if (this.clock > end + REST) this.clock = 0;
    this.draw();
    this.request = requestAnimationFrame(this.step);
  };

  /** The car stands, and the driver does not look anywhere. */
  private isBoring() {
    if (this.clock >= this.duration) return false;
    const time = this.frames[0].time + this.clock;
    if (Math.abs(frameAt(this.frames, time).speed) >= STANDING.speed) return false;
    return !this.frames.some((f) => (f.mirror || f.look) && f.time > time - LOOK.stays && f.time < time + LOOK.ahead);
  }

  private get duration() {
    return this.frames.length ? this.frames[this.frames.length - 1].time - this.frames[0].time : 0;
  }

  /** Metres from the middle of the picture to its corners */
  private get reach() {
    return Math.hypot(this.canvas.clientWidth, this.canvas.clientHeight) / 2 / this.sight.scale;
  }

  /** Shows all points. In a very small picture, the margin is smaller: some room for the map always remains. */
  private fit(points: readonly Point[], margin: number, most: number): Sight {
    const { x, z, w, h } = boxOf(points);
    const { clientWidth, clientHeight } = this.canvas;
    const scale = (pixels: number, metres: number) => (pixels - 2 * Math.min(margin, pixels / 4)) / Math.max(metres, 1);
    return { x, z, scale: Math.min(most, scale(clientWidth, w), scale(clientHeight, h)) };
  }

  private wholeRoute({ recorder, faults }: Exam) {
    return this.fit([...recorder.track, ...faults.map((f) => f.place)], MARGIN.whole, WHOLE);
  }

  private sightOf(fault: Fault): Sight {
    const { place } = fault;
    const needed = [place, ...this.steps, ...this.otherCar(fault)];
    const sight = this.fit([...this.frames, ...needed], MARGIN.scene, CLOSE.most);
    if (sight.scale >= CLOSE.least) return sight;
    // A long scene does not fit: then only what matters for the fault is sure to be in the picture, and an early look if possible.
    const smaller = [[...needed, ...this.look], needed].map((points) => this.fit(points, MARGIN.scene, CLOSE.least));
    return smaller.find(({ scale }) => scale >= CLOSE.far) ?? { x: place.x, z: place.z, scale: CLOSE.least };
  }

  /** The way of the other car, in the seconds just before and after the fault */
  private otherCar({ other, place }: Fault): Point[] {
    if (other === undefined) return [];
    return this.frames.flatMap(({ time, cars }) => (Math.abs(time - place.time) < 1 && cars.get(other)) || []);
  }

  /** Where the driver was at a look that came too early; none if the recorder has forgotten it already */
  private lookOf({ looked }: Fault): Mark[] {
    if (looked === undefined || !this.frames.length || looked < this.frames[0].time) return [];
    const { x, z, heading } = frameAt(this.frames, looked);
    return [{ text: 'Your look', color: AMBER, x, z, heading }];
  }

  private toScreen({ x, z }: Point) {
    const { sight, canvas } = this;
    return { x: (x - sight.x) * sight.scale + canvas.clientWidth / 2, y: (z - sight.z) * sight.scale + canvas.clientHeight / 2 };
  }

  private isVisible(p: Point) {
    const { x, y } = this.toScreen(p);
    return x > 0 && y > 0 && x < this.canvas.clientWidth && y < this.canvas.clientHeight;
  }

  /** From now on, the drawing is in metres. */
  private inMetres(c: CanvasRenderingContext2D, draw: () => void) {
    const { scale, x, z } = this.sight;
    c.save();
    c.translate(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2);
    c.scale(scale, scale);
    c.translate(-x, -z);
    draw();
    c.restore();
  }

  private drawGround(town: Town, blocks: Block[]) {
    const c = this.ground.getContext('2d')!;
    const { clientWidth, clientHeight } = this.canvas;
    const sharp = this.ground.width / clientWidth;
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    c.fillStyle = COLORS.land;
    c.fillRect(0, 0, clientWidth, clientHeight);
    const isClose = !!this.fault;
    this.inMetres(c, () => {
      drawTown(c, town, this.sight, this.reach, COLORS, isClose || this.sight.scale > 0.8 ? blocks : [], 3 / this.sight.scale);
      if (!isClose) return;
      this.drawLines(c, town);
      for (const car of town.parkedNear(this.sight, this.reach)) this.drawCar(c, car, sizeOf(car), '#9aa5aa');
      for (const barrier of town.barriers) this.drawBarrier(c, barrier);
    });
    if (isClose) this.drawNames(c, town);
  }

  /** Centre lines, lane lines, stop lines and signs */
  private drawLines(c: CanvasRenderingContext2D, town: Town) {
    c.lineCap = 'butt';
    for (const { path, links: [there, back], oneway, plain } of town.network.roadsNear(this.sight, this.reach)) {
      const [from, to] = [there.from.reach + 1, path.length - there.to.reach - 1];
      const along = (right: number) => {
        const points: Point[] = [];
        for (let s = from; s < to; s += 3) points.push(path.beside(s, right));
        return [...points, path.beside(to, right)];
      };
      if (to <= from) continue;
      const isWide = there.lanes.length > 1;
      c.setLineDash([3, 3]);
      if (isWide) for (const right of oneway ? [laneLine(there)] : [-laneLine(back), laneLine(there)]) drawLine(c, along(right), 0.2, '#9aa5aa');
      if (isWide) c.setLineDash([]);
      if (!oneway && !plain) drawLine(c, along(0), isWide ? 0.45 : 0.2, '#7f8b91');
      for (const [n, link] of [there, back].entries()) {
        const band = paintedBand(link);
        c.setLineDash(band?.isSolid ? [] : [1, 1]);
        if (band) drawLine(c, along(n ? -band.from : band.from), 0.2, '#9aa5aa');
      }
      c.setLineDash([]);
      for (const link of [there, back]) if (link && isAllowed(link)) this.drawControl(c, link);
    }
  }

  /** A red and white board across the street */
  private drawBarrier(c: CanvasRenderingContext2D, { x, z, heading, width }: Barrier) {
    const [dx, dz] = [(Math.cos(heading) * width) / 2, (Math.sin(heading) * width) / 2];
    const board = [{ x: x - dx, z: z - dz }, { x: x + dx, z: z + dz }];
    c.lineCap = 'butt';
    drawLine(c, board, 1.2, INK);
    drawLine(c, board, 0.8, '#ffffff');
    c.setLineDash([0.8, 0.8]);
    drawLine(c, board, 0.8, RED);
    c.setLineDash([]);
  }

  private drawControl(c: CanvasRenderingContext2D, link: Link) {
    const { control } = link.arrival;
    if (!['stop', 'yield', 'light'].includes(control)) return;
    const { half, oneway } = link.road;
    const end = link.path.length - link.to.reach - 0.4;
    c.setLineDash(control === 'yield' ? [0.8, 0.5] : []);
    drawLine(c, [link.path.beside(end, oneway ? -half : 0), link.path.beside(end, half)], 0.6, GREY);
    c.setLineDash([]);
    if (control === 'light') return;
    const { x, z } = link.path.beside(end, half + 2.2);
    const corners = control === 'stop' ? 8 : 3;
    c.beginPath();
    for (let k = 0; k < corners; k++) {
      const angle = control === 'stop' ? ((k + 0.5) * Math.PI) / 4 : Math.PI / 2 + (k * Math.PI * 2) / 3;
      c.lineTo(x + Math.cos(angle) * 1.5, z + Math.sin(angle) * 1.5);
    }
    c.closePath();
    c.fillStyle = control === 'stop' ? RED : '#ffffff';
    c.strokeStyle = control === 'stop' ? '#ffffff' : RED;
    c.lineWidth = 0.4;
    c.fill();
    c.stroke();
  }

  private drawNames(c: CanvasRenderingContext2D, town: Town) {
    c.font = `600 12px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const written: { x: number; y: number }[] = [];
    for (const { name, path } of town.network.roadsNear(this.sight, this.reach)) {
      if (!name || c.measureText(name).width > path.length * this.sight.scale) continue;
      const place = path.pose(path.length / 2);
      const { x, y } = this.toScreen(place);
      if (x < 0 || y < 0 || x > this.canvas.clientWidth || y > this.canvas.clientHeight || written.some((w) => Math.hypot(w.x - x, w.y - y) < 60)) continue;
      written.push({ x, y });
      let angle = place.heading - Math.PI / 2;
      if (Math.cos(angle) < -0.01) angle += Math.PI;
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 4;
      c.strokeText(name, 0, 0);
      c.fillStyle = '#4b5a64';
      c.fillText(name, 0, 0);
      c.restore();
    }
  }

  private draw() {
    const { context: c, exam, fault, ground, canvas } = this;
    if (!exam) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(ground, 0, 0);
    const sharp = canvas.width / canvas.clientWidth;
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    if (fault) this.drawScene(c, fault);
    else this.drawRoute(c, exam);
  }

  private drawRoute(c: CanvasRenderingContext2D, { recorder: { track }, faults }: Exam) {
    this.inMetres(c, () => {
      c.lineCap = c.lineJoin = 'round';
      drawLine(c, track, 4 / this.sight.scale, BLUE);
    });
    const start = track[0] && this.toScreen(track[0]);
    if (start) this.label(c, start.x, start.y + 18, 'Start', BLUE);
    this.pins = [];
    const taken = start ? [{ x: start.x - 10, y: start.y + 18 }, { x: start.x + 10, y: start.y + 18 }] : [];
    const places = faults.map((f) => this.toScreen(f.place));
    for (const place of places) {
      const at = freePlace(place, taken, this.canvas);
      taken.push(at);
      this.pins.push({ fault: faults[this.pins.length], ...at });
      // A line leads from the pin to the real place.
      c.beginPath();
      c.moveTo(place.x, place.y);
      c.lineTo(at.x, at.y);
      c.strokeStyle = INK;
      c.lineWidth = 1.5;
      c.stroke();
    }
    this.pins.forEach((pin, n) => this.pin(c, pin, n + 1, pin.fault.serious));
  }

  private pin(c: CanvasRenderingContext2D, { x, y }: { x: number; y: number }, number: number, serious: boolean) {
    c.beginPath();
    c.arc(x, y, PIN, 0, 2 * Math.PI);
    c.fillStyle = serious ? RED : AMBER;
    c.strokeStyle = '#ffffff';
    c.lineWidth = 2;
    c.fill();
    c.stroke();
    c.fillStyle = '#ffffff';
    c.font = `700 12px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(number), x, y + 0.5);
  }

  /** Words on a coloured plate, with their middle at this place */
  private label(c: CanvasRenderingContext2D, x: number, y: number, text: string, color: string) {
    text = t(text);
    c.font = `600 12px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = c.measureText(text).width + 14;
    drawPill(c, x - w / 2, y - 10, w, 20, 10, color);
    c.fillStyle = '#ffffff';
    c.fillText(text, x, y + 0.5);
  }

  private drawScene(c: CanvasRenderingContext2D, fault: Fault) {
    const { frames, exam } = this;
    const { place } = fault;
    const now = frames.length ? frameAt(frames, frames[0].time + Math.min(this.clock, this.duration)) : null;
    this.inMetres(c, () => {
      c.lineCap = c.lineJoin = 'round';
      if (frames.length > 1) drawLine(c, frames, 0.7, 'rgba(20, 78, 140, 0.4)');
      if (!now) return;
      for (const node of exam!.town.network.nodesNear(this.sight, this.reach))
        for (const { in: link } of node.arms) if (isAllowed(link) && link.arrival.control === 'light') this.drawLight(c, link, now.time);
      for (const { x, z } of now.people.values()) {
        c.beginPath();
        c.arc(x, z, 0.7, 0, 2 * Math.PI);
        c.fillStyle = '#7a2f8f';
        c.fill();
      }
      const by = larger(this.sight.scale);
      const blinks = now.time % BLINK < BLINK / 2;
      for (const [n, car] of now.cars) this.drawCar(c, car, car, n === fault.other ? INK : GREY, by, blinks ? car.signal : 0);
      this.drawCar(c, now, CAR, BLUE, by, blinks ? now.signal : 0);
      const alternative = this.comparing && this.example?.pose(frames[0].time + this.clock);
      if (alternative) this.drawCar(c, alternative, CAR, GREEN, by);
    });
    this.drawMarks(c, place.link.road.half);
    const other = fault.other !== undefined && now?.cars.get(fault.other);
    if (other) {
      const { x, y } = this.toScreen(other);
      this.label(c, x, y - 24, fault.id === 'giveWay' ? 'Had priority' : '●', INK);
    }
    const at = this.toScreen(place);
    // While the car is there, the ring grows.
    const near = now ? Math.max(0, 1 - Math.abs(now.time - place.time) / 0.6) : 0;
    c.beginPath();
    c.arc(at.x, at.y, 18 + 8 * near, 0, 2 * Math.PI);
    c.strokeStyle = fault.serious ? RED : AMBER;
    c.lineWidth = 3;
    c.stroke();
    // The number stands on the left of the driver; the marks are on the right.
    this.pin(c, { x: at.x - Math.cos(place.heading) * 34, y: at.y - Math.sin(place.heading) * 34 }, exam!.faults.indexOf(fault) + 1, fault.serious);
    if (now) this.drawActions(c, now);
  }

  /** Points on the road. Their names stand beside it, on the right of the driver, and never on each other. */
  private drawMarks(c: CanvasRenderingContext2D, half: number) {
    const { clientWidth, clientHeight } = this.canvas;
    const names: Pixel[] = [];
    for (const mark of [...this.steps, ...this.look]) {
      const { x, y } = this.toScreen(mark);
      const [dx, dy] = [Math.cos(mark.heading), Math.sin(mark.heading)];
      const far = (half + 2) * this.sight.scale;
      const name = { x: x + dx * (far + 20), y: y + dy * (far + 8) };
      while (names.some((n) => Math.abs(n.x - name.x) < 66 && Math.abs(n.y - name.y) < 22)) {
        name.x += dx * 22;
        name.y += dy * 22;
      }
      names.push(name);
      name.x = Math.min(clientWidth - 36, Math.max(36, name.x));
      name.y = Math.min(clientHeight - 12, Math.max(12, name.y));
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(name.x, name.y);
      c.strokeStyle = mark.color;
      c.lineWidth = 1.5;
      c.stroke();
      c.beginPath();
      c.arc(x, y, 5, 0, 2 * Math.PI);
      c.fillStyle = mark.color;
      c.fill();
      this.label(c, name.x, name.y, mark.text, mark.color);
    }
  }

  private drawLight(c: CanvasRenderingContext2D, link: Link, time: number) {
    const state = lightState(link.arrival, time);
    const { x, z } = link.path.beside(link.path.length - link.to.reach, link.road.half + 2);
    c.beginPath();
    c.arc(x, z, 1.2, 0, 2 * Math.PI);
    c.fillStyle = state === 'green' ? '#1fa34a' : state === 'yellow' ? '#f0b400' : '#e0261b';
    c.strokeStyle = INK;
    c.lineWidth = 0.4;
    c.fill();
    c.stroke();
  }

  /** `signal` is the side on which the lamps are lit now. */
  private drawCar(c: CanvasRenderingContext2D, { x, z, heading }: Pose, { length, width }: Size, color: string, by = 1, signal = 0) {
    c.save();
    c.translate(x, z);
    c.rotate(heading);
    c.scale(by, by);
    c.fillStyle = color;
    c.strokeStyle = '#ffffff';
    c.lineWidth = 0.25;
    c.beginPath();
    c.roundRect(-width / 2, -length / 2, width, length, 0.5);
    c.fill();
    c.stroke();
    // The windscreen shows where the front is.
    c.fillStyle = '#cfe4f5';
    c.fillRect(-width / 2 + 0.25, -length / 2 + length * 0.22, width - 0.5, length * 0.16);
    if (signal) {
      c.fillStyle = '#ff9a00';
      for (const end of [-1, 1]) {
        c.beginPath();
        c.arc((signal * width) / 2, (end * length) / 2.3, 0.5, 0, 2 * Math.PI);
        c.fill();
      }
    }
    c.restore();
  }

  /** What the driver does at this moment, in the lower left corner */
  private drawActions(c: CanvasRenderingContext2D, { time, speed, signal }: Frame) {
    const looks = [
      ['Mirror', this.lastLook(time, (f) => f.mirror)],
      ['Shoulder left', this.lastLook(time, (f) => f.look < 0)],
      ['Shoulder right', this.lastLook(time, (f) => f.look > 0)],
    ] as const;
    const actions = [
      { text: `${displayedKmh(speed)} km/h`, color: INK, share: 1 },
      ...(signal ? [{ text: t(signal < 0 ? 'Signal left' : 'Signal right'), color: '#a85f00', share: 1 }] : []),
      ...looks.flatMap(([text, share]) => (share > 0 ? [{ text: t(text), color: BLUE, share }] : [])),
    ];
    c.font = `600 12px ${FONT}`;
    let x = 10;
    for (const { text, color, share } of actions) {
      const w = c.measureText(text).width + 14;
      c.globalAlpha = share;
      this.label(c, x + w / 2, this.canvas.clientHeight - 20, text, color);
      x += w + 6;
    }
    c.globalAlpha = 1;
  }

  /** How strongly the name of a look is drawn: 1 while the driver looks there, then less for a moment, so that also a short one can be read. */
  private lastLook(time: number, isThere: (frame: Frame) => boolean) {
    let since = Infinity;
    for (const frame of this.frames) if (frame.time <= time && isThere(frame)) since = time - frame.time;
    return since > LOOK.stays ? 0 : 1 - (0.6 * since) / LOOK.stays;
  }
}
