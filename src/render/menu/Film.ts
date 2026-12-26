import { area, isSpecial, sizeOf, type Vehicle } from '../../core/car';
import { angleBetween, exitsOf, isAllowed, lightState, type Link, type Point, type Pose, type Town } from '../../core/town';
import type { TrafficCar } from '../../core/traffic';
import { KERB_SECONDS, RIDES, Shot, STREET_SECONDS, type ShotKind, type Sight, type Spot } from './shots';

/** The order of the shots. A shot for which there is no good place now is left out. */
const ORDER: readonly ShotKind[] = ['chase', 'kerb', 'rise', 'wheel', 'street', 'lead', 'pass', 'kerb', 'chase', 'wheel', 'rise', 'pass', 'lead'];
/** The film stays so close to the start, in metres: only there, all streets are built. */
const NEAR = 260;
/** Seconds between two looks into the future of a shot, and the shortest shot */
const TRY = 0.4;
const SHORTEST = 4.2;
/** Seconds in which the picture gets dark at the end of a shot, and light again */
const FADE = { out: 0.4, in: 0.55 };
/** Seconds after which a camera leaves a car that stands */
const PATIENCE = 2.6;
/** Metres up to which the bank towers can be seen */
const TOWERS_FROM = 2600;

export interface FilmFrame extends Sight {
  /** 0 is dark, 1 the full picture */
  light: number;
  /** The car that is followed; it is drawn as the car of the player. */
  star: TrafficCar | null;
  /** The first picture of a shot: nothing goes on from the picture before. */
  isCut: boolean;
  /** Set when the camera is high: the place around which shadows are needed far away */
  wide: Point | null;
}

/** Where all others are after some seconds */
type Future = Vehicle[][];

/**
 * The film behind the menu. It follows cars of the traffic: they already keep to the lanes, lights and each other, so the
 * followed car never drives through somebody. Before each shot, the film tries out where car and camera will be, and takes
 * the best car whose camera stays free of houses, trees and other cars.
 */
export class Film {
  private shot: Shot | null = null;
  private star: TrafficCar | null = null;
  /** The direction of the street without a star */
  private view: Pose | null = null;
  private next = 0;
  private standing = 0;
  private middle: Point | null = null;
  private last: TrafficCar | null = null;
  /** The loading screen fades into the first shot; it needs no other fade. */
  private isFirst = true;

  /** With `calm`, one camera stands still and there are no cuts, for people who do not like motion. */
  constructor(private readonly town: Town, private readonly calm = false, private readonly random: () => number = Math.random) {}

  get kind() {
    return this.shot?.kind ?? null;
  }

  /** The next picture. `cars` have already moved; `time` is the time of the traffic lights. */
  update(dt: number, time: number, cars: readonly TrafficCar[]): FilmFrame {
    const isGone = !!this.star && !cars.includes(this.star);
    let sight = this.shot && !isGone ? this.look(dt) : null;
    const isCut = !sight || this.isOver(dt, sight, cars);
    if (isCut) {
      this.choose(time, cars);
      sight = this.look(0);
    }
    const { shot, star } = this;
    const { seconds, time: at, kind } = shot!;
    const light = this.calm ? 1 : Math.min(this.isFirst ? 1 : at / FADE.in, (seconds - at) / FADE.out, 1);
    return { ...sight!, light: Math.max(0, light) ** 1.5, star, isCut, wide: kind === 'street' || kind === 'rise' ? this.middle : null };
  }

  private look(dt: number) {
    return this.shot!.move(this.calm ? 0 : dt, this.star ?? this.view!);
  }

  /** The end comes earlier when the car waits, or when something gets into the way of the camera. */
  private isOver(dt: number, { eye }: Sight, cars: readonly TrafficCar[]) {
    const { shot, star } = this;
    if (this.calm) return false;
    if (shot!.time >= shot!.seconds) return true;
    if (!star) return false;
    const end = (seconds: number) => (shot!.seconds = Math.min(shot!.seconds, shot!.time + seconds));
    this.standing = star.speed < 0.5 ? this.standing + dt : 0;
    if (this.standing > PATIENCE) end(FADE.out);
    const others = cars.filter((c) => c !== star);
    if (this.isBlocked(eye, others)) return true;
    // Dark before it comes too close
    const soon = 0.5;
    if (others.some((c) => Math.hypot(c.x - eye.x, c.z - eye.z) < 25 && inWay(eye, { ...boxOf(c), ...c.ahead(c.speed * soon) }))) end(FADE.out);
    return false;
  }

