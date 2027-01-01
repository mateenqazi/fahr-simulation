import { BRIDGES } from '../simulationConfig';
import { covers, forward, type Vehicle } from '../car/geometry';
import type { Conditions } from '../conditions';
import { seeded } from '../random';
import { hourOf, type Hour } from '../traffic/demand';
import { lastAlong, nextAlong, type Link, type Point, type Town } from '../town';
import { Fall, isHit } from './Fall';
import { paceOf } from './pace';
import { hasPavement, isLoaded, isOpen, lengthOf, placeOnRun, runsBeside, type Run, type ThingsNear } from './pavement';

/** Metres around the driver in which people walk. Farther away than `drawn`, nobody is in the picture: see render/people. */
const AROUND = { walk: 165, drawn: 150, gone: 185, forget: 260 };
/** Seconds between two looks at who comes and goes */
const LOOK = 0.25;
/** Steps of the drive between two new pavements. Each takes about a millisecond. */
const BUILD_EVERY = 4;
/** What the driver can see: everything ahead and beside, and behind only what is in the mirrors */
const VIEW = { beside: -0.3, mirror: -0.8, inMirror: 80 };

/**
 * People for each 100 m of pavement. All of it is estimated: no count of people for these streets was found. `home` is
 * for a street without shops, `shops` and `offices` come on top where there are many and at the busiest hour.
 */
const PEOPLE = { home: 0.5, shops: 7, offices: 1.2 };
/** So many shops within 70 m, or towers within 480 m, are as busy as it gets: the same figures as in demand.ts. */
const FULL = { shops: 12, shopsNear: 70, towers: 6, towersNear: 480 };
/** The part of the people who are out for a walk or on their way home, estimated */
const OUT = { morning: 0.8, noon: 0.9, day: 1, evening: 0.7, night: 0.15 };
/** The part of the people who go out in such weather, estimated */
const WEATHER = { clear: 1, fog: 0.9, rain: 0.5 };
const SNOW = 0.6;
/** At a stop at the busiest hour, and the part of all people who may stand at stops */
const WAITING = { most: 4, share: 0.25 };

/** A walk: metres to the side, how fast somebody moves there in m/s, and metres between two who walk beside each other */
const SIDE = { usual: 0.3, speed: 0.4, pair: 0.65, far: 9 };
const PAIRS = 0.25;
/** People who stop at a shop: how many of those who pass 100 m, and the seconds */
const WINDOW = { share: 0.1, least: 5, more: 10 };

/** Somebody who walks along the pavement, or waits at a stop. Only passengers step on the road: see transit/Passengers.ts. */
export class Stroller {
  x = 0;
  z = 0;
  heading = 0;
  walked = 0;
  walking = true;
  fall?: Fall;
  /** Only on the few steps between the pavement and a bus or tram */
  isOnRoad = false;
  /** Metres along the run, and to its side */
  s = 0;
  aside = 0;
  /** Seconds of standing; Infinity at a stop */
  pause = 0;
  /** Seconds until the person stands at a shop window */
  stopIn = Infinity;
  /** Slower than usual, behind somebody else */
  slow = Infinity;
  passes = false;
  friend: Stroller | null = null;
  /** The way around a corner between two runs */
  corner: { from: Point; to: Point; metres: number; long: number } | null = null;

  constructor(public run: Run, public dir: 1 | -1, readonly pace: number) {}

  struckBy(car: Vehicle) {
    if (this.fall || Math.abs(car.speed) <= 0.3) return;
    this.walking = false;
    this.fall = new Fall(car, this);
  }

  /** On the right as seen in the direction of the walk: away from the road for those who walk with the traffic */
  private get wish() {
    if (this.stopIn < 2 || this.pause) return SIDE.far;
    const usual = (this.passes ? -1.5 : 1) * this.dir * SIDE.usual;
    if (!this.friend || this.run !== this.friend.run) return usual;
    // The second one walks on the other side of the first one.
    return usual + (this.isSecond ? -this.dir : 0) * SIDE.pair;
  }
  isSecond = false;

