import * as THREE from 'three/webgpu';
import { cycleBands, cyclePassage, ZEBRA, type CycleBand, type CyclePassage, type Path, type Point, type Pose } from '../../core/town';
import { instanced, merged } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import { groundMaterial } from '../surfaces/groundMaterial';
import { surface } from '../surfaces/library';
import { isTight } from './approaches';
import { paintMaterial } from './markings';
import type { Part } from './part';

/** Heights: paint on the road as in markings.ts, the red surface below it, and the same two on the pavement (0.125) */
const HEIGHT = { paint: 0.012, red: 0.008, track: 0.134, trackPaint: 0.138 };
/** Widths of the lines in metres: a broad one for a Radfahrstreifen, a narrow one for a Schutzstreifen */
const BROAD = 0.25;
const NARROW = 0.12;
/** Metres of line and gap */
const BROKEN = { long: 1, gap: 1 };
/** Across a side road, the marks are short and close together. */
const FORD = { long: 0.5, gap: 0.2 };
/** Pieces of a line on straight and on bent roads */
const LONG = 6;
const BENT = 1.5;
/** Metres between two bicycles on the road */
const SYMBOLS = 60;
const SYMBOL = { w: 1, h: 1.7 };
/** Pieces of a track, which leave out places where a house stands too near */
const PIECE = 2;

/** Draws a bicycle, seen by its rider, into a box that begins at 0, 0. */
export function drawBicycle(c: CanvasRenderingContext2D, w: number, h: number) {
  const at = (x: number, y: number) => [x * w, y * h] as const;
  const line = (...points: [number, number][]) => {
    c.beginPath();
    points.forEach(([x, y], k) => (k ? c.lineTo(...at(x, y)) : c.moveTo(...at(x, y))));
    c.stroke();
  };
  c.lineWidth = w * 0.06;
  c.lineCap = c.lineJoin = 'round';
  for (const x of [0.23, 0.77]) {
    c.beginPath();
    c.ellipse(...at(x, 0.68), w * 0.18, h * 0.2, 0, 0, Math.PI * 2);
    c.stroke();
  }
  // Frame, fork with handlebar, and saddle
  line([0.23, 0.68], [0.38, 0.36], [0.66, 0.36], [0.47, 0.68], [0.23, 0.68]);
  line([0.47, 0.68], [0.36, 0.28]);
  line([0.77, 0.68], [0.63, 0.22], [0.74, 0.19]);
  line([0.29, 0.27], [0.43, 0.27]);
}

/** A flat ribbon along a line, between two distances from it. It looks up. */
function ribbon(path: Path, start: number, end: number, left: number, right: number, y: number) {
  const pieces = path.points.length === 2 ? 1 : Math.ceil((end - start) / BENT);
  const position: number[] = [];
  const index: number[] = [];
  for (let k = 0; k <= pieces; k++) {
    for (const side of [left, right]) {
      const p = path.beside(start + ((end - start) * k) / pieces, side);
      position.push(p.x, y, p.z);
    }
    if (k) index.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k - 1, 2 * k + 1, 2 * k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  return g.setIndex(index);
}

/** Lies above the ground without flickering; `layer` 2 is paint. */
const onGround = <T extends THREE.Material>(material: T, layer: 1 | 2) =>
  Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer });

/**
 * Cycle lanes with their bicycles, cycle tracks on the pavement, and the marks where they cross a side road.
 * Works in small steps, so that the picture does not stop while driving.
 */
