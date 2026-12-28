import { carPoint, forward, type CarState, type Vehicle } from '../car';
import { seeded } from '../random';
import type { ParkedCar, Town } from '../town';

/** A door of a parked car that opens to the road */
export interface Door extends Vehicle {
  car: ParkedCar;
  /** 0 is closed, 1 is open */
  open: number;
}

/** A door opens when the player is so many metres before it; it is this long and stays open for so many seconds. */
const DOOR = { from: 17, to: 24, length: 0.95, stays: 5, speed: 2.2 };

/** Doors of parked cars open now and then when somebody comes. */
export class Doors {
  readonly doors: (Door & { time: number; side: number })[] = [];
  private readonly asked = new Set<ParkedCar>();

  constructor(private readonly town: Town, private readonly seed: number, private readonly share: number) {}

  update(dt: number, player: CarState | null) {
    for (const door of this.doors) {
      door.time += dt;
      door.open = Math.min(1, Math.max(0, door.time < DOOR.stays ? door.open + dt * DOOR.speed : door.open - dt * DOOR.speed));
    }
    for (let n = this.doors.length - 1; n >= 0; n--) if (this.doors[n].time > DOOR.stays && !this.doors[n].open) this.doors.splice(n, 1);
    if (!player || !this.share || player.speed < 3) return;
    const f = forward(player.heading);
    for (const car of this.town.parkedNear(player, 30)) {
      const [dx, dz] = [car.x - player.x, car.z - player.z];
      const [ahead, right] = [dx * f.x + dz * f.z, dz * f.x - dx * f.z];
      if (ahead < DOOR.from || ahead > DOOR.to || Math.abs(right) > 5 || this.asked.has(car)) continue;
      this.asked.add(car);
      // The doors of cars in diagonal places do not reach the road.
      if (Math.abs(Math.cos(car.heading - player.heading)) < 0.9) continue;
      if (seeded(this.seed + Math.round(car.x * 13 + car.z * 29))() > this.share) continue;
      // The side of the car that looks to the road
      const g = forward(car.heading);
      const side = Math.sign(-dz * g.x + dx * g.z) || 1;
      const at = carPoint({ ...car, steer: 0, reverse: false }, 0.35, side * (car.size!.width / 2 + DOOR.length / 2));
      this.doors.push({ car, side, open: 0, time: 0, x: at.x, z: at.z, heading: car.heading, speed: 0, size: { length: 0.12, width: DOOR.length } });
    }
  }

  /** Doors that are in the way */
  get bodies(): Vehicle[] {
    return this.doors.filter((d) => d.open > 0.5);
  }
}
