import { Network, Town } from '../../src/core/town';

/**
 * Two avenues with two lanes for each direction cross at a traffic light in the middle. Around them, a ring of normal
 * streets; the corners between wide and normal streets are not at right angles.
 */
function build() {
  const network = new Network(
    [
      { x: 0, z: 0, control: 'light', first: [1, 3], shift: 0 },
      { x: 10, z: -260, control: 'signs', priority: [0, 9], minor: 'yield' },
      { x: 270, z: -12, control: 'signs', priority: [0, 10], minor: 'yield' },
      { x: -8, z: 280, control: 'signs', priority: [0, 11], minor: 'yield' },
      { x: -290, z: 14, control: 'signs', priority: [0, 12], minor: 'yield' },
      { x: 250, z: -240, control: 'right' },
      { x: 260, z: 270, control: 'right' },
      { x: -270, z: 262, control: 'right' },
      { x: -280, z: -250, control: 'right' },
      { x: 30, z: -420, control: 'right' },
      { x: 470, z: 10, control: 'right' },
      { x: -20, z: 490, control: 'right' },
      { x: -490, z: -10, control: 'right' },
    ],
    [
      { from: 0, to: 1, limit: 50, lanes: 2 }, { from: 0, to: 2, limit: 50, lanes: 2 }, { from: 0, to: 3, limit: 50, lanes: 2 }, { from: 0, to: 4, limit: 50, lanes: 2 },
      { from: 1, to: 9, limit: 50, lanes: 2 }, { from: 2, to: 10, limit: 50 }, { from: 3, to: 11, limit: 50, lanes: 2 }, { from: 4, to: 12, limit: 50 },
      { from: 1, to: 5, limit: 50 }, { from: 5, to: 2, limit: 50 }, { from: 2, to: 6, limit: 50 }, { from: 6, to: 3, limit: 50 },
      { from: 3, to: 7, limit: 50 }, { from: 7, to: 4, limit: 50 }, { from: 4, to: 8, limit: 50 }, { from: 8, to: 1, limit: 50 },
      { from: 9, to: 5, limit: 50 }, { from: 10, to: 6, limit: 50 }, { from: 11, to: 7, limit: 50 }, { from: 12, to: 8, limit: 50 },
      { from: 5, to: 10, limit: 50, oneway: true, lanes: 2 },
    ],
  );
  return new Town({ name: 'Avenue town', network, buildings: [], crossings: [], start: { from: 3, to: 0, along: 25 }, cars: 14 });
}

export const AVENUE_TOWN = build();
