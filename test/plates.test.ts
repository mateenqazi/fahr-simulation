import { expect, it } from 'vitest';
import { CAR_MODELS, dress, lookOf, TAXI_PAINT } from '../src/core/car';
import { PLATE, plateOf, Plates, SPOTS, tilesOf } from '../src/render/car/plates';
import { frankfurt } from './helpers/city';

const many = Array.from({ length: 20000 }, (_, seed) => plateOf(seed * 7919));

it('writes plates in the German way, but only numbers that no authority issues', () => {
  for (const plate of many) {
    expect(plate).toMatch(/^[A-Z]{1,3} [B-DF-HJ-NPR-TV-Z]{1,2} 0\d{1,3}E?$/);
    expect(plate.replace(/ /g, '').length).toBeLessThanOrEqual(8);
    // Real numbers begin with 1 and have no zeros in front (Anlage 1 FZV).
    const number = plate.split(' ')[2].replace('E', '');
    expect(String(Number(number))).not.toBe(number);
    expect(plate).not.toMatch(/ (SS|HJ|KZ|NS) |18E?$|88/);
  }
});

it('comes mostly from Frankfurt, sometimes with an electric car, and stays the same', () => {
  const part = (test: RegExp) => many.filter((p) => test.test(p)).length / many.length;
  expect(part(/^F /)).toBeGreaterThan(0.5);
  expect(part(/^(OF|HG|MTK|HU|GG|FB|MZ|WI|DA) /)).toBeGreaterThan(0.2);
  expect(part(/E$/)).toBeGreaterThan(0.04);
  expect(part(/E$/)).toBeLessThan(0.1);
  expect(plateOf(42)).toBe(plateOf(42));
});

it('fills the plate from edge to edge', () => {
  for (const plate of many.slice(0, 500)) {
    const row = tilesOf(plate);
    expect(row[0].from).toBe(0);
    expect(row.at(-1)!.to).toBeCloseTo(PLATE.width);
    row.forEach((t, n) => {
      expect(t.sign).toBeGreaterThanOrEqual(0);
      expect(t.to).toBeGreaterThan(t.from);
      if (n) expect(t.from).toBeCloseTo(row[n - 1].to);
    });
  }
});

it('hangs the plates outside on both ends, and the text runs to the right for whoever reads it', () => {
  for (const heading of [0, 1.1, -2.4]) for (const model of Object.keys(CAR_MODELS) as (keyof typeof CAR_MODELS)[]) {
    const plates = new Plates(2);
    plates.begin();
    plates.put('F KT 042', model, { x: 10, z: 20, heading });
    plates.end();
    const { position, normal, uv } = plates.mesh.geometry.attributes;
    const points = position.count / 2;
    for (const end of [0, 1]) {
      const [a, b] = [end * points, end * points + 1];
      const out = { x: normal.getX(a), z: normal.getZ(a) };
      const forward = { x: Math.sin(heading), z: -Math.cos(heading) };
      expect(Math.sign(out.x * forward.x + out.z * forward.z)).toBe(end ? -1 : 1);
      // The reader looks against the normal; this is the right hand.
      const right = { x: out.z, z: -out.x };
      expect((position.getX(b) - position.getX(a)) * right.x + (position.getZ(b) - position.getZ(a)) * right.z).toBeGreaterThan(0);
      expect(uv.getX(b)).toBeGreaterThan(uv.getX(a));
      expect(position.getY(a + 2)).toBeGreaterThan(position.getY(a));
      const middle = Math.hypot(position.getX(a) - 10, position.getZ(a) - 20);
      expect(middle).toBeGreaterThan(SPOTS[model]![end ? 'rear' : 'front'].z - 0.05);
    }
  }
});

it('draws only the side of a car that can be seen', () => {
  const plates = new Plates(4);
  const drawn = (eye: { x: number; z: number }) => {
    plates.begin();
    plates.put('F KT 042', 'sedan', { x: 0, z: 0, heading: 0 }, undefined, eye);
    plates.end();
    return plates.mesh.geometry.drawRange.count;
  };
  expect(drawn({ x: 0, z: 20 })).toBe(drawn({ x: 0, z: -20 }));
  expect(drawn({ x: 0, z: 20 })).toBeGreaterThan(6);
  // One sign without size
  expect(drawn({ x: 20, z: 0 })).toBe(6);
});

it('gives each parked car around the driver its own plate and a usual colour', () => {
  for (const name of ['Bornheim', 'Nordend-Ost', 'Sachsenhausen-Nord']) {
    const town = frankfurt(name);
    const parked = [...town.parkedNear(town.start, 190)];
    expect(parked.length).toBeGreaterThan(10);
    const plates = parked.map((c) => ({ c, plate: plateOf(lookOf(c, false).seed) }));
    // Plates are drawn up to 48 m, so two that are farther apart than twice of that are never seen together.
    const twins = plates.filter((a, n) => plates.slice(n + 1).some((b) => a.plate === b.plate && Math.hypot(a.c.x - b.c.x, a.c.z - b.c.z) < 100));
    expect(twins).toEqual([]);
  }
  const looks = Array.from({ length: 5000 }, (_, n) => dress({ x: n * 3.1, z: n * -7.7, model: 'hatchback' }));
  const plain = looks.filter(({ paint }) => ['#767d83', '#4b5258', '#a9adb0', '#1c2024', '#2b2f33', '#ecebe5', '#dcdedd'].includes(paint)).length / looks.length;
  expect(plain).toBeGreaterThan(0.65);
  expect(plain).toBeLessThan(0.9);
  expect(dress({ x: 1, z: 2, model: 'sedan' }, true)).toMatchObject({ isTaxi: true, paint: TAXI_PAINT });
  expect(dress({ x: 1, z: 2, model: 'sedan' })).toEqual(dress({ x: 1, z: 2, model: 'sedan' }));
});