  /** Takes the next shot of the order for which there is a good car. */
  private choose(time: number, cars: readonly TrafficCar[]) {
    if (this.shot) this.isFirst = false;
    this.last = this.star;
    this.standing = 0;
    const future: Future = [];
    for (let t = 0; t <= STREET_SECONDS; t += TRY) future.push(cars.map((c) => ({ ...boxOf(c), ...c.ahead(c.speed * t) })));
    for (let n = 0; n < ORDER.length && !this.calm; n++) {
      const kind = ORDER[(this.next + n) % ORDER.length];
      if (kind === 'street' ? !this.standInStreet(cars, true) : !this.followCar(kind, time, cars, future)) continue;
      this.next = (this.next + n + 1) % ORDER.length;
      return;
    }
    this.standInStreet(cars, false);
  }

  private followCar(kind: Exclude<ShotKind, 'street'>, time: number, cars: readonly TrafficCar[], future: Future) {
    const { start } = this.town;
    let best: { shot: Shot; star: TrafficCar; score: number } | null = null;
    cars.forEach((star, n) => {
      const far = Math.hypot(star.x - start.x, star.z - start.z);
      if (isSpecial(star.model) || far > NEAR) return;
      const found = this.tryOut(kind, star, n, time, future);
      if (!found) return;
      // The same car twice looks like one long drive, but the best places are close to the start.
      const score = found.score - far / 600 + (star.model === 'hatchback' ? 0.15 : 0) + (star === this.last ? 0.25 : 0) + this.random() * 0.2;
      if (!best || score > best.score) best = { shot: found.shot, star, score };
    });
    if (!best) return false;
    const { shot, star } = best as { shot: Shot; star: TrafficCar };
    this.shot = shot;
    this.star = star;
    this.middle = star.ahead(20);
    return true;
  }

  /** Drives this shot in thought: how good is it, and how long can it be? */
  private tryOut(kind: Exclude<ShotKind, 'street'>, star: TrafficCar, n: number, time: number, future: Future) {
    const ways = this.waysOf(star, time, future.length);
    const seconds = kind === 'kerb' ? KERB_SECONDS : RIDES[kind].seconds;
    const pose = star.ahead(0);
    let spot: Spot | null = null;
    if (kind === 'kerb' && !(spot = this.kerbOf(star, ways[Math.round((seconds * 0.66) / TRY)]))) return null;
    const shot = new Shot(kind, pose, seconds, spot);
    const trial = shot.fork(pose);
    let [score, free] = [0, 0];
    const count = Math.floor(seconds / TRY);
    for (let k = 0; k <= count; k++) {
      const at = star.ahead(ways[k]);
      const { eye } = trial.move(k ? TRY : 0, at);
      const others = future[k].filter((_, m) => m !== n);
      if (this.isBlocked(eye, others) || !this.isSeen(eye, at, others)) break;
      free = k * TRY;
      const way = k ? ways[k] - ways[k - 1] : 0;
      score += Math.min(1, way / TRY / 9) + 0.5 * this.housesAt(at);
    }
    if (free < Math.min(SHORTEST, seconds)) return null;
    // Whoever hardly moves is not worth a film.
    if (ways[Math.floor(free / TRY)] < (kind === 'kerb' ? 24 : 16)) return null;
    shot.seconds = Math.min(seconds, free);
    score /= count + 1;
    // On a normal street, the car keeps to the right; an empty street is no city.
    if (!star.here.link.road.oneway) score += 0.25;
    const middle = star.ahead(ways[Math.floor(count / 2)] + 15);
    const company = future[Math.floor(count / 2)].filter((o) => Math.hypot(o.x - middle.x, o.z - middle.z) < 45).length + [...this.town.parkedNear(middle, 40)].length / 3;
    score += Math.min(4, company) * 0.2;
    if (kind === 'rise' || kind === 'chase') score += this.towersFrom(star.ahead(ways[Math.floor(count / 2)])) ? 1.2 : 0;
    return { shot, score };
  }

