import * as THREE from 'three/webgpu';
import { color, float, fwidth, hash, instanceIndex, mix, smoothstep, step, texture, userData, uv, vec3 } from 'three/tsl';
import { businessAt } from './business';
import type { Block, Shop, ShopKind, Town } from '../../../core/town';
import { LIVE } from '../../conditions';
import { boxInMetres, instanced, merged, painted } from '../../geometry';
import { canvasTexture, matt } from '../../materials';
import { once, onceShape } from '../../once';
import { surface } from '../../surfaces/library';
import { wallMaterial } from '../../surfaces/wallMaterial';
import { balcony, door, doorFrame, glassBalcony, plainFrame, shutters, WINDOW, windowFrame } from '../houses/parts';
import { addLandmarks, replacesBlock } from '../landmarks';
import type { Part } from '../part';
import { ERAS, type EraLook } from './eras';
import { FLOORS, sidesOf, type Side } from './plan';
import { isRaised } from './highrises';
import { drawRoof, pigment, roofPlan } from './roofs';
import { shopfrontsOf, shopsByBlock, type Shopfront } from './shopPlan';
import { Storefronts } from './storefronts';
import { Surfaces } from './surfaces';

/** Buildings are drawn in squares of this size, so that the computer can leave out what nobody sees. */
const SQUARE = 400 / 3;
/** From here on, in metres from the edge of a square, a window is only a picture. */
const FINE = 70;

/** Light plaster and sandstone, as on the old houses in the Westend; stone and metal for offices */
const PLASTER = ['#efe6d4', '#e9dcc0', '#f4f0e6', '#ddd3c0', '#e6d3b3', '#d9d6ce', '#ead9c8', '#d8c7ab', '#e8cfa9', '#f0e9dc', '#cfd3d0', '#e2c4ac'];
const STONE = ['#c3c6c6', '#99a1a6', '#d6d3cb', '#7d858a', '#c9bda8', '#b5aca0', '#dfe0dd'];
/** Metres of a storey in a monument, and how much larger its windows are */
const GRAND = { floor: 7, wide: 1.75, high: 0.42 };
/** Sandstone, as on most of them in Frankfurt */
const SANDSTONE = ['#d9c7a0', '#cfb98f', '#e0d2b4', '#c99f82'];
/** Without a list of real shops, some houses get one of these. */
const INVENTED: [ShopKind, string][] = [['bakery', 'Bäckerei'], ['florist', 'Blumen'], ['cafe', 'Café'], ['food', 'Obst & Gemüse'], ['books', 'Buchhandlung'], ['kiosk', 'Kiosk']];
/** Metres around a shop in which there is no other window or door on the ground floor */
const BESIDE_SHOP = 0.75;
const DOORS = ['#4a3020', '#2c4236', '#5b2723', '#2f3a45', '#6a4a2c'];

const pick = <T>(list: readonly T[], n: number) => list[Math.floor(n) % list.length];

const FRAMES = ['stone', 'plain', 'dark'] as const satisfies readonly EraLook['frame'][];

/** Everything in one square of the town */
class Square {
  /** Walls and roofs */
  readonly shell = new Surfaces();
  constructor(readonly brick: Surfaces) {}
  readonly trims: THREE.BufferGeometry[] = [];
  /** Windows by the kind of their frame */
  readonly windows: Record<EraLook['frame'], THREE.Matrix4[]> = { stone: [], plain: [], dark: [] };
  readonly panes: THREE.Matrix4[] = [];
  readonly balconies: THREE.Matrix4[] = [];
  readonly glassBalconies: THREE.Matrix4[] = [];
  readonly shutters: THREE.Matrix4[] = [];
  readonly shutterColors: string[] = [];
  readonly shops = new Storefronts();
  readonly doors: THREE.Matrix4[] = [];
  readonly doorColors: string[] = [];
}

