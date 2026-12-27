import { cycleBands, isNear, type Block, type Land, type Point, type Town } from '../core/town';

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

function disc(c: Context, x: number, z: number, radius: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, z, radius, 0, 2 * Math.PI);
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
  for (const block of blocks) {
    if (!isNear(block, at, reach)) continue;
    c.beginPath();
    for (const { x, z } of block.outline) c.lineTo(x, z);
    c.fill();
  }
  const roads = [...town.network.roadsNear(at, reach)];
  const rings = [...town.network.nodesNear(at, reach)].filter((n) => n.round);
  const drawRings = (wider: number, color: string) => {
    for (const { x, z, round } of rings) disc(c, x, z, round!.outer + wider, color);
  };
  for (const { path, half } of roads) drawLine(c, path.points, Math.max(thin * 1.5, 2 * half + 3.5), colors.edge);
  drawRings(1.75, colors.edge);
  for (const { path, half } of roads) drawLine(c, path.points, Math.max(thin, 2 * half + 1), colors.road);
  drawRings(0.5, colors.road);
  // On a map of the whole city, the islands are too small.
  for (const { x, z, round } of rings) if (thin < round!.outer) for (const [inside, color] of [[0, colors.edge], [0.8, colors.park]] as const) disc(c, x, z, round!.inner - inside, color);
  // Zebra crossings: short light bars across the road
  c.lineCap = 'butt';
  for (const { x, z, across } of town.crossingsNear(at, reach))
    drawLine(c, [-4, 4].map((s) => ({ x: x + across.x * s, z: z + across.z * s })), 2.4, colors.zebra);
  c.lineCap = 'round';
  if (town.details && reach < 2500) {
    c.save();
    if (reach < 400) for (const tree of town.details.trees.near(at, reach))
      disc(c, tree.x, tree.z, 1.15, '#609654');
    for (const { a, b, kind, separated } of town.details.lines.near(at, reach)) {
      if (kind === 'cycle' && reach > 850) continue;
      c.setLineDash(separated ? [4, 3] : []);
      drawLine(c, [a, b], Math.max(1.1, thin), kind === 'cycle' ? '#279c84' : kind === 'rail' ? '#737888' : '#985082');
    }
    c.setLineDash([]);
    if (reach < 850) for (const road of roads) for (const band of cycleBands(road)) {
      if (band.kind === 'shared' || band.isEstimated) continue;
      const count = Math.ceil((band.end - band.start) / 5);
      const points = Array.from({ length: count + 1 }, (_, i) =>
        band.link.path.beside(band.start + (band.end - band.start) * i / count, (band.from + band.to) / 2));
      drawLine(c, points, 1.15, '#279c84');
    }
    if (reach < 500) for (const signal of town.details.signals.near(at, reach)) {
      drawPill(c, signal.x - 1.15, signal.z - 2.2, 2.3, 4.4, 0.7, '#263646');
      disc(c, signal.x, signal.z - 0.93, 0.65, '#ff926b');
      disc(c, signal.x, signal.z + 0.93, 0.65, '#89e6ae');
    }
    if (!town.life && reach < 480) for (const p of town.details.amenities.near(at, reach)) {
      if (p.kind === 'bus') {
        disc(c, p.x, p.z, 2.15, '#006c41');
        disc(c, p.x, p.z, 1.25, '#ffe246');
      } else if (p.kind === 'entrance') drawPill(c, p.x-2, p.z-2, 4, 4, .45, '#194477');
    }
    if (reach < 600) for (const platform of town.details.platforms.near(at, reach)) {
      if (platform.shape.length > 1) drawLine(c, platform.shape, 1.15, '#418578');
      else disc(c, platform.x, platform.z, 1.65, '#418578');
    }
    for (const stop of town.details.stops.near(at, reach)) {
      disc(c, stop.x, stop.z, 3.1, '#157658');
      disc(c, stop.x, stop.z, 1.7, '#fff');
    }
    c.restore();
  }
  // Bus stops in the colours of their sign, and entrances to the underground in blue
  if (town.life && reach < 500) {
    for (const { x, z } of town.life.stops.near(at, reach)) {
      disc(c, x, z, 2.6, '#157658');
      disc(c, x, z, 1.7, '#ffd800');
    }
    for (const { x, z } of town.life.metro.near(at, reach)) {
      drawPill(c, x - 2.4, z - 2.4, 4.8, 4.8, 0.8, '#fff');
      drawPill(c, x - 1.9, z - 1.9, 3.8, 3.8, 0.5, '#0b4ea2');
    }
  }
}
