import type { Kit, Ring } from './kit';

/**
 * Eiserner Steg, the iron footbridge over the Main, 173.6 m long and 5.44 m wide. The map does not have it. Published are both
 * sizes, the middle and the spans of 1868 (39.56, 79.69 and 39.56 m). Estimated are its direction (straight across the mapped river),
 * the height of the deck and of the steel, the piers and the stairs. Nobody can drive or walk on it; it is only seen.
 */
export const STEG = { x: 1379, z: 1156, turn: Math.atan2(42, 168), long: 173.6, wide: 5.44, piers: 39.845, ends: 79.405, deck: 6.2 };

const [STEEL, STONE, DECK] = ['#5f7f74', '#b08a76', '#8b8378'];
/** Panels of steel from a pier to the middle, and from a pier to the end */
const PANELS = 7;

/** Metres from the deck to the upper line of the steel: highest over the piers, hanging like a chain between them */
export const steelAt = (along: number) => 1.9 + 6.1 * Math.max(0, 1 - Math.abs(Math.abs(along) - STEG.piers) / STEG.piers) ** 2;

export function* eisernerSteg(kit: Kit): Generator<void> {
  const { wide, piers, ends, deck, long } = STEG;
  // z goes along the bridge to the south, x to the east along the river.
  const k = kit.at(STEG.x, 0, STEG.z, STEG.turn);
  k.box(wide, 0.35, long, 0, deck - 0.35, 0, DECK);
  const places = [-1, 1].flatMap((pier) => Array.from({ length: 2 * PANELS + 1 }, (_, n) => pier * piers + ((n - PANELS) / PANELS) * piers)).filter((_, n) => n !== 2 * PANELS + 1);
  places[0] = -ends;
  places[places.length - 1] = ends;
  for (const side of [-1, 1]) {
    // On this wall, x goes along the bridge.
    const wall = k.at(side * (wide / 2), 0, 0, -Math.PI / 2);
    const bar = (x0: number, y0: number, x1: number, y1: number, thick: number) => {
      const far = Math.hypot(x1 - x0, y1 - y0);
      const [a, b] = [(-(y1 - y0) / far) * (thick / 2), ((x1 - x0) / far) * (thick / 2)];
      wall.panel([[x0 - a, y0 - b], [x1 - a, y1 - b], [x1 + a, y1 + b], [x0 + a, y0 + b]], -thick / 2, thick / 2, STEEL, { back: true });
    };
    wall.box(2 * ends, 0.7, 0.3, 0, deck - 0.6, 0, STEEL);
    wall.box(long, 0.08, 0.1, 0, deck + 1.1, 0, STEEL);
    yield;
    places.forEach((s, n) => {
      const top = deck + steelAt(s);
      bar(s, deck, s, top, 0.2);
      if (n === places.length - 1) return;
      const [t, end] = [places[n + 1], deck + steelAt(places[n + 1])];
      bar(s, top, t, end, 0.34);
      // Each diagonal rises towards its pier.
      if (Math.abs(Math.abs(s) - piers) > Math.abs(Math.abs(t) - piers)) bar(s, deck, t, end, 0.18);
      else bar(s, top, t, deck, 0.18);
    });
    yield;
  }
  for (const s of [-1, 1]) {
    const z = s * piers;
    // Pointed towards both directions of the river, so that ice and water go around it
    const pier: Ring = [[-6.5, z], [-4.2, z - 2.1], [4.2, z - 2.1], [6.5, z], [4.2, z + 2.1], [-4.2, z + 2.1]];
    k.prism(pier, 0, deck - 0.6, STONE);
    // Gates of steel over the piers hold both sides together.
    for (const y of [deck + 5.6, deck + 7.7]) k.box(wide, 0.3, 0.3, 0, y, z, STEEL);
    const middle = s * (ends + long / 2) / 2;
    k.box(wide + 1.4, deck - 0.36, long / 2 - ends, 0, 0, middle, STONE);
    // Stairs down to the bank, along the river
    for (let n = 0; n < 12; n++) k.box(0.9, ((12 - n) / 13) * deck, long / 2 - ends - 1, wide / 2 + 1.1 + n * 0.9, 0, middle, STONE);
  }
  yield;
}