  /** Moves on. Returns true at the end of the run. */
  update(dt: number): boolean {
    if (this.fall) {
      this.fall.update(dt, this);
      return false;
    }
    if (this.pause > 0) {
      this.pause = Math.max(0, this.pause - dt);
      this.walking = false;
      return false;
    }
    this.walking = true;
    const step = Math.min(this.pace, this.slow) * dt;
    const { corner } = this;
    let to: Point;
    let isEnd = false;
    if (corner) {
      corner.metres += step;
      const t = Math.min(1, corner.metres / corner.long);
      to = { x: corner.from.x + (corner.to.x - corner.from.x) * t, z: corner.from.z + (corner.to.z - corner.from.z) * t };
      if (t === 1) this.corner = null;
    } else {
      this.s += this.dir * step;
      const long = lengthOf(this.run);
      isEnd = this.s <= 0 || this.s >= long;
      this.s = Math.min(long, Math.max(0, this.s));
      const most = SIDE.speed * dt;
      // The wish may be wider than the pavement.
      const k = Math.round(this.s);
      const wish = Math.max(-this.run.inner[k], Math.min(this.run.outer[k], this.wish));
      this.aside += Math.max(-most, Math.min(most, wish - this.aside));
      if ((this.stopIn -= dt) <= 0) this.stand();
      to = placeOnRun(this.run, this.s, this.aside);
    }
    const [dx, dz] = [to.x - this.x, to.z - this.z];
    if (dx * dx + dz * dz > 1e-8) this.heading = Math.atan2(dx, -dz);
    this.walked += step;
    this.x = to.x;
    this.z = to.z;
    return isEnd;
  }

  /** Looks at a shop window: away from the road */
  private stand() {
    this.stopIn = Infinity;
    this.pause = WINDOW.least + ((this.walked * 7919) % 1) * WINDOW.more;
    const out = this.run.outwards[Math.round(this.s)];
    this.heading = Math.atan2(out.x, -out.z);
  }

  put(s: number, aside: number) {
    this.s = s;
    this.aside = aside;
    const k = Math.round(s);
    const [a, b] = [this.run.points[Math.max(0, k - 1)], this.run.points[Math.min(this.run.points.length - 1, k + 1)]];
    this.heading = Math.atan2((b.x - a.x) * this.dir, -(b.z - a.z) * this.dir);
    Object.assign(this, placeOnRun(this.run, s, aside));
  }
}

const share = (n: number) => Math.min(1, n);

/**
 * People on the pavements around the driver: how many depends on the shops and offices of each street, the hour, the day
 * and the weather. They come and go only where the driver cannot see it. The same seed gives the same people.
 */
export class Strollers {
  readonly people: Stroller[] = [];
  /** At most so many at the same time; the picture sets it, as each person costs time. */
  most = 40;
  private readonly random: () => number;
  private readonly runs = new Map<Link, Run[]>();
  private readonly shops = new Map<Link, number>();
  private queue: Link[] = [];
  private readonly hour: Hour;
  private readonly out: number;
  private readonly sky: number;
  private readonly atStops = new Map<Point, Stroller[]>();
  private middle: Point | null = null;
  private untilLook = 0;
  private steps = 0;
  /** Somebody else looks after the people at the stops. */
  leavesStops = false;
  /** Counts how often everybody was taken away and put somewhere else */
  filled = 0;

  constructor(private readonly town: Town, private readonly seed: number, conditions: Conditions, private readonly things: ThingsNear = () => []) {
    this.random = seeded(seed);
    this.hour = hourOf(conditions);
    this.out = OUT[conditions.daytime];
    this.sky = conditions.snapshot && conditions.snapshot.snowfall > 0 ? SNOW : WEATHER[conditions.weather];
  }

  /** Puts everybody on the pavements at once, before the driver sees them. Nothing happens while the houses are missing. */
  fill(p: Point) {
    const [i, j] = this.town.squareAt(p);
    if (this.town.squares && !this.town.loaded.has(`${i}_${j}`)) return;
    this.middle = { x: p.x, z: p.z };
    this.people.length = 0;
    this.filled++;
    this.runs.clear();
    this.atStops.clear();
    for (const link of this.linksNear(p)) if (isLoaded(this.town, link)) this.build(link);
    this.populate(p, this.linksNear(p), () => false, Infinity);
  }