/** A place on a wall: `s` metres along it, `y` above the ground, `out` in front of it */
function onSide({ from, along, out }: Side, s: number, y: number, more = 0, wide = 1, high = 1) {
  return new THREE.Matrix4()
    .makeRotationY(Math.atan2(out.x, out.z))
    .scale(new THREE.Vector3(wide, high, 1))
    .setPosition(from.x + along.x * s + out.x * more, y, from.z + along.z * s + out.z * more);
}

function addWalls(square: Square, { height, kind, brick, era, style }: Block, sides: Side[], paint: THREE.Color) {
  let start = 0;
  for (const { from, to, out, width } of sides) {
    if (!width) continue;
    (brick ? square.brick : square.shell).quad(
      [[to.x, 0, to.z], [from.x, 0, from.z], [from.x, height, from.z], [to.x, height, to.z]],
      [[start + width, 0], [start, 0], [start, height], [start + width, height]], [out.x, 0, out.z], paint,
    );
    start += width;
  }
  if (kind === 'shed') return;
  const band = (side: Side, y: number, high: number, deep: number, color: string) =>
    square.trims.push(painted(boxInMetres(side.width + deep, high, deep).applyMatrix4(onSide(side, side.width / 2, y, deep / 2 - 0.02)), color));
  const look = era && ERAS[era];
  const stone = look?.ledge ? pick(look.ledge, style / 3) : null;
  const floors = Math.max(1, Math.round((height - 0.35) / FLOORS[kind]));
  for (const side of sides) {
    // A wall against the next house needs no ledges.
    if (!side.bays.length) continue;
    if (look && !stone) {
      // Since the war, a wall has only a grey base and the edge of the roof.
      band(side, 0.25, 0.5, 0.05, '#8f8d86');
      band(side, height - 0.1, 0.2, look.roof === 'flat' ? 0.08 : 0.3, look.roof === 'flat' ? '#8b9194' : '#e6e3da');
      continue;
    }
    band(side, 0.35, 0.7, 0.1, stone ?? (kind === 'old' ? '#a99c8b' : '#7f8588'));
    band(side, height - 0.15, 0.34, kind === 'old' ? 0.34 : 0.14, stone ?? (kind === 'old' ? '#e2dac9' : '#8b9194'));
    if (kind === 'old' && height > 5) band(side, 3.55, 0.18, 0.13, stone ?? '#ddd4c2');
    // The houses of the founders' years show each storey.
    if (stone && side.isFront) for (let floor = 2; floor < floors; floor++) band(side, (height / floors) * floor, 0.11, 0.08, stone);
  }

}

/** Dormers sit on the steep, inset face of a mansard. */
function dormers(square: Square, { style, height }: Block, sides: Side[]) {
  for (const side of sides) {
    if (side.width < 5) continue;
    side.bays.forEach((s, n) => {
      if (n % 2 !== style % 2 || s < 1.4 || s > side.width - 1.4) return;
      const place = onSide(side, s, height, -0.75);
      square.trims.push(
        painted(boxInMetres(1.5, 2, 1.3).translate(0, 1, 0).applyMatrix4(place), '#e6ddcb'),
        painted(boxInMetres(1.8, 0.12, 1.6).translate(0, 2.05, 0.06).applyMatrix4(place), '#4b5056'),
      );
      square.windows.plain.push(onSide(side, s, height + 1.05, -0.09, 0.92, 0.95));
    });
  }
}

