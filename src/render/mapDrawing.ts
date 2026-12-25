import type { Block, Land, Point, Town } from '../core/town';

type Context = CanvasRenderingContext2D;

export type MapColors = Record<'land' | 'block' | 'edge' | 'road' | 'zebra' | Land['kind'], string>;

export function drawLine(c: Context, points: readonly Point[], width: number, color: string) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  points.forEach(({ x, z }, n) => (n ? c.lineTo(x, z) : c.moveTo(x, z)));
  c.stroke();
}

export function drawPill(c: Context, x: number, y: number, w: number, h: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

/** Fills an area and leaves its islands free. */
export function fillLand(c: Context, { rings }: Land, color: string) {
  c.fillStyle = color;
  c.beginPath();
  for (const ring of rings) {
    ring.forEach(({ x, z }, n) => (n ? c.lineTo(x, z) : c.moveTo(x, z)));
    c.closePath();
  }
  c.fill('evenodd');
}

/** The town from above, around a place, in metres. `thin` is the least width of a road. */
export function drawTown(c: Context, town: Town, at: Point, reach: number, colors: MapColors, blocks: Iterable<Block>, thin = 0) {
  c.lineCap = c.lineJoin = 'round';
  for (const land of town.landNear(at, reach)) fillLand(c, land, colors[land.kind]);
  c.fillStyle = colors.block;
  for (const b of town.buildings) {
    if (Math.hypot(b.x - at.x, b.z - at.z) > reach + 30) continue;
    c.save();
    c.translate(b.x, b.z);
    c.rotate(b.heading);
    c.fillRect(-b.width / 2, -b.depth / 2, b.width, b.depth);
    c.restore();
  }
  for (const { outline } of blocks) {
    if (Math.abs(outline[0].x - at.x) > reach || Math.abs(outline[0].z - at.z) > reach) continue;
    c.beginPath();
    for (const { x, z } of outline) c.lineTo(x, z);
    c.fill();
  }
  const roads = [...town.network.roadsNear(at, reach)];
  for (const { path, half } of roads) drawLine(c, path.points, Math.max(thin * 1.5, 2 * half + 3.5), colors.edge);
  for (const { path, half } of roads) drawLine(c, path.points, Math.max(thin, 2 * half + 1), colors.road);
  // Zebra crossings: short light bars across the road
  c.lineCap = 'butt';
  for (const { x, z, across } of town.crossingsNear(at, reach))
    drawLine(c, [-4, 4].map((s) => ({ x: x + across.x * s, z: z + across.z * s })), 2.4, colors.zebra);
  c.lineCap = 'round';
}
