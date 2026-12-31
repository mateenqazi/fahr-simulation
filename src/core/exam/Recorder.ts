import { sizeOf, type CarState } from '../car';
import type { TrafficCar } from '../traffic';
import { angleBetween, type Point, type Pose } from '../town';
import type { Fault } from './faults';
import type { Driver, Side } from './types';

/** Seconds between two frames, and seconds that are kept before and after a fault */
const EVERY = 0.1;
const BEFORE = 8;
const AFTER = 2;
/** Some drivers wait long, in a junction or after a look that came too early: seconds that are kept for them */
const LONGEST = 60;
/** Seconds before the end of such a look at which the scene begins */
const BEFORE_LOOK = 1.5;
/** Metres between two points of the whole way */
const STEP = 4;
/** Cars and people farther away than this do not matter for a fault. */
const NEAR = 80;

export interface RecordedCar extends Pose {
  speed?: number;
  length: number;
  width: number;
  signal: number;
}

/** Everything that matters at one moment of a drive */
export interface Frame extends Pose {
  time: number;
  /** m/s */
  speed: number;
  signal: Side;
  look: Side;
  mirror: boolean;
  /** With the number that each car has in the traffic */
  cars: ReadonlyMap<number, RecordedCar>;
  people: ReadonlyMap<number, Point>;
}

/** Writes down the way of a car, and for each fault the seconds around it. */
export class Recorder {
  /** The whole way */
  readonly track: Point[] = [];
  readonly scenes = new Map<Fault, Frame[]>();
  private recent: Frame[] = [];
  private readonly vehicleIds = new WeakMap<TrafficCar, number>();
  private nextVehicle = 0;
  /** The faults whose seconds afterwards are still missing */
  private open: Fault[] = [];
  private wait = 0;
  /** A short look between two frames is not lost. */
  private look: Side = 0;
  private mirror = false;
  /** Passengers come and go, so each one gets a number of its own, behind those of the pedestrians. */
  private readonly riders = new WeakMap<Point, number>();
  private nextRider = 1e6;

  update(dt: number, time: number, car: CarState, driver: Driver, cars: readonly TrafficCar[], people: readonly Point[], riders: readonly Point[] = []) {
    const last = this.track.at(-1);
    if (!last || Math.hypot(car.x - last.x, car.z - last.z) >= STEP) this.track.push({ x: car.x, z: car.z });
    this.look = driver.look || this.look;
    this.mirror ||= driver.mirror;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = EVERY;
    const isNear = (p: Point) => Math.hypot(p.x - car.x, p.z - car.z) < NEAR;
    for (const p of riders) if (!this.riders.has(p)) this.riders.set(p, this.nextRider++);
    const frame: Frame = {
      time, x: car.x, z: car.z, heading: car.heading, speed: car.speed, signal: driver.signal, look: this.look, mirror: this.mirror,
      cars: new Map(cars.flatMap((o) => (isNear(o) ? [[this.numberOf(o), { x: o.x, z: o.z, heading: o.heading, speed: o.speed, signal: o.signal, length: sizeOf(o).length, width: sizeOf(o).width }] as const] : []))),
      people: new Map([...people.map((p, n) => [n, p] as const), ...riders.map((p) => [this.riders.get(p)!, p] as const)].flatMap(([n, p]) => (isNear(p) ? [[n, { x: p.x, z: p.z }] as const] : []))),
    };
    this.look = 0;
    this.mirror = false;
    this.recent.push(frame);
    while (time - this.recent[0].time > LONGEST) this.recent.shift();
    this.open = this.open.filter((fault) => {
      if (time - fault.time > AFTER) return false;
      this.scenes.get(fault)!.push(frame);
      return true;
    });
  }

  get history(): readonly Frame[] { return this.recent; }

  /** The number of a car in the frames */
  numberOf(car: TrafficCar) {
    if (!this.vehicleIds.has(car)) this.vehicleIds.set(car, this.nextVehicle++);
    return this.vehicleIds.get(car)!;
  }

  /** Keeps the seconds before the fault. A look that came too early has to be among them. */
  mark(fault: Fault) {
    const { place, looked = Infinity } = fault;
    const from = Math.min(place.time - BEFORE, looked - BEFORE_LOOK);
    this.scenes.set(fault, this.recent.filter((f) => f.time >= from));
    this.open.push(fault);
  }
}

const mix = (a: number, b: number, share: number) => a + (b - a) * share;
function between<T extends Point>(a: T, b: T | undefined, share: number): T {
  // Do not interpolate across a respawn or a recording gap.
  if (!b || Math.hypot(b.x - a.x, b.z - a.z) > 6) return a;
  const place = { ...a, x: mix(a.x, b.x, share), z: mix(a.z, b.z, share) };
  if ('heading' in a && 'heading' in b) Object.assign(place, { heading: (a.heading as number) + angleBetween(a.heading as number, b.heading as number) * share });
  return place;
}

/** A recorded scene at any moment; between two frames, everybody moves evenly. */
export function frameAt(frames: readonly Frame[], time: number): Frame {
  const next = frames.findIndex((f) => f.time > time);
  if (next === 0) return frames[0];
  if (next < 0) return frames[frames.length - 1];
  const [a, b] = [frames[next - 1], frames[next]];
  const share = (time - a.time) / (b.time - a.time);
  const all = <T extends Point>(from: ReadonlyMap<number, T>, to: ReadonlyMap<number, T>) => new Map([...from].map(([n, p]) => [n, between(p, to.get(n), share)]));
  return { ...between(a, b, share), time, speed: mix(a.speed, b.speed, share), cars: all(a.cars, b.cars), people: all(a.people, b.people) };
}
