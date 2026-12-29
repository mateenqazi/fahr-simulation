import type { TrafficCar } from '../traffic';
import { turnInto, type Link, type Town } from '../town';
import type { Evidence, Topic } from './topics';

export class Encounters {
  readonly counts: Evidence = {};
  private readonly seen = new WeakSet<TrafficCar>();
  private last?: Link;
  private along = 0;
  private next = 0;
  private inCircle = false;

  add(topic: Topic) {
    this.counts[topic] = (this.counts[topic] ?? 0) + 1;
  }

  exit(before: Link, after: Link) {
    const { control } = before.arrival;
    if (control === 'light' || control === 'stop' || control === 'yield') this.add(control);
    if (control === 'right') this.add('rightFirst');
    if (before.to.round && !this.inCircle) this.add('roundabout');
    this.inCircle = !!before.to.round;
    if (before.to.round || control === 'bend') return;
    const turn = turnInto(before, after);
    if (turn === 'left' || turn === 'right') {
      this.add(turn);
      this.add('observation');
    }
  }

  sample(time: number, town: Town, cars: readonly TrafficCar[], car: { x: number; z: number; heading: number; speed: number }) {
    if (time < this.next) return;
    this.next = time + 0.25;
    for (const other of cars) {
      if (this.seen.has(other) || !(other.model === 'cyclist' || other.isServing)) continue;
      if (Math.hypot(car.x - other.x, car.z - other.z) > (other.model === 'cyclist' ? 15 : other.size.length / 2 + 15)) continue;
      this.seen.add(other);
      this.add(other.model === 'cyclist' ? 'cyclist' : other.isOnRails ? 'tram' : 'bus');
    }
    const { link, along } = town.network.linkOf(car, car.heading);
    if (car.speed > 0.5 && link !== this.last) {
      if (link.lanes.length > 1) this.add('lanes');
      const limit = town.network.limitAt(car);
      if (limit === 30) this.add('zone30');
      if (limit >= 70) this.add('fast');
    }
    if (link === this.last && along > this.along && along - this.along < 20) {
      for (const crossing of town.crossingsNear(car, 22)) {
        if (crossing.road !== link.road) continue;
        const s = link === link.road.links[0] ? crossing.metres : link.path.length - crossing.metres;
        if (this.along < s && s <= along) this.add('zebra');
      }
    }
    if (car.speed > 0.5) {
      this.last = link;
      this.along = along;
    }
  }
}
