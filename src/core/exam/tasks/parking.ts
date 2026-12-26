import { CAR, CAR_MODELS, corners, type CarState } from '../../car';
import { angleBetween, type Point, type Town } from '../../town';
import type { FaultId } from '../faults';
import type { Text } from '../types';
import { Task, type Site, type TaskInput } from './types';

/** Seconds that the car has to stand in its place */
const STILL = 2;
/** Metres past the place after which the driver has missed it */
const MISSED = 34;

/** Length of the gap in metres: the car and 3.2 metres for steering */
const GAP = CAR.length + 3.2;
/** The largest space to the kerb in metres, and the largest angle in radians */
const PARALLEL = { kerb: 0.45, angle: 0.12 };

abstract class Parking extends Task {
  private still = 0;

  protected abstract isIn(car: CarState): boolean;
  protected abstract describe(car: CarState): string;

  protected check({ dt, car }: TaskInput) {
    this.still = Math.abs(car.speed) < 0.05 && this.isIn(car) ? this.still + dt : 0;
    if (this.still >= STILL) return this.finish(this.describe(car));
    if (this.past(car) > MISSED) this.fail('You drove past the parking space.');
  }
}

/** Backwards into a gap between two cars beside the kerb */
export class ParallelParking extends Parking {
  readonly id = 'parallel';
  readonly intro: Text = { de: 'Bitte parken Sie hinter dem nächsten parkenden Auto rückwärts in die Lücke ein.', en: 'Please reverse into the gap behind the next parked car on the right.' };
  override readonly parked = [1, -1].map((side) => {
    const model = side > 0 ? 'hatchback' as const : 'estate' as const;
    const size = CAR_MODELS[model];
    const { link, along } = this.site;
    return { ...link.path.beside(along + side * (GAP + size.length) / 2, link.road.half - 0.14 - size.width / 2), speed: 0, size, model };
  });
  override readonly target = [[-1, 0.05], [1, 0.05], [1, 2.15], [-1, 2.15]].map(([end, in_]) => {
    const { x, z } = this.site.link.path.beside(this.site.along + (end * GAP) / 2, this.site.link.road.half - in_);
    return { x, z };
  });

  private kerbOf(car: CarState) {
    return this.site.link.road.half - this.site.link.path.project(car).right - CAR.width / 2;
  }

  protected isIn(car: CarState) {
    const { link } = this.site;
    const past = this.past(car);
    const angle = Math.abs(angleBetween(link.path.pose(this.site.along).heading, car.heading));
    const gap = this.kerbOf(car);
    return Math.abs(past) < (GAP - CAR.length) / 2 && gap > -0.05 && gap < PARALLEL.kerb && angle < PARALLEL.angle;
  }

  protected describe(car: CarState) {
    return `Parked ${Math.round(Math.max(0, this.kerbOf(car)) * 100)} cm from the kerb in ${Math.round(this.clock)} seconds.`;
  }
}

/** A bay beside the road at a right angle to it */
export const BAY = { width: 2.8, depth: 4.9 };

export class BayParking extends Parking {
  readonly id = 'bay';
  readonly intro: Text = { de: 'Bitte parken Sie in die markierte Parklücke auf der rechten Seite ein, vorwärts oder rückwärts.', en: 'Please park in the marked bay on the right, forwards or backwards.' };
  override readonly target: Point[] = bayAt(this.site);

  /** The bay lies behind the kerb: driving over it is part of the exercise. */
  override excuses(id: FaultId) {
    return super.excuses(id) || (this.state === 'active' && (id === 'kerb' || id === 'offRoad'));
  }

  private inside(p: Point) {
    const { link, along } = this.site;
    const { along: at, right } = link.path.project(p);
    return Math.abs(at - along) < BAY.width / 2 + 0.05 && right > link.road.half - 0.25 && right < link.road.half + BAY.depth + 0.1;
  }

  protected isIn(car: CarState) {
    return corners(car).every((p) => this.inside(p));
  }

  protected describe() {
    return `Parked inside the lines in ${Math.round(this.clock)} seconds.`;
  }
}

function bayAt({ link, along }: Site): Point[] {
  const { half } = link.road;
  return [[-1, 0], [1, 0], [1, BAY.depth], [-1, BAY.depth]].map(([end, deep]) => {
    const { x, z } = link.path.beside(along + (end * BAY.width) / 2, half + deep);
    return { x, z };
  });
}

/** Is there room for a bay, without houses? */
export function hasRoomForBay(town: Town, { link, along }: Site) {
  for (let s = -BAY.width; s <= BAY.width; s += 0.7)
    for (let d = 0.5; d <= BAY.depth; d += 0.7) if (town.hitsBuilding(link.path.beside(along + s, link.road.half + d))) return false;
  return true;
}