function addOpenings(square: Square, { height, kind, style, shop, tower, grand, era, floors: mapped }: Block, sides: Side[], fronts: readonly Shopfront[], isMapped: boolean) {
  const floors = mapped && height / mapped > 2.2 && height / mapped < 5 ? mapped : Math.max(1, Math.round((height - 0.35) / (grand ? GRAND.floor : FLOORS[kind])));
  const storey = (height - 0.25) / floors;
  const look = era && ERAS[era];
  const oneIn = (count: number) => count > 0 && style % count === 0;
  const hasBalcony = oneIn(look ? look.balconies : 3);
  const hasShutters = look ? oneIn(look.shutters) : style % 5 === 1;
  for (const side of sides) {
    if (!side.bays.length || height < 2.55) continue;
    const bays = side.bays;
    // A wide window must not touch the next one.
    const wide = Math.min(1, (bays.length > 1 ? bays[1] - bays[0] : side.width) / (WINDOW.w * (look?.window[0] ?? 1) + 0.55));
    // Keep an entrance beside the shop and never span a gap against a neighbouring building.
    const spacing = bays[1] - bays[0];
    const retail = !isMapped && !tower && !grand && side.isFront && height >= 4 && storey >= 2.95 && bays.length >= 3 &&
      spacing >= 2.4 && spacing <= 3.7 && (shop || (style % 7 === 0 && floors >= 3));
    const own = fronts.filter((f) => f.side === side);
    const isShop = (s: number) => own.some((f) => Math.abs(f.s - s) < f.width / 2 + BESIDE_SHOP);
    // The way to the flats is beside the shops; where they need the whole wall, there is none.
    const doors = bays.filter((s) => !isShop(s));
    const doorAt = !side.isFront ? -1 : retail ? bays[2] : doors.length ? doors[style % doors.length] : -1;
    const low = Math.min(1, storey / 3.7);
    for (const f of own) square.shops.add(f.shop.kind, f.shop.name, onSide(side, f.s, 0.11, 0.04), f.width, low);
    if (retail) square.shops.add(...pick(INVENTED, style), onSide(side, (bays[0] + bays[1]) / 2, 0.11, 0.04), 2 * spacing - 0.5, low);
    for (const s of bays) {
      for (let floor = 0; !tower && floor < floors; floor++) {
        if (floor === 0 && (s === doorAt || isShop(s) || (retail && s <= bays[1]))) continue;
        const y = storey * (floor + 0.55);
        if (kind === 'modern') {
          square.panes.push(onSide(side, s, y, 0.05, Math.min(2.64, side.width * 0.88) / WINDOW.w, Math.min(1.55, storey * 0.45)));
          continue;
        }
        const place = grand ? onSide(side, s, y, 0.045, GRAND.wide, storey * GRAND.high) : onSide(side, s, y, 0.045, wide * (look?.window[0] ?? 1), Math.min(1.16, storey * 0.37) * (look?.window[1] ?? 1));
        square.windows[look?.frame ?? 'stone'].push(place);
        if (grand || !side.isFront) continue;
        const isDark = look?.frame === 'dark';
        // Glass balconies are 3 metres wide: only every third window has one, and none reaches over the corner.
        const hasOne = isDark ? bays.indexOf(s) % 3 === 1 && s > 1.5 && side.width - s > 1.5 : s === bays[bays.length >> 1];
        // Wide windows have wide shutters. They need the space up to the next ones, and on the ground floor that of the house number.
        const stretch = look?.window[0] ?? 1;
        const shutter = 1.25 * stretch;
        if (floor > 0 && floor < 6 && hasBalcony && hasOne && side.width > 5)
          (isDark ? square.glassBalconies : square.balconies).push(onSide(side, s, y - 0.98));
        else if (hasShutters && floors <= 5 && s > shutter && side.width - s > shutter && (stretch <= 1 || (spacing >= 2 * shutter && floor > 0))) {
          square.shutters.push(place);
          square.shutterColors.push(pick(['#405d54', '#53616c', '#773f34', '#6b7965'], style / 5));
        }
      }
    }
    if (doorAt < 0) continue;
    square.doors.push(onSide(side, doorAt, 0.1, 0.085));
    square.doorColors.push(pick(DOORS, style / 7));
  }
}

