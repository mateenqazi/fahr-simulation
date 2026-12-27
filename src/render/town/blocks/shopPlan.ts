import { isInside, isNear, type Block, type Point, type Shop, type ShopKind, type Town } from '../../../core/town';
import type { Side } from './plan';

/** One shop on a wall: the middle of its window in metres along the side, and how wide it is */
export interface Shopfront {
  shop: Shop;
  side: Side;
  s: number;
  width: number;
}

/** Usual width of a shop in metres; without a line it is `normal`. */
const WIDTH: Partial<Record<ShopKind, number>> & { normal: number } = { normal: 4.8, supermarket: 9, bank: 6.5, clothes: 6, cinema: 7, kiosk: 3.6, hotel: 4, post: 5.5 };
const LEAST = 2.6;
const GAP = 0.35;
/** The map often has a shop on the pavement in front of its door. */
const OUTSIDE = 6;
/** Farther inside than this, the middle of a large building says nothing about the wall. */
const DEEP = 45;

const inFront = ({ from, along, out }: Side, s: number, metres: number): Point => ({ x: from.x + along.x * s + out.x * metres, z: from.z + along.z * s + out.z * metres });

/** Where on this side a point is, and how far from the wall */
function onto({ from, along, width }: Side, p: Point) {
  const s = Math.min(width, Math.max(0, (p.x - from.x) * along.x + (p.z - from.z) * along.z));
  return { s, far: Math.hypot(from.x + along.x * s - p.x, from.z + along.z * s - p.z) };
}

/** Finds the building of each shop. Kiosks in no building are given back alone: in Frankfurt, a Wasserhäuschen stands by itself. */
export function shopsByBlock(town: Town, blocks: readonly Block[], square: Point): { inside: Map<Block, Shop[]>; alone: Shop[] } {
  const inside = new Map<Block, Shop[]>();
  const alone: Shop[] = [];
  const size = town.squares!.size;
  const half = size / 2;
  for (const shop of town.life!.shops.near({ x: square.x + half, z: square.z + half }, half + OUTSIDE)) {
    let best: { block: Block; far: number } | null = null;
    for (const block of blocks) {
      if (block.kind === 'shed' && block.height < 2.6) continue;
      if (!isNear(block, shop, OUTSIDE)) continue;
      const far = isInside(shop, block.outline) ? 0 : distanceTo(block, shop);
      if (far < OUTSIDE && (!best || far < best.far)) best = { block, far };
      if (!far) break;
    }
    const isHere = shop.x >= square.x && shop.x < square.x + size && shop.z >= square.z && shop.z < square.z + size;
    if (best && (!best.far || (isHere && !town.hitsBuilding(shop)))) inside.set(best.block, [...(inside.get(best.block) ?? []), shop]);
    else if (!best && isHere && shop.kind === 'kiosk' && !town.hitsBuilding(shop)) alone.push(shop);
  }
  return { inside, alone };
}

function distanceTo({ outline }: Block, p: Point) {
  let least = Infinity;
  outline.forEach((a, k) => {
    const b = outline[(k + 1) % outline.length];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    least = Math.min(least, Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z));
  });
  return least;
}

/** The wall on which people look for this shop: near its place on the map, and rather to a street than to a yard */
function sideFor(shop: Shop, sides: readonly Side[], town: Town) {
  let best: { side: Side; s: number; score: number } | null = null;
  for (const side of sides) {
    if (side.width < LEAST + 0.6 || !side.bays.length) continue;
    const { s, far } = onto(side, shop);
    if (far > DEEP || (best && far > best.score)) continue;
    const at = Math.min(side.width - LEAST / 2, Math.max(LEAST / 2, s));
    // Against the next house, there is no window.
    if (town.hitsBuilding(inFront(side, at, 1.3))) continue;
    const { road, far: toRoad } = town.network.locate(inFront(side, at, 2));
    const looksAway = town.network.locate(inFront(side, at, 5)).far > toRoad;
    const score = far + Math.min(16, Math.max(0, toRoad - road.half - 9)) * 0.6 + (looksAway ? 9 : 0);
    if (!best || score < best.score) best = { side, s: at, score };
  }
  return best;
}

/** Puts the shops of a building next to each other on its walls, in their real order. Where there is no room for all, the narrowest get none. */
export function shopfrontsOf(shops: readonly Shop[], sides: readonly Side[], town: Town): Shopfront[] {
  const bySide = new Map<Side, { shop: Shop; s: number }[]>();
  const names = new Set<string>();
  for (const shop of shops) {
    // A point and an area of the same shop
    if (shop.name && names.has(shop.name)) continue;
    names.add(shop.name);
    const found = sideFor(shop, sides, town);
    if (found) bySide.set(found.side, [...(bySide.get(found.side) ?? []), { shop, s: found.s }]);
  }
  return [...bySide].flatMap(([side, list]) => {
    const room = side.width - 0.6;
    const most = Math.max(1, Math.floor((room + GAP) / (LEAST + GAP)));
    const kept = list.sort((a, b) => Number(!a.shop.name) - Number(!b.shop.name)).slice(0, most).sort((a, b) => a.s - b.s);
    const wanted = kept.map(({ shop }) => WIDTH[shop.kind] ?? WIDTH.normal);
    const free = room - GAP * (kept.length - 1);
    const sum = wanted.reduce((a, b) => a + b, 0);
    // All shrink by the same share, but none below the least width.
    const share = Math.min(1, (free - LEAST * kept.length) / Math.max(0.01, sum - LEAST * kept.length));
    const widths = wanted.map((w) => LEAST + (w - LEAST) * Math.max(0, share));
    const starts: number[] = [];
    kept.forEach(({ s }, k) => starts.push(Math.max(k ? starts[k - 1] + widths[k - 1] + GAP : 0.3, s - widths[k] / 2)));
    for (let k = kept.length - 1, end = side.width - 0.3; k >= 0; k--) {
      starts[k] = Math.min(starts[k], end - widths[k]);
      end = starts[k] - GAP;
    }
    return kept.map(({ shop }, k) => ({ shop, side, s: starts[k] + widths[k] / 2, width: widths[k] }));
  });
}
