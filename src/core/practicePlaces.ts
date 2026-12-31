import { isFast, type Requirement } from './routing';
import { nameOn, spotAt, startAt, startIn, type Point, type Pose, type Town } from './town';
import type { Text } from './exam/types';

/**
 * Good places in Frankfurt to begin with practice. Each one is a public street without access limits in OpenStreetMap; that is all that was checked.
 * The exact spot is chosen by the simulator. These are no routes or starts of an official test.
 */
export interface PracticePlace extends Text {
  id: string;
  /** The street in which the car stands, and the point near which it begins */
  street: string;
  near: Point;
  /** What this area is good for */
  about: string;
  /** Use the projected address instead of a street segment start. */
  byAddress?: boolean;
  /** What a route from here should contain */
  wanted: readonly Requirement[];
}

// Am Römerhof 15 in the bundled Frankfurt address index, in local metres.
export const REBSTOCK_SITE = { x: -3783.7, z: 1239 };
export const EXAM_AREA: readonly PracticePlace[] = [
  {
    id: 'roemerhof', en: 'Am Römerhof', de: 'Am Römerhof', street: 'Am Römerhof', near: REBSTOCK_SITE, byAddress: true,
    about: 'Practise moving off, then approach traffic lights and turns.', wanted: ['light', 'left', 'right'],
  },
  {
    id: 'schmidt', en: 'Schmidtstraße', de: 'Schmidtstraße', street: 'Schmidtstraße', near: REBSTOCK_SITE,
    about: 'Choose a lane early and watch the signals before turning.', wanted: ['light', 'lanes', 'right'],
  },
  {
    id: 'emdener', en: 'Emdener Straße', de: 'Emdener Straße', street: 'Emdener Straße', near: REBSTOCK_SITE,
    about: 'Practise priority from the right and turns on slower streets.', wanted: ['rightFirst', 'zone30', 'left'],
  },
];

export const PRACTICE_PLACES: readonly PracticePlace[] = [
  ...EXAM_AREA,
  {
    id: 'kalbach', de: 'Kalbach-Riedberg', en: 'Kalbach-Riedberg', street: 'Altenhöferallee', near: { x: -2460, z: -6731 },
    about: 'Wide new streets, 30 zones and right before left. A quiet place for beginners.', wanted: ['rightFirst', 'zone30', 'left', 'right'],
  },
  {
    id: 'rebstock', de: 'Rebstock', en: 'Rebstock', street: 'Max-Pruss-Straße', near: { x: -3524, z: 628 },
    about: 'Longer straight roads with traffic lights and changes of the lane.', wanted: ['light', 'lanes', 'left', 'right'],
  },
  {
    id: 'innenstadt', de: 'Innenstadt', en: 'City centre', street: 'Berliner Straße', near: { x: 1271, z: 797 },
    about: 'Dense traffic, many people, one-way streets and several lanes. For drivers with some practice.', wanted: ['light', 'lanes', 'oneway', 'zebra'],
  },
  {
    id: 'fast', de: 'Schnelle Straße', en: 'Fast road', street: 'Altenhöferallee', near: { x: -2460, z: -6200 },
    about: 'Begins in a quiet street and leads to a road with 70 km/h or more: keeping distance, speed and lanes. There is no motorway on this map.', wanted: ['fast'],
  },
];

/** Where the car stands at such a place; null when this map does not have it */
export function placeStart(town: Town, place: PracticePlace): Pose | null {
  const crossings = town.crossings.map(c => ({ road: c.road.id, along: c.metres }));
  const found = place.byAddress
    ? startAt(town.network, { ...place.near, street: place.street }, crossings)
    : startIn(town.network, place.street, place.near, crossings);
  const link = found && town.network.nodes[found.from].arms.find((arm) => arm.out.to.id === found.to)?.out;
  if (!link || link.closed) return null;
  const { x, z, heading } = link.path.beside(found.along, link.lanes[0]);
  const spot = spotAt(town, { x, z }, heading);
  if (!spot || spot.link !== link || isFast(link) || nameOn(link, found.along) !== place.street) return null;
  if (Math.hypot(spot.x - place.near.x, spot.z - place.near.z) > (place.byAddress ? 130 : 700)) return null;
  return { x: spot.x, z: spot.z, heading: spot.heading };
}