/** A small house for a kiosk that is in no building. It looks to the street and stands on the pavement. */
function addKiosk(square: Square, shop: Shop, town: Town) {
  const [w, d, h] = [3.4, 2.2, 3.7];
  const { road, along, far, right } = town.network.locate(shop);
  if (!right || far < road.half + d / 2 + 1.2) return;
  const s = Math.min(road.path.length, Math.max(0, along));
  const { heading } = road.path.pose(s);
  // `out` looks from the kiosk to the road.
  const out = { x: -Math.cos(heading) * Math.sign(right), z: -Math.sin(heading) * Math.sign(right) };
  const wall = { x: -out.z, z: out.x };
  const corner = (a: number, b: number) => ({ x: shop.x + wall.x * a + out.x * b, z: shop.z + wall.z * a + out.z * b });
  if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].some(([a, b]) => town.hitsBuilding(corner(a * (w / 2 + 0.4), b * (d / 2 + 0.4))))) return;
  const turn = new THREE.Matrix4().makeRotationY(Math.atan2(out.x, out.z)).setPosition(shop.x, 0.1, shop.z);
  square.trims.push(
    painted(boxInMetres(w, h, d).translate(0, h / 2, 0).applyMatrix4(turn), '#ddd2b8'),
    painted(boxInMetres(w + 0.7, 0.16, d + 0.9).translate(0, h + 0.06, 0.15).applyMatrix4(turn), '#5a5f62'),
  );
  square.shops.add('kiosk', shop.name, turn.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, d / 2 + 0.02)), w - 0.5);
}

/** 0 before `at` and 1 behind it. The edge is as wide as a pixel; a hard one would flicker in small windows. */
function edgeAt(at: THREE.Node<'float'> | number, value: THREE.Node<'float'>) {
  const half = fwidth(value).mul(0.5).max(1e-4);
  const middle = typeof at === 'number' ? float(at) : at;
  return smoothstep(middle.sub(half), middle.add(half), value);
}

/**
 * The number of a window in its part of the city. It decides about curtains and light, so a window keeps it when its picture
 * from far away gives way to the fine model: `first` is the number of the first window that a mesh draws.
 */
const windowNumber = () => instanceIndex.add(userData('first', 'uint') as unknown as THREE.Node<'uint'>);
const from = <T extends THREE.Object3D>(first: number, mesh: T) => Object.assign(mesh, { userData: { first } });

/**
 * Pictures of windows for a whole part, in one mesh for each kind of frame. Where the fine windows are shown, the pictures
 * shrink to nothing, so that the others need no mesh of their own.
 */
export class FarWindows {
  constructor(readonly mesh: THREE.InstancedMesh, private readonly places: readonly THREE.Matrix4[]) {}

  /** Shows or hides `count` pictures from the number `first` on. */
  show(first: number, count: number, isShown: boolean) {
    const { instanceMatrix } = this.mesh;
    for (let n = first; n < first + count; n++) {
      if (isShown) this.places[n].toArray(instanceMatrix.array, n * 16);
      else instanceMatrix.array.fill(0, n * 16, (n + 1) * 16);
    }
    // Only these go to the graphics card.
    instanceMatrix.addUpdateRange(first * 16, count * 16);
    instanceMatrix.needsUpdate = true;
  }
}

