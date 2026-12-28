import * as THREE from 'three/webgpu';
import { lights, renderOutput, vec4, uniform } from 'three/tsl';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Conditions, Daytime } from '../src/core/conditions';
import { solar } from '../src/core/solar';
import type { Snapshot } from '../src/core/weather';
import { clockOf } from '../src/render/car/cockpit/info';
import { hazeOf, lookOf, sunThrough, type Look } from '../src/render/conditions';
import { addRain } from '../src/render/rain';
import { Sky } from '../src/render/sky';
import { skyPicture } from '../src/render/sky/skyPicture';
import { groundMaterial } from '../src/render/surfaces/groundMaterial';
import { surface } from '../src/render/surfaces/library';
import { wallMaterial } from '../src/render/surfaces/wallMaterial';
import { GRADE, usePhotoTone } from '../src/render/tone';

type Rgb = [number, number, number];
const linear = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The picture of the sky as numbers; there is no browser here. */
let image: { data: Uint8ClampedArray };
beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (i: typeof image) => (image = i),
    }) }),
  });
});
afterAll(() => void vi.unstubAllGlobals());

/** Light that arrives from the sky picture on a surface that looks up, and on one that looks down */
function skyLight(look: Look) {
  skyPicture(look, false);
  const [up, down]: [Rgb, Rgb] = [[0, 0, 0], [0, 0, 0]];
  for (let y = 0; y < 512; y += 4) {
    const angle = (0.5 - (y + 0.5) / 512) * Math.PI;
    const share = (Math.cos(angle) * Math.PI / 128) * (2 * Math.PI / 256) * Math.abs(Math.sin(angle));
    for (let x = 0; x < 1024; x += 4)
      for (let k = 0; k < 3; k++) (angle > 0 ? up : down)[k] += linear(image.data[(y * 1024 + x) * 4 + k]) * share;
  }
  return { up, down };
}

/** Sun and shade on open ground, in the units of three.js */
function light(look: Look) {
  const sky = new Sky(new THREE.Scene());
  sky.look = look;
  const { up, down } = skyLight(look);
  const env = look.ambient * 0.55;
  const { sun } = look;
  const direct = sun.strength * Math.max(0, sun.from[1] / Math.hypot(...sun.from));
  const fill = look.fill * (0.78 + 0.22 * look.clouds) * 0.93;
  return { direct, shade: luminance(up) * env + fill, below: luminance(down) * env, up };
}

const TIMES: Daytime[] = ['morning', 'noon', 'day', 'evening'];
const clear = (daytime: Daytime): Conditions => ({ daytime, weather: 'clear' });
const sample = (more: Partial<Snapshot> = {}): Snapshot => ({ temperature_2m: 15, precipitation: 0, snowfall: 0, cloud_cover: 0, visibility: 24000, wind_speed_10m: 10, ...more });
const horizontal = ({ sun: { strength, from } }: Look) => strength * Math.max(0, from[1] / Math.hypot(...from));

describe('sun', () => {
  it.each(TIMES)('stands in the %s where it is on 21 June at the time on the clock of the car', (daytime) => {
    const clock = clockOf({ daytime, time: 0 } as never).padStart(5, '0');
    const real = new THREE.Vector3(...solar(Date.parse(`2026-06-21T${clock}:00+02:00`)).from);
    const shown = new THREE.Vector3(...lookOf(clear(daytime)).sun.from);
    expect(THREE.MathUtils.radToDeg(shown.angleTo(real))).toBeLessThan(0.6);
  });
  it('leaves a clear day a shade with 15 to 25 % of the light, and up to 38 % with a low sun', () => {
    for (const daytime of TIMES) {
      const { direct, shade } = light(lookOf(clear(daytime)));
      const share = shade / (shade + direct);
      const [from, to] = daytime === 'noon' || daytime === 'day' ? [0.15, 0.25] : [0.28, 0.38];
      expect(share, daytime).toBeGreaterThan(from);
      expect(share, daytime).toBeLessThan(to);
    }
  });
  it('gives a surface that looks down much less light than one that looks up', () => {
    for (const weather of ['clear', 'rain'] as const) {
      const { shade, below } = light(lookOf({ daytime: 'day', weather }));
      expect(below / shade).toBeLessThan(0.7);
      expect(below / shade).toBeGreaterThan(0.2);
    }
  });
  it('goes away behind live clouds, and the picture does not get dark', () => {
    expect(sunThrough(0)).toBe(1);
    expect(sunThrough(1)).toBe(0);
    let before = Infinity;
    const open = lookOf({ ...clear('day'), snapshot: sample() });
    const all = (l: Look) => { const { direct, shade } = light(l); return (direct + shade) * l.exposure; };
    for (const cloud_cover of [0, 25, 50, 75, 100]) {
      const look = lookOf({ ...clear('day'), snapshot: sample({ cloud_cover }) });
      expect(horizontal(look)).toBeLessThan(before);
      before = horizontal(look);
      expect(all(look) / all(open)).toBeGreaterThan(0.45);
    }
    expect(before).toBe(0);
  });
  it('gives a usable picture at every hour of a real day', () => {
    for (const month of ['06', '12'])
      for (let hour = 0; hour < 24; hour++) {
        const solarTime = Date.parse(`2026-${month}-21T${String(hour).padStart(2, '0')}:00:00Z`);
        const look = lookOf({ daytime: solar(solarTime).daytime, weather: 'clear', solarTime });
        for (const v of [look.exposure, look.ambient, look.fill, look.fog, look.lamps]) expect(Number.isFinite(v)).toBe(true);
        expect(look.exposure).toBeGreaterThan(1);
        expect(look.exposure).toBeLessThan(2.7);
      }
  });
});

