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

/** The real name of a street in this town, however somebody writes it; null when there is no such street. */
export function findStreet(network: Network, written: string): string | null {
  const wanted = plainName(written);
  return (wanted && network.roads.find((r) => plainName(r.name) === wanted)?.name) || null;
}

/** All streets in which a drive can begin, by the alphabet */
export const streetNames = (network: Network) =>
  [...new Set(network.links.filter((l) => l.road.name && canStart(l, ROOM[1])).map((l) => l.road.name))].sort((a, b) => a.localeCompare(b, 'de'));

const canStart = (l: Link, room: number) => !l.closed && l.from.arms.length > 1 && l.path.length - l.from.reach - l.to.reach > room + BEHIND;

/** A place to begin in this street, as near as possible to a point */
export function startIn(network: Network, street: string, near: Point, crossings: readonly { road: number; along: number }[]) {
  const far = ({ from, to }: Link) => Math.hypot((from.x + to.x) / 2 - near.x, (from.z + to.z) / 2 - near.z);
  const isFree = (l: Link) =>
    crossings.every((c) => l.road !== network.roads[c.road] || Math.abs((l === l.road.links[0] ? c.along : l.path.length - c.along) - l.from.reach - BEHIND) > ZEBRA);
  const links = network.links.filter((l) => l.road.name === street).sort((a, b) => far(a) - far(b));
  for (const room of ROOM) {
    const link = links.find((l) => canStart(l, room) && l.arrival.control !== 'bend' && isFree(l)) ?? links.find((l) => canStart(l, room) && isFree(l));
    if (link) return { from: link.from.id, to: link.to.id, along: link.from.reach + BEHIND };
  }
  return null;
}