/** Deep reveals, pleated curtains, and roller shades at different heights; x and y go from 0 to 1 over the glass. */
function rooms(x: THREE.Node<'float'>, y: THREE.Node<'float'>) {
  const seed = hash(windowNumber());
  const edge = x.sub(0.5).abs().mul(2);
  const cloth = smoothstep(seed.mul(0.44).add(0.33), seed.mul(0.44).add(0.42), edge);
  // Pleats that are smaller than a pixel become one even colour.
  const folds = x.mul(76);
  const pleat = folds.sin().mul(0.14).mul(float(1).sub(smoothstep(0.8, 2.4, fwidth(folds)))).add(0.76);
  const blind = step(0.7, seed).mul(edgeAt(seed.mul(1.7).sub(0.85), y));
  const mask = cloth.mul(pleat).max(blind);
  const room = mix(color('#12222c'), color('#547383'), y.mul(0.65));
  const curtains = mix(color('#786659'), color('#c2b9a2'), seed);
  const shade = smoothstep(0.02, 0.22, float(1).sub(y)).mul(0.55).add(0.45);
  const lit = step(0.52, hash(windowNumber().add(911)));
  const light = mix(color('#ffbd75'), color('#ffddaa'), seed);
  return {
    color: mix(room, curtains, mask.mul(0.68)).mul(shade),
    glow: light.mul(lit).mul(LIVE.lamps).mul(float(1).sub(mask.mul(0.72))).mul(shade).mul(0.72),
  };
}

/** Windows as a picture: a frame, bars and glass. The rooms are the same as in the fine windows. */
/** Stone and frame. Darker ones than these would count as glass, which is found by its darkness. */
const FAR_FRAMES: Record<EraLook['frame'], [stone: string, frame: string]> = { stone: ['#cfcac0', '#f4f2ec'], plain: ['#eeece5', '#f4f2ec'], dark: ['#8a9095', '#868c91'] };
function farWindows([stone, frame]: [string, string] = FAR_FRAMES.stone) {
  const picture = canvasTexture(64, 88, (c) => {
    c.fillStyle = stone;
    c.fillRect(0, 0, 64, 88);
    c.fillStyle = frame;
    c.fillRect(7, 9, 50, 70);
    c.fillStyle = '#222b32';
    for (const [x, y, w, h] of [[11, 13, 19, 14], [34, 13, 19, 14], [11, 31, 19, 44], [34, 31, 19, 44]]) c.fillRect(x, y, w, h);
  });
  const material = new THREE.MeshStandardNodeMaterial({ map: picture, roughness: 0.35 });
  const glass = float(1).sub(smoothstep(0.02, 0.2, texture(picture, uv()).g));
  const inside = (at: THREE.Node<'float'>, size: number, frame: number) => at.sub(0.5).mul((size + frame) / size).add(0.5).clamp(0, 1);
  const { color: room, glow } = rooms(inside(uv().x, WINDOW.w, 0.26), inside(uv().y, WINDOW.h, 0.28));
  material.colorNode = mix(texture(picture, uv()).rgb, room, glass);
  material.emissiveNode = glow.mul(glass);
  return material;
}

function apartmentGlass() {
  const glass = new THREE.MeshStandardNodeMaterial({ roughness: 0.18, metalness: 0.15 });
  const { color: room, glow } = rooms(uv().x, uv().y);
  glass.colorNode = room;
  glass.emissiveNode = glow;
  return glass;
}

/** Large panes of offices, with a dark metal frame in the material itself */
function paneMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.07, metalness: 0.25 });
  const [x, y] = [uv().x, uv().y];
  const edge = float(1).sub(edgeAt(0.03, x).mul(edgeAt(0.97, x).oneMinus()).mul(edgeAt(0.04, y)).mul(edgeAt(0.96, y).oneMinus()).mul(float(1).sub(edgeAt(0.49, x).mul(edgeAt(0.51, x).oneMinus()))));
  const number = hash(instanceIndex);
  const glazing = mix(color('#1b303a'), color('#587d90'), y.mul(number.mul(0.6).add(0.4)));
  const blinds = step(0.71, number).mul(edgeAt(number.mul(1.5).sub(0.7), y));
  material.colorNode = mix(mix(glazing, color('#a7a69d'), blinds.mul(0.55)), color('#546069'), edge);
  const lit = step(0.6, hash(instanceIndex.add(77)));
  material.emissiveNode = vec3(mix(color('#ffe9c8'), color('#dfeaff'), number)).mul(lit).mul(edge.oneMinus()).mul(LIVE.lamps).mul(0.5);
  return material;
}