  /** The metres of this car after each step, as far as its way is known */
  private waysOf(star: TrafficCar, time: number, count: number) {
    const { approach, waitsBehind, onto } = star;
    const free = (this.town.network.limitAt(star) / 3.6) * 0.86;
    const front = waitsBehind ? waitsBehind.speed + 1 : Infinity;
    const known = onto.metres + onto.link.path.length - onto.link.from.reach - onto.link.to.reach;
    const ways = [0];
    let [way, speed] = [0, star.speed];
    for (let k = 1; k < count; k++) {
      const rest = approach.distance - way;
      const { control } = approach.arrival;
      const isRed = control === 'light' && lightState(approach.arrival, time + k * TRY) !== 'green';
      const waits = !approach.entered && rest > 0 && (isRed || control === 'stop');
      const slow = approach.turn === 'straight' ? Infinity : Math.sqrt(4.5 ** 2 + 5 * Math.max(0, rest));
      speed = Math.min(free, front, speed + 1.8 * TRY, slow, waits ? Math.sqrt(5 * Math.max(0, rest - 1)) : Infinity);
      way = Math.min(known, way + speed * TRY);
      ways.push(way);
    }
    return ways;
  }

  /** A place at the other kerb, which the car passes after `way` metres; null at junctions and where cars are parked */
  private kerbOf(star: TrafficCar, way: number): Spot | null {
    const { network } = this.town;
    const at = star.ahead(way);
    const { road, along, right } = network.locate(at);
    const margin = 9;
    if (along < road.links[0].from.reach + margin || along > road.path.length - road.links[0].to.reach - margin) return null;
    const side = Math.sign(right) || 1;
    const p = road.path.beside(along, -side * (road.half + 0.3));
    if ([...this.town.parkedNear(p, 30)].length || this.town.crossingsNear(p, 40).size > 2) return null;
    return { x: p.x, y: 0.75, z: p.z };
  }