export function* addCycleways(scene: THREE.Object3D, part: Part): Generator<void> {
  const { town } = part;
  const lines: THREE.Matrix4[] = [];
  const symbols: THREE.Matrix4[] = [];
  const red: THREE.BufferGeometry[] = [];
  const tracks: THREE.BufferGeometry[] = [];
  const paint = ({ x, z, heading }: Pose, wide: number, long: number, y = HEIGHT.paint) =>
    lines.push(new THREE.Matrix4().makeRotationY(-heading).scale(new THREE.Vector3(wide, 1, long)).setPosition(x, y, z));
  const onRoad = (p: Point) => town.network.onRoad(p);

  // Cycle bands use the direction of their link, while squares use the direction of the road.
  const owns = ({ link }: CycleBand, s: number) =>
    !part.owns || part.owns(link.road, link === link.road.links[0] ? s : link.path.length - s);

  /** The parts of a band between the zebra crossings */
  const freeParts = ({ link, start, end }: CycleBand) => {
    const { road, path } = link;
    const zebras = [...town.crossingsNear(path.pose(path.length / 2), path.length / 2 + 10)].filter((c) => c.road === road).map((c) => (road.links[0] === link ? c.metres : path.length - c.metres)).sort((a, b) => a - b);
    const parts: [number, number][] = [];
    let from = start;
    for (const s of [...zebras, Infinity]) {
      const to = Math.min(end, s - ZEBRA / 2 - 0.5);
      if (to - from > 1) parts.push([from, to]);
      from = Math.max(from, s + ZEBRA / 2 + 0.5);
    }
    return parts;
  };

  const addLane = (band: CycleBand) => {
    const { link: { path }, from, to, isSolid, isRed, isReversed, kind } = band;
    const middle = (from + to) / 2;
    const step = path.bends.length ? BENT : LONG;
    for (const [start, end] of freeParts(band)) {
      if (kind !== 'shared') {
        const { long, gap } = isSolid ? { long: step, gap: 0 } : BROKEN;
        const wide = isSolid ? BROAD : NARROW;
        for (let s = start; s < end - 0.2; s += long + gap) {
          const piece = Math.min(long, end - s);
          if (!owns(band, s + piece / 2)) continue;
          paint(path.beside(s + piece / 2, from + wide / 2), wide, piece + (isSolid ? 0.05 : 0));
        }
        if (isRed) {
          for (let s = start; s < end; s += LONG) {
            const until = Math.min(end, s + LONG);
            if (owns(band, (s + until) / 2)) red.push(ribbon(path, s, until, from, to, HEIGHT.red));
          }
        }
      }
      // One bicycle behind each junction or crossing, then again and again
      for (let s = start + 4; s < end - 2; s += SYMBOLS) {
        if (!owns(band, s)) continue;
        const { x, z, heading } = path.beside(s, middle);
        symbols.push(new THREE.Matrix4().makeRotationY(-heading + (isReversed ? Math.PI : 0)).setPosition(x, HEIGHT.paint, z));
      }
    }
  };

  /** A piece of the track, where the pavement is free. The line on its outer side keeps the people apart. */
  const addTrack = (path: Path, start: number, end: number, from: number, to: number) => {
    if (isTight(town, path.beside((start + end) / 2, to), 0.3)) return;
    tracks.push(ribbon(path, start, end, from, to, HEIGHT.track));
    paint(path.beside((start + end) / 2, to - NARROW / 2), NARROW, end - start, HEIGHT.trackPaint);
  };

  function* addPassage({ before, after, path, crosses }: CyclePassage): Generator<void> {
    const wide = Math.min(before.to - before.from, after.to - after.from);
    const [left, right] = [-wide / 2, wide / 2];
    if (before.isTrack) {
      // On the pavement around the junction, the track goes on as far as to the kerb of the side road.
      for (let s = 0; s < path.length - 0.05; s += 0.5) {
        const end = Math.min(path.length, s + 0.5);
        const isFree = [s - 0.25, end + 0.25].every((t) => [left, right].every((side) => !onRoad(path.beside(t, side))));
        if (isFree) addTrack(path, s, end, left, right);
      }
      yield;
    }
    const edges = crosses ? [left, right] : before.isTrack ? [] : [left];
    const line = crosses ? { ...FORD, wide: BROAD } : before.isSolid && after.isSolid ? { long: BENT, gap: 0, wide: BROAD } : { ...BROKEN, wide: NARROW };
    for (let s = 0; s < path.length - 0.2; s += line.long + line.gap) {
      const long = Math.min(line.long, path.length - s);
      for (const edge of edges) {
        const inwards = -Math.sign(edge);
        // Never over a kerb
        const isFree = [s, s + long].every((t) => [0.02, line.wide].every((d) => onRoad(path.beside(t, edge + inwards * d))));
        if (isFree) paint(path.beside(s + long / 2, edge + (inwards * line.wide) / 2), line.wide, long);
      }
    }
    if (!before.isRed || !after.isRed) return;
    for (let s = 0; s < path.length - 0.05; s += 0.5) {
      const end = Math.min(path.length, s + 0.5);
      if ([s, end].every((t) => [left, right].every((side) => onRoad(path.beside(t, side * 0.99))))) red.push(ribbon(path, s, end, left, right, HEIGHT.red));
    }
  }

  for (const road of part.roads)
    for (const band of cycleBands(road)) {
      yield;
      if (!band.isTrack) addLane(band);
      else {
        const pieces = Math.ceil((band.end - band.start) / PIECE);
        const long = (band.end - band.start) / pieces;
        for (let k = 0; k < pieces; k++) {
          if (owns(band, band.start + (k + 0.5) * long)) addTrack(band.link.path, band.start + k * long, band.start + (k + 1) * long, band.from, band.to);
        }
      }
    }
  for (const node of part.nodes)
    for (const { in: link } of node.arms) {
      const passage = cyclePassage(link);
      if (!passage) continue;
      yield;
      yield* addPassage(passage);
    }

  if (lines.length) scene.add(instanced(onceShape('flat', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), paintMaterial(), lines, false));
  if (symbols.length) {
    const material = once('bicycle', () => {
      const map = canvasTexture(150, 256, (c) => {
        c.strokeStyle = '#dcdad2';
        drawBicycle(c, 150, 256);
      });
      return onGround(matt('#ffffff', { map, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.6 }), 2);
    });
    scene.add(instanced(onceShape('bicycle plane', () => new THREE.PlaneGeometry(SYMBOL.w, SYMBOL.h).rotateX(-Math.PI / 2)), material, symbols, false));
  }
  if (red.length) scene.add(merged(red, once('red lane', () => onGround(groundMaterial(surface('asphalt'), { tint: '#ff7d62', puddles: 1 }), 1)), false));
  if (tracks.length) scene.add(merged(tracks, once('cycle track', () => onGround(groundMaterial(surface('paving'), { tint: '#c4705c', puddles: 0.6 }), 1)), false));
}
