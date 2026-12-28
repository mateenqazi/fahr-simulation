import { nameOn, namesOf } from './streetNames';
import type { Point } from './geometry';
import type { Link, Network } from './network';

/** Free metres that a drive needs before the next junction, better and at least */
const ROOM = [45, 20];
/** Metres behind the junction where the car stands, and its distance to a zebra */
const BEHIND = 8;
const ZEBRA = 12;

/** "Mainzer Landstr." and "mainzer landstrasse" are the same street. */
export const plainName = (name: string) =>
  name.trim().toLowerCase().replaceAll('ß', 'ss').replace(/str\.?(?=$|\s)/g, 'strasse').replace(/[\s-]+/g, ' ');

/** Also "Bergerstr." and "Berger Straße", "Roemerberg" and "Römerberg" are the same for a search. */
export const looseName = (name: string) => plainName(name).replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replace(/[\s.]+/g, '');

/** The real name of a street in this town, however somebody writes it; null when there is no such street. */
export function findStreet(network: Network, written: string): string | null {
  const [wanted, loose] = [plainName(written), looseName(written)];
  const all = network.roads.flatMap((r) => namesOf(r).map((s) => s.name));
  return (wanted && (all.find((name) => plainName(name) === wanted) ?? all.find((name) => looseName(name) === loose))) || null;
}

/** All streets in which a drive can begin, by the alphabet */
export const streetNames = (network: Network) =>
  [...new Set(network.links.filter((l) => canStart(l, ROOM[1])).map((l) => nameOn(l, l.from.reach + BEHIND)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));

const canStart = (l: Link, room: number) => !l.closed && l.from.arms.length > 1 && l.path.length - l.from.reach - l.to.reach > room + BEHIND;

/** A place to begin in this street, as near as possible to a point */
export function startIn(network: Network, street: string, near: Point, crossings: readonly { road: number; along: number }[]) {
  const far = ({ from, to }: Link) => Math.hypot((from.x + to.x) / 2 - near.x, (from.z + to.z) / 2 - near.z);
  const isFree = (l: Link) =>
    crossings.every((c) => l.road !== network.roads[c.road] || Math.abs((l === l.road.links[0] ? c.along : l.path.length - c.along) - l.from.reach - BEHIND) > ZEBRA);
  const links = network.links.filter((l) => nameOn(l, l.from.reach + BEHIND) === street).sort((a, b) => far(a) - far(b));
  for (const room of ROOM) {
    const link = links.find((l) => canStart(l, room) && l.arrival.control !== 'bend' && isFree(l)) ?? links.find((l) => canStart(l, room) && isFree(l));
    if (link) return { from: link.from.id, to: link.to.id, along: link.from.reach + BEHIND };
  }
  return null;
}

/** Metres to the place before the house, so that the driver sees it on the right in front, and free metres to the next junction */
const BEFORE = 12;
const AHEAD = 10;
/** Nobody may stop right behind a zebra crossing either. */
const AFTER_ZEBRA = 6;
/** Rather drive some metres more than begin on the other side of the street. */
const OTHER_SIDE = 20;
/** Nobody sees a house behind the car, so each metre after it counts so many times more. */
const PASSED = 2;
/** Metres in which a house still belongs to a road, and the search for another street when cars cannot drive in its own */
const REACH = 130;
const AROUND = [100, 250, 600, 1500];

export interface HouseStart {
  from: number;
  to: number;
  along: number;
  /** The road on which the car stands; not always the street of the house */
  street: string;
  /** Metres from the car to the house */
  far: number;
}

/** A legal place to begin before a house: on its side of its own street, or in the nearest street in which cars may drive */
export function startAt(network: Network, house: Point & { street: string }, crossings: readonly { road: number; along: number }[]): HouseStart | null {
  const search = (radius: number, fits: (name: string) => boolean) => {
    let best: (HouseStart & { cost: number }) | null = null;
    for (const road of network.roadsNear(house, radius)) {
      if (!namesOf(road).some(({ name }) => name && fits(name))) continue;
      const zebras = crossings.filter((c) => c.road === road.id);
      for (const link of road.links) {
        // The end of a dead end is a good place to begin; the edge of the map is not. Two roads between the same junctions cannot be told apart.
        const isOpen = link.from.arms.length > 1 || road.links.some((l) => l.isDeadEnd);
        if (link.closed || !isOpen || link.from.arms.some(({ out }) => out.to === link.to && out.id < link.id)) continue;
        const { along, right } = link.path.project(house);
        const [first, last] = [link.from.reach + BEHIND, link.path.length - link.to.reach - AHEAD];
        const taken = zebras.map((c) => (link === road.links[0] ? c.along : link.path.length - c.along)).map((s) => [s - ZEBRA, s + AFTER_ZEBRA]);
        const wanted = Math.min(last, Math.max(first, along - BEFORE));
        for (const s of [wanted, ...taken.flat()]) {
          if (s < first || s > last || taken.some(([a, b]) => s > a && s < b)) continue;
          const street = nameOn(link, s);
          if (!street || !fits(street)) continue;
          const at = link.path.beside(s, link.lanes[0]);
          const far = Math.hypot(at.x - house.x, at.z - house.z);
          const cost = far + (right < 0 ? OTHER_SIDE : 0) + PASSED * Math.max(0, s - along);
          if (far < radius && (!best || cost < best.cost)) best = { from: link.from.id, to: link.to.id, along: s, street, far, cost };
        }
      }
    }
    return best as HouseStart | null;
  };
  const own = search(REACH, (name) => name === house.street);
  if (own) return own;
  for (const radius of AROUND) {
    const other = search(radius, () => true);
    if (other) return other;
  }
  return null;
}