  /** Without a driver, for example behind the menu, everybody walks around the start. */
  update(dt: number, driver: (Vehicle & Point) | null) {
    const p = driver ?? this.town.start;
    if (!this.middle || Math.hypot(p.x - this.middle.x, p.z - this.middle.z) > 60) this.fill(p);
    if (!this.middle) return;
    if (this.queue.length && ++this.steps % BUILD_EVERY === 0) {
      const link = this.queue.shift()!;
      if (!this.runs.has(link)) this.build(link);
    }
    this.untilLook -= dt;
    if (driver && this.untilLook <= 0) {
      this.untilLook = LOOK;
      this.middle = { x: p.x, z: p.z };
      this.look(driver);
    }
    for (const person of this.people) if (person.update(dt)) this.goOn(person);
  }

  hit(car: Vehicle) {
    // Foot traffic is drawn on the ground, including pavements below a deck.
    if ((this.town.bridges.at(car)?.up ?? 0) > BRIDGES.groundPedestrianClearance) return;
    return this.people.find((p) => isHit(car, p));
  }

  /** The pavements beside a road that are known by now */
  runsOf(link: Link): readonly Run[] {
    return this.runs.get(link) ?? [];
  }

  /** How many people are out at this hour in this weather, from 0 to 1 */
  get bustle() {
    const { shopping, work, commute } = this.hour;
    return Math.max(shopping, work, Math.abs(commute)) * this.sky;
  }

  /** Can a person stand here? */
  isFree(p: Point) {
    return isOpen(this.town, p, this.things);
  }

  private linksNear(p: Point): Link[] {
    const links = [...this.town.network.roadsNear(p, AROUND.walk)].flatMap((road) => road.links).filter(hasPavement);
    const far = new Map(links.map((l) => [l, Math.min(...[0, 0.5, 1].map((t) => l.path.pose(l.path.length * t)).map((q) => Math.hypot(q.x - p.x, q.z - p.z)))]));
    return links.sort((a, b) => far.get(a)! - far.get(b)! || a.id - b.id);
  }

  private build(link: Link) {
    const runs = runsBeside(this.town, link, this.things);
    this.runs.set(link, runs);
    return runs;
  }

  /** At the end of a run: around the corner, or back */
  private goOn(person: Stroller) {
    const { run, dir, aside } = person;
    if (dir > 0 ? run.isAtEnd : run.isAtStart) {
      const link = dir > 0 ? nextAlong(run.link) : lastAlong(run.link);
      const next = (this.runs.get(link) ?? []).find((r) => (dir > 0 ? r.isAtStart : r.isAtEnd));
      if (next) {
        const s = dir > 0 ? 0 : lengthOf(next);
        const to = placeOnRun(next, s, aside);
        const from = { x: person.x, z: person.z };
        const long = Math.hypot(to.x - from.x, to.z - from.z);
        const count = Math.ceil(long / 0.25);
        let isFree = long > 0.05 && long < 25;
        for (let k = 0; k <= count && isFree; k++) isFree = isOpen(this.town, { x: from.x + ((to.x - from.x) * k) / count, z: from.z + ((to.z - from.z) * k) / count }, this.things);
        if (isFree) {
          Object.assign(person, { run: next, s, corner: { from, to, metres: 0, long } });
          return;
        }
      }
    }
    person.dir = -dir as 1 | -1;
  }

  /** People who belong on the pavement of this link at this time */
  private wantedOn(link: Link) {
    const { life, squares } = this.town;
    let shops = this.shops.get(link);
    const middle = link.path.pose(link.path.length / 2);
    const near = (q: Point, metres: number) => Math.hypot(q.x - middle.x, q.z - middle.z) < metres;
    if (shops === undefined) {
      const count = life ? [...life.shops.near(middle, FULL.shopsNear)].filter((s) => s.kind !== 'empty' && near(s, FULL.shopsNear)).length : 0;
      const towers = (squares?.skyline ?? []).filter((t) => near(t.outline[0], FULL.towersNear)).length;
      shops = PEOPLE.shops * share(count / FULL.shops) * this.hour.shopping + PEOPLE.offices * share(towers / FULL.towers) * this.hour.work;
      this.shops.set(link, shops);
    }
    const metres = this.runs.get(link)!.reduce((sum, run) => sum + lengthOf(run), 0);
    return ((PEOPLE.home * this.out + shops) * this.sky * metres) / 100;
  }

