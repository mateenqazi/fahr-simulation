import type { CarState, Vehicle } from '../car';
import type { Point, Town } from '../town';
import { Doors } from './Doors';
import { Obstructions, type Obstruction } from './obstructions';
import { SHARE, type HazardSettings } from './settings';

export { detourAt, isNarrowable, obstructionOn, RAMP, type Obstruction, type ObstructionKind } from './obstructions';
export { carsFor, daytimeAt, densityAt, SHARE, SPECIALS, WALKERS, type Density, type HazardSettings } from './settings';
export { tramExit, tramLinks } from './tram';
export type { Door } from './Doors';

/** Everything that stands in the way in one drive. The same seed gives the same places. */
export class Hazards {
  readonly obstructions: Obstructions;
  readonly doors: Doors;

  constructor(readonly town: Town, seed: number, readonly settings: HazardSettings, free: Point = town.start) {
    const share = SHARE[settings.density];
    this.obstructions = new Obstructions(town, seed, settings.hazards ? share.obstacle : 0, free);
    this.doors = new Doors(town, seed, settings.hazards ? share.door : 0);
  }

  update(dt: number, player: CarState | null) {
    this.doors.update(dt, player);
  }

  /** Everything near a place that a car can hit */
  bodiesNear(p: Point, radius = 14): { body: Vehicle; of: Obstruction | null }[] {
    const list: { body: Vehicle; of: Obstruction | null }[] = this.doors.bodies.map((body) => ({ body, of: null }));
    for (const of of this.obstructions.near(p, radius)) for (const body of of.bodies) list.push({ body, of });
    return list;
  }
}