  /** Is this place inside or close to something? Low cameras stay on the road; high ones have to keep clear of the trees. */
  private isBlocked(eye: Spot, others: readonly Vehicle[]) {
    const { town } = this;
    if ([[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].some(([dx, dz]) => town.hitsBuilding({ x: eye.x + dx, z: eye.z + dz }))) return true;
    const { far, road } = town.network.locate(eye);
    if (far > road.half + 0.8 && !town.network.onRoad(eye)) return true;
    if (this.treesNear(eye, eye.y > 1.8 ? 3.2 : 0.8)) return true;
    if (others.some((o) => Math.hypot(o.x - eye.x, o.z - eye.z) < 12 && inWay(eye, o))) return true;
    for (const p of town.parkedNear(eye, 8)) if (inWay(eye, p)) return true;
    return false;
  }

  private treesNear(p: Point, radius: number) {
    const { town } = this;
    if (!town.squares) return false;
    const [i, j] = town.squareAt(p);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        if (town.loaded.get(`${a}_${b}`)?.trees.some((t) => Math.abs(t.x - p.x) < radius && Math.abs(t.z - p.z) < radius)) return true;
    return false;
  }

  /** Does nothing stand between the camera and the car? */
  private isSeen(eye: Spot, at: Point, others: readonly Vehicle[]) {
    for (const t of [0.25, 0.5, 0.75]) {
      const p = { x: eye.x + (at.x - eye.x) * t, z: eye.z + (at.z - eye.z) * t };
      if (this.town.hitsBuilding(p)) return false;
      // A car that passes far from the camera is part of the picture; close to it, it fills the picture.
      if (eye.y < 2.5 && t < 0.5 && others.some((o) => area(o, 0.3)(p) && Math.hypot(o.x - eye.x, o.z - eye.z) < 7)) return false;
    }
    return true;
  }

  /** The part of both sides with houses, from 0 to 1: a street with houses looks like a city. */
  private housesAt({ x, z, heading }: Pose) {
    const { hitsBuilding } = this.town;
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    const has = (side: number) => [10, 14, 19].some((m) => hitsBuilding({ x: x + cos * m * side, z: z + sin * m * side }));
    return (Number(has(1)) + Number(has(-1))) / 2;
  }

  /** The place of the bank towers, if they are ahead and no house close by hides them */
  private towersFrom(p: Pose): Spot | null {
    const towers = this.town.squares?.skyline;
    if (!towers?.length) return null;
    let best: Spot | null = null;
    let least = 0.3;
    for (const { outline, height } of towers) {
      const [x, z] = [outline[0].x, outline[0].z];
      const far = Math.hypot(x - p.x, z - p.z);
      const aside = Math.abs(angleBetween(p.heading, Math.atan2(x - p.x, p.z - z)));
      if (height < 110 || far < 250 || far > TOWERS_FROM || aside > least) continue;
      let isFree = true;
      for (let m = 10; m < Math.min(far - 60, 90) && isFree; m += 8) isFree = !this.town.hitsBuilding({ x: p.x + ((x - p.x) * m) / far, z: p.z + ((z - p.z) * m) / far });
      if (!isFree) continue;
      least = aside;
      best = { x, y: height, z };
    }
    return best;
  }

  /** A camera over the middle of a street, towards the bank towers if this is possible. With `needsTowers`, only then. */
  private standInStreet(cars: readonly TrafficCar[], needsTowers: boolean) {
    const { town } = this;
    const { network, start } = town;
    let best: { view: Pose; aim: Spot; score: number } | null = null;
    for (const road of network.roadsNear(start, needsTowers ? 220 : 150)) {
      const links = road.links.filter((l) => isAllowed(l) && exitsOf(l).length);
      for (const link of links) {
        const at = this.placeIn(link);
        if (!at) continue;
        const view = link.path.pose(at);
        if (Math.hypot(view.x - start.x, view.z - start.z) > NEAR || this.isBlocked({ ...view, y: 5 }, [])) continue;
        const towers = this.towersFrom(view);
        if (needsTowers && !towers) continue;
        const rest = link.path.length - at;
        const seen = cars.filter((c) => Math.abs(angleBetween(view.heading, Math.atan2(c.x - view.x, view.z - c.z))) < 0.3 && Math.hypot(c.x - view.x, c.z - view.z) < 120).length;
        const score = Math.min(1, rest / 140) + this.housesAt(link.path.pose(at + Math.min(25, rest / 2))) + (towers ? 1.5 : 0) + (Math.min(3, seen) + (town.parkedOn(road).length > 4 ? 1.5 : 0)) * 0.35 + (needsTowers ? this.random() * 0.8 : 0);
        if (best && score <= best.score) continue;
        const ahead = link.path.pose(at + Math.min(60, rest));
        const [dx, dz] = towers ? [towers.x - view.x, towers.z - view.z] : [ahead.x - view.x, ahead.z - view.z];
        const far = Math.hypot(dx, dz);
        best = { view, aim: { x: view.x + (dx / far) * 60, y: towers ? 9 : 5, z: view.z + (dz / far) * 60 }, score };
      }
    }
    if (!best && needsTowers) return false;
    const { x, z, heading } = start;
    const { view, aim } = best ?? { view: start, aim: { x: x + Math.sin(heading) * 60, y: 4, z: z - Math.cos(heading) * 60 } };
    this.view = { x: view.x, z: view.z, heading: view.heading };
    this.star = null;
    this.middle = { x: (view.x + aim.x) / 2, z: (view.z + aim.z) / 2 };
    this.shot = new Shot('street', this.view, STREET_SECONDS, { x: view.x, y: 4.8, z: view.z }, aim);
    return true;
  }

  /** Behind the last junction, so that much of the street lies ahead; null when the road is short */
  private placeIn(link: Link) {
    const at = link.from.reach + 8;
    return link.path.length - link.to.reach - at > 35 ? at : null;
  }
}

/** Only what is needed to ask where a car stands */
const boxOf = (car: Vehicle): Vehicle => ({ x: car.x, z: car.z, heading: car.heading, speed: car.speed, size: sizeOf(car) });

/** Is the camera in this car or so close that it fills the picture? Higher cameras look over it: buses and vans are longer and higher. */
const inWay = (eye: Spot, o: Vehicle) => eye.y < (sizeOf(o).length > 5 ? 4 : 1.95) && area(o, 0.9, 0.4)(eye);