describe('haze and snow', () => {
  it('leaves houses clear on a clear day, and takes the live visibility as it is', () => {
    const { fog } = lookOf(clear('day'));
    expect(Math.exp(-300 * fog)).toBeGreaterThan(0.9);
    expect(Math.exp(-2500 * fog)).toBeGreaterThan(0.4);
    expect(lookOf({ ...clear('day'), snapshot: sample({ visibility: 5000 }) }).fog).toBeCloseTo(hazeOf(5000), 9);
  });
  it('shows snow only when the live weather has it, less of it when it melts, and no puddles', () => {
    const snowing = (temperature_2m: number) => lookOf({ daytime: 'day', weather: 'rain', snapshot: sample({ snowfall: 0.4, temperature_2m, cloud_cover: 100, visibility: 1500 }) });
    expect(snowing(-2).snow).toBe(1);
    expect(snowing(3).snow).toBeCloseTo(0.4);
    expect(snowing(-2).wet).toBeLessThan(0.4);
    expect(lookOf({ daytime: 'day', weather: 'rain' }).snow).toBe(0);
    expect(lookOf({ daytime: 'day', weather: 'rain', snapshot: sample({ precipitation: 1 }) }).snow).toBe(0);
  });
});

/** The same curve as tone.ts with AgX of three.js, for numbers without a graphics card */
function photo(c: number[], exposure: number) {
  const times = (m: number[][], v: number[]) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const inside = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0113], [0.0164, 0.088, 0.8956]];
  const outside = [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]];
  const inset = [[0.856627153315983, 0.0951212405381588, 0.0482516061458583], [0.137318972929847, 0.761241990602591, 0.101439036467562], [0.11189821299995, 0.0767994186031903, 0.811302368396859]];
  const outset = [[1.1271005818144368, -0.11060664309660323, -0.016493938717834573], [-0.1413297634984383, 1.157823702216272, -0.016493938717834257], [-0.14132976349843826, -0.11060664309660294, 1.2519364065950405]];
  const curve = (x: number) => 15.5 * x ** 6 - 40.14 * x ** 5 + 31.96 * x ** 4 - 6.868 * x ** 3 + 0.4298 * x ** 2 + 0.1191 * x - 0.00232;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const film = times(inset, times(inside, c.map((v) => v * exposure))).map((v) => curve(clamp((Math.log2(Math.max(v, 1e-10)) + 12.47393) / 16.5)));
  const graded = times(outside, times(outset, film).map((v) => Math.max(0, v) ** 2.2)).map((v) => clamp(v) ** GRADE.contrast * GRADE.light) as Rgb;
  const grey = luminance(graded);
  return graded.map((v) => { const l = clamp(grey + (v - grey) * GRADE.colour); return 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055); });
}