  /** Can the driver see somebody at this place? Not behind a house, far away, or behind the shoulder and beside the mirrors. */
  isSeen(p: Point, eye: Vehicle) {
    const [dx, dz] = [p.x - eye.x, p.z - eye.z];
    const far = Math.hypot(dx, dz);
    if (far > AROUND.drawn) return false;
    if (far < 8) return true;
    const f = forward(eye.heading);
    const cos = (dx * f.x + dz * f.z) / far;
    if (cos < VIEW.beside && !(cos < VIEW.mirror && far < VIEW.inMirror)) return false;
    // A person is as wide as a step: both sides have to be hidden.
    const [rx, rz] = [(-dz / far) * 0.6, (dx / far) * 0.6];
    return [-1, 1].some((s) => {
      for (let m = 3; m < far - 0.5; m += 3) if (this.town.hitsBuilding({ x: eye.x + (dx + rx * s) * (m / far), z: eye.z + (dz + rz * s) * (m / far) })) return false;
      return true;
    });
  }

  private look(driver: Vehicle) {
    const links = this.linksNear(driver);
    this.queue = links.filter((l) => !this.runs.has(l) && isLoaded(this.town, l));
    for (const link of this.runs.keys()) {
      const { path } = link;
      if ([0, 0.5, 1].every((t) => { const q = path.pose(path.length * t); return Math.hypot(q.x - driver.x, q.z - driver.z) > AROUND.forget + path.length / 2; })) this.runs.delete(link);
    }
    this.keepApart(driver);
    this.populate(driver, links, (p) => this.isSeen(p, driver), 6);
  }

  /** Nobody walks through somebody who is slower, or through the car of the driver. */
  private keepApart(driver: Vehicle) {
    for (const a of this.people) {
      a.slow = Infinity;
      a.passes = false;
      if (a.fall || a.pause || a.corner) continue;
      if (Math.abs(a.x - driver.x) + Math.abs(a.z - driver.z) < 8 && covers(driver, placeOnRun(a.run, a.s + a.dir, a.aside), 0.4)) a.dir = -a.dir as 1 | -1;
      for (const b of this.people) {
        if (b === a || b.run !== a.run || b === a.friend || b.corner) continue;
        const ahead = (b.s - a.s) * a.dir;
        if (ahead <= 0 || ahead > 2.5 || (b.dir === a.dir && !b.pause && b.pace > a.pace)) continue;
        if (b.dir === a.dir || b.pause) a.passes = true;
        // Where there is no room to pass, one walks behind the other.
        if (b.dir === a.dir && !b.pause && ahead < 0.9 && Math.hypot(a.x - b.x, a.z - b.z) < 0.95 && Math.abs(a.aside - b.aside) < 0.45) a.slow = Math.min(b.pace, b.slow);
      }
    }
  }

  /** Lets people come and go where the driver does not see it, at most `tries` new ones at once. */
  private populate(p: Point, near: readonly Link[], isSeen: (p: Point) => boolean, tries: number) {
    const { people, random } = this;
    const far = (q: Point) => Math.hypot(q.x - p.x, q.z - p.z);
    this.updateStops(p, isSeen);
    const links = near.filter((l) => this.runs.get(l)?.length);
    const wishes = links.map((l) => this.wantedOn(l));
    const walkers = people.filter((q) => q.pause !== Infinity);
    const total = wishes.reduce((a, b) => a + b, 0);
    const room = Math.max(0, this.most - (people.length - walkers.length));
    const part = Math.min(1, room / Math.max(1, total));
    // The seed decides on the rest: half a person on two streets is one on one of them.
    const wanted = new Map(links.map((l, n) => [l, Math.floor(wishes[n] * part + seeded(this.seed + l.id * 7919)())]));
    const count = Math.min(room, [...wanted.values()].reduce((a, b) => a + b, 0));
    const have = new Map<Link, number>();
    for (const { run: { link } } of walkers) have.set(link, (have.get(link) ?? 0) + 1);
    let left = walkers.length;
    for (let n = people.length - 1; n >= 0; n--) {
      const q = people[n];
      if (q.pause === Infinity || q.fall) continue;
      const { link } = q.run;
      const isExtra = left > count && (have.get(link)! > (wanted.get(link) ?? 0) || left > room);
      if (far(q) < AROUND.gone && !(isExtra && !isSeen(q))) continue;
      if (q.friend) q.friend.friend = null;
      people.splice(n, 1);
      have.set(link, have.get(link)! - 1);
      left--;
    }
    for (const link of links) {
      for (let missing = wanted.get(link)! - (have.get(link) ?? 0); missing > 0 && left < count && tries > 0; missing--, tries--) {
        const came = this.place(link, (q) => far(q) < AROUND.walk && !isSeen(q), left + 1 < count && missing > 1 && random() < PAIRS);
        left += came;
        missing -= Math.max(0, came - 1);
      }
    }
  }