/** After so many buildings, the picture may go on. */
const STEP = 8;

/**
 * All real buildings of a part. It works in small steps, so that the picture does not stop while driving.
 * Returns a function that shows the fine windows around a point.
 */
export function* addBlocks(scene: THREE.Object3D, part: Part): Generator<void, (x: number, z: number) => void> {
  const { town, blocks, square: corner } = part;
  const squares = new Map<string, { square: Square; x: number; z: number }>();
  const tiles = new Surfaces(), bricks = new Surfaces();
  let count = 0;
  const isMapped = !!town.life && !!corner;
  const { inside, alone } = isMapped ? shopsByBlock(town, blocks, corner) : { inside: new Map<Block, Shop[]>(), alone: [] };
  yield;
  for (const block of blocks) {
    if (++count % STEP === 0) yield;
    // A landmark has its own model on the same ground plan.
    if (replacesBlock(town, block)) continue;
    const [i, j] = [Math.floor(block.outline[0].x / SQUARE), Math.floor(block.outline[0].z / SQUARE)];
    const key = `${i},${j}`;
    if (!squares.has(key)) squares.set(key, { square: new Square(bricks), x: (i + 0.5) * SQUARE, z: (j + 0.5) * SQUARE });
    const { square } = squares.get(key)!;
    const sides = sidesOf(block, town);
    const fronts = inside.has(block) ? shopfrontsOf(inside.get(block)!, sides, town) : [];
    // Older maps only carry the business points in details.json.
    if (!town.life && town.details && !block.tower && !block.grand) {
      for (const side of sides) {
        const business = businessAt(town, block, side);
        if (!business) continue;
        const shop: Shop = { ...business, kind: 'shop' };
        fronts.push(...shopfrontsOf([shop], sides, town));
      }
    }
    // The skyline draws the walls of a high-rise, near and far.
    if (block.tower || (town.squares && isRaised(block))) {
      addOpenings(square, { ...block, tower: true }, sides, fronts, isMapped || !!town.details);
      continue;
    }
    const plan = roofPlan(block);
    const look = block.era && ERAS[block.era];
    const brick = block.brick || (look ? look.brick > 0 && !block.wallColor && block.style % look.brick === 0 : !block.grand && !block.wallColor && block.kind === 'old' && block.style % 11 === 0);
    const building = { ...block, height: plan.eaves, brick };
    const base = block.grand ? pick(SANDSTONE, block.style) : brick ? '#fff4e8' : look ? pick(look.walls, block.style) : block.kind === 'modern' ? pick(STONE, block.style) : block.kind === 'shed' ? '#c9c5bc' : pick(PLASTER, block.style);
    const tint = pigment(block.wallColor, base);
    addWalls(square, building, sides, tint);
    if (drawRoof(tiles, square.shell, block, plan, tint)) dormers(square, building, sides);
    addOpenings(square, building, sides, fronts, isMapped || !!town.details);
  }

  for (const shop of alone) {
    const [i, j] = [Math.floor(shop.x / SQUARE), Math.floor(shop.z / SQUARE)];
    const found = squares.get(`${i},${j}`);
    if (found) addKiosk(found.square, shop, town);
  }

  yield* addLandmarks(scene, part);

  const plaster = once('city plaster', () => wallMaterial(surface('plaster'), { bumps: 0.8, facade: true }));
  const roofs = once('city tiles', () => wallMaterial(surface('roofTiles'), { bumps: 0.55 }));
  const masonry = once('city brick', () => wallMaterial(surface('brick'), { facade: true }));
  // One roof batch and one masonry batch per 400 m tile, even in a dense residential area.
  if (!tiles.empty) scene.add(merged([tiles.build()], roofs));
  if (!bricks.empty) scene.add(merged([bricks.build()], masonry));
  const wood = once('furniture', () => matt('#ffffff', { vertexColors: true, roughness: 0.6 }));
  const paint = once('door paint', () => matt('#ffffff', { vertexColors: true, roughness: 0.55 }));
  const glass = onceShape('window glass', () => new THREE.PlaneGeometry(WINDOW.w, WINDOW.h));
  const picture = onceShape('window picture', () => new THREE.PlaneGeometry(WINDOW.w + 0.26, WINDOW.h + 0.28));
  const levels: { x: number; z: number; fine: THREE.Group; far: { windows: FarWindows; first: number; count: number }[]; shops: Storefronts }[] = [];

  // From far away, all windows of the part are one mesh for each kind of frame, and so are the panes of the offices.
  const cells = [...squares.values()];
  const far = {} as Record<EraLook['frame'], FarWindows | null>;
  for (const frame of FRAMES) {
    yield;
    const places = cells.flatMap(({ square }) => square.windows[frame]);
    far[frame] = places.length ? new FarWindows(from(0, instanced(picture, once(`far windows ${frame}`, () => farWindows(FAR_FRAMES[frame])), places, false)), places) : null;
    if (far[frame]) scene.add(far[frame].mesh);
  }
  yield;
  const panes = cells.flatMap(({ square }) => square.panes);
  if (panes.length) scene.add(instanced(glass, once('panes', paneMaterial), panes, false));
  const drawn: Record<EraLook['frame'], number> = { stone: 0, plain: 0, dark: 0 };

  for (const { square, x, z } of cells) {
    yield;
    if (!square.shell.empty || square.trims.length) scene.add(merged([square.shell.build(), ...square.trims], plaster));
    yield;
    const fine = new THREE.Group();
    fine.visible = false;
    square.shops.build(scene);
    if (square.shutters.length) {
      const pairs = instanced(onceShape('city shutters', shutters), wood, square.shutters, false);
      square.shutterColors.forEach((c, i) => pairs.setColorAt(i, new THREE.Color(c)));
      fine.add(pairs);
    }
    const doors = instanced(onceShape('door', door), paint, square.doors, false);
    square.doorColors.forEach((c, n) => doors.setColorAt(n, new THREE.Color(c)));
    fine.add(
      instanced(onceShape('window frame', windowFrame), wood, square.windows.stone, false),
      instanced(onceShape('plain window frame', plainFrame), wood, square.windows.plain, false),
      instanced(onceShape('dark window frame', () => plainFrame('#3b4045')), wood, square.windows.dark, false),
      // One for each kind, with the same numbers as in the picture from far away
      ...FRAMES.map((frame) => from(drawn[frame], instanced(glass, once('apartment glass', apartmentGlass), square.windows[frame], false))),
      instanced(onceShape('balcony', balcony), wood, square.balconies),
      instanced(onceShape('glass balcony', glassBalcony), wood, square.glassBalconies),
      instanced(onceShape('door frame', doorFrame), wood, square.doors, false),
      doors,
    );
    scene.add(fine);
    const pictures = FRAMES.flatMap((frame) => {
      const [windows, first, count] = [far[frame], drawn[frame], square.windows[frame].length];
      drawn[frame] += count;
      return windows && count ? [{ windows, first, count }] : [];
    });
    levels.push({ x, z, fine, far: pictures, shops: square.shops });
  }
  return (x, z) => {
    for (const level of levels) {
      // A hysteresis band avoids swapping models on every frame near a boundary.
      // The nearest house of the square counts: the driver must not see the change.
      const [dx, dz] = [Math.abs(level.x - x), Math.abs(level.z - z)].map((d) => Math.max(0, d - SQUARE / 2));
      const metres = Math.hypot(dx, dz);
      level.shops.show(metres);
      const isNear = metres < FINE + (level.fine.visible ? 12 : 0);
      if (level.fine.visible === isNear) continue;
      level.fine.visible = isNear;
      for (const { windows, first, count } of level.far) windows.show(first, count, !isNear);
    }
  };
}