describe('brightness', () => {
  const shown = (albedo: number, look: Look, isSunny: boolean) => {
    const { direct, shade } = light(look);
    return photo([albedo, albedo, albedo].map((a) => (a * (shade + (isSunny ? direct : 0))) / Math.PI), look.exposure)[1];
  };
  it('shows asphalt, slabs and white as an ordinary photograph does', () => {
    const table: string[] = [];
    for (const weather of ['clear', 'rain', 'fog'] as const)
      for (const daytime of [...TIMES, 'night'] as const) {
        const look = lookOf({ daytime, weather });
        const wet = weather === 'rain' ? 0.48 : 1;
        table.push([weather, daytime, ...[0.1 * wet, 0.3, 0.8].flatMap((a) => [true, false].map((s) => Math.round(shown(a, look, s))))].join(' '));
        if (daytime === 'night') continue;
        const [road, white] = [shown(0.1 * wet, look, true), shown(0.8, look, true)];
        // On a rainy evening, the road is darker, as it is outside.
        expect(road, `${weather} ${daytime}`).toBeGreaterThan(daytime === 'evening' ? 36 : 48);
        expect(road, `${weather} ${daytime}`).toBeLessThan(135);
        expect(white, `${weather} ${daytime}`).toBeGreaterThan(165);
        expect(white, `${weather} ${daytime}`).toBeLessThan(245);
        if (weather === 'clear') expect(shown(0.1, look, false), daytime).toBeGreaterThan(30);
      }
    console.log(table.join('\n'));
  });
  it('gives road, slabs and kerb their natural brightness', () => {
    // What groundMaterial makes of the usual brightness of a picture
    const albedo = (name: 'asphalt' | 'paving' | 'plaster', tint = 1) => { const { mean } = surface(name); return mean * tint * (mean * 0.9 + 0.72); };
    expect(albedo('asphalt')).toBeCloseTo(0.1, 1);
    expect(Math.abs(albedo('asphalt') - 0.1)).toBeLessThan(0.01);
    expect(Math.abs(albedo('paving') - 0.3)).toBeLessThan(0.03);
    expect(Math.abs(albedo('plaster', linear(0x8d)) - 0.3)).toBeLessThan(0.04);
  });
});

/** Writes the program for the graphics card as WebGPU and WebGL 2 would get it. A mistake in the nodes shows here, not in the browser. */
describe('programs for the graphics card', () => {
  type Builder = { scene: unknown; material: unknown; camera: unknown; context: Record<string, unknown>; lightsNode: unknown; environmentNode: unknown; fogNode: unknown; build(): void; fragmentShader: string; vertexShader: string };
  const build = (forceWebGL: boolean, material: THREE.Material, scene: THREE.Scene, object: THREE.Object3D) => {
    const renderer = new THREE.WebGPURenderer({ canvas: { addEventListener() {}, removeEventListener() {}, style: {} } as never, forceWebGL });
    // Nothing is drawn here, so no buffer has to be shared.
    Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
    const backend = renderer.backend as unknown as { createNodeBuilder(o: unknown, r: unknown): Builder };
    const builder = backend.createNodeBuilder(object, renderer);
    const camera = new THREE.PerspectiveCamera();
    Object.assign(builder, { scene, material, camera, lightsNode: lights([]), environmentNode: null, fogNode: scene.fogNode });
    builder.context.material = material;
    builder.build();
    return builder;
  };
  it.each([false, true])('are complete for ground, walls, snow, haze and the curve (WebGL: %s)', (forceWebGL) => {
    const scene = new THREE.Scene();
    new Sky(scene);
    const plate = new THREE.PlaneGeometry(1, 1);
    const names = ['asphalt', 'paving'] as const;
    for (const name of names) {
      const material = groundMaterial(surface(name), { puddles: name === 'asphalt' ? 1 : 0.6 });
      const { fragmentShader } = build(forceWebGL, material, scene, new THREE.Mesh(plate, material));
      expect(fragmentShader.length).toBeGreaterThan(1000);
      expect(fragmentShader).toContain('smoothstep');
    }
    const wall = wallMaterial(surface('roofTiles'));
    expect(build(forceWebGL, wall, scene, new THREE.Mesh(plate, wall)).fragmentShader.length).toBeGreaterThan(1000);
    const rain = addRain(scene);
    expect(build(forceWebGL, rain.material as THREE.Material, scene, rain).vertexShader).toContain('sin');
  });
  it.each([false, true])('use the own curve in the last step (WebGL: %s)', (forceWebGL) => {
    const renderer = new THREE.WebGPURenderer({ canvas: { addEventListener() {}, removeEventListener() {}, style: {} } as never, forceWebGL });
    // Nothing is drawn here, so no buffer has to be shared.
    Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
    usePhotoTone(renderer);
    const material = new THREE.NodeMaterial();
    material.fragmentNode = renderOutput(vec4(uniform(new THREE.Color('#888888')), 1), renderer.toneMapping, THREE.SRGBColorSpace);
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    const builder = (renderer.backend as unknown as { createNodeBuilder(o: unknown, r: unknown): Builder }).createNodeBuilder(mesh, renderer);
    Object.assign(builder, { scene, material, camera: new THREE.PerspectiveCamera(), lightsNode: lights([]) });
    builder.context.material = material;
    builder.build();
    expect(builder.fragmentShader).toContain('log2');
    expect(builder.fragmentShader).toContain(String(GRADE.contrast));
  });
});