  /** Puts one person, or two who belong together, onto the pavement of this link. Returns how many. */
  private place(link: Link, isGood: (p: Point) => boolean, isPair: boolean) {
    const { random, people } = this;
    const runs = this.runs.get(link)!;
    let at = random() * runs.reduce((sum, r) => sum + lengthOf(r), 0);
    const run = runs.find((r) => (at -= lengthOf(r)) < 0) ?? runs[0];
    const s = (0.02 + 0.96 * random()) * lengthOf(run);
    const [dir, pace] = [random() < 0.5 ? 1 : -1, paceOf(random)] as const;
    const spot = placeOnRun(run, s, 0);
    if (!isGood(spot) || people.some((q) => Math.hypot(q.x - spot.x, q.z - spot.z) < 1.5)) return 0;
    const first = new Stroller(run, dir, pace);
    first.put(s, dir * SIDE.usual);
    if (this.shops.get(link)! > 1 && random() < WINDOW.share * 2) first.stopIn = 3 + random() * 60;
    people.push(first);
    if (!isPair) return 1;
    const second = new Stroller(run, dir, pace);
    second.isSecond = true;
    second.friend = first;
    first.friend = second;
    // Friends stop together, or not at all.
    first.stopIn = Infinity;
    second.put(Math.min(lengthOf(run), Math.max(0, s - dir * 0.5)), dir * (SIDE.usual - SIDE.pair));
    people.push(second);
    return 2;
  }

  /** People who wait at the real stops around: they stand beside the pole and look at the road. */
  private updateStops(p: Point, isSeen: (p: Point) => boolean) {
    const { life, network } = this.town;
    if (!life || this.leavesStops) return;
    const far = (q: Point) => Math.hypot(q.x - p.x, q.z - p.z);
    for (const [stop, group] of this.atStops) {
      if (far(stop) < AROUND.gone && group.every((q) => !q.fall)) continue;
      if (group.some(isSeen)) continue;
      for (const q of group) this.people.splice(this.people.indexOf(q), 1);
      this.atStops.delete(stop);
    }
    const { shopping, work, commute } = this.hour;
    const busy = Math.max(shopping, work, Math.abs(commute)) * this.sky;
    let waiting = [...this.atStops.values()].reduce((sum, g) => sum + g.length, 0);
    const stops = [...life.stops.near(p, AROUND.walk)].filter((s) => far(s) < AROUND.walk && !this.atStops.has(s)).sort((a, b) => far(a) - far(b));
    for (const stop of stops) {
      const { road } = network.locate(stop);
      const runs = road.links.map((l) => this.runs.get(l));
      if (runs.some((r) => !r) || isSeen(stop)) continue;
      const random = seeded(this.seed + Math.round(stop.x * 31 + stop.z * 17));
      const count = Math.min(Math.floor(this.most * WAITING.share) - waiting, Math.floor(random() * (WAITING.most * busy + 1)));
      let best: { run: Run; s: number; metres: number } | null = null;
      for (const run of runs.flat() as Run[]) run.points.forEach((q, s) => {
        const metres = Math.hypot(q.x - stop.x, q.z - stop.z);
        if (metres < (best?.metres ?? 6)) best = { run, s, metres };
      });
      const found = best as { run: Run; s: number } | null;
      const group: Stroller[] = [];
      for (let k = 0; k < count && found; k++) {
        const { run } = found;
        const s = found.s + (k - (count - 1) / 2) * 0.9 + (random() - 0.5) * 0.3;
        if (s < 0 || s > lengthOf(run)) continue;
        const person = new Stroller(run, 1, paceOf(random));
        person.put(s, SIDE.far);
        person.pause = Infinity;
        person.walking = false;
        const out = run.outwards[Math.round(s)];
        // To the road, and a little to where the bus comes from
        person.heading = Math.atan2(-out.x, out.z) + (random() - 0.5) * 1.2;
        group.push(person);
      }
      waiting += group.length;
      this.people.push(...group);
      this.atStops.set(stop, group);
    }
  }
}
