import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { numbersOf } from '../tools/addresses.mjs';
import { AddressBook, createCity, findStreet, setAddresses, spotAt, startAt, type Address, type AddressFile, type CityFiles, type Town } from '../src/core/town';
import { CLEAR_DAY } from '../src/core/conditions';
import { Exam } from '../src/core/exam';
import { seeded } from '../src/core/random';
import { addHouseNumbers, housesIn, plateShape, platesOn, plateTexts, type NumberPlate } from '../src/render/town/houseNumbers';
import { shopfrontsOf, shopsByBlock } from '../src/render/town/blocks/shopPlan';
import { sidesOf } from '../src/render/town/blocks/plan';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const files = { streets: read('streets'), land: read('land'), places: read('places'), life: read('life'), square: async (key: string) => read(key) } as CityFiles;
const file: AddressFile = read('addresses');
const book = new AddressBook(file);
let town: Town;
let all: Address[];
beforeAll(() => {
  town = createCity(files, 'Bornheim');
  all = book.streets.flatMap((s) => book.in(s));
});
const startOf = (house: Address, on = town) => startAt(on.network, house, files.streets.crossings);
const saying = (found: ReturnType<AddressBook['find']>) => found?.address && `${found.street} ${found.address.number}`;

describe('the list of real addresses', () => {
  it('divides the numbers of a house as people look for them', () => {
    expect(numbersOf('12-14')).toEqual(['12', '14']);
    expect(numbersOf('3a;3b')).toEqual(['3a', '3b']);
    expect(numbersOf('9-9b')).toEqual(['9', '9a', '9b']);
    expect(numbersOf('12a-c')).toEqual(['12a', '12b', '12c']);
    expect(numbersOf('36 - 38 A')).toEqual(['36', '38a']);
    expect(numbersOf('1-999')).toEqual(['1', '999']);
    expect(numbersOf('9 ½')).toEqual(['9 ½']);
  });
  it('knows the houses of the whole city and is small enough', () => {
    expect(all.length).toBeGreaterThan(88000);
    expect(readFileSync('public/maps/frankfurt/addresses.json').length).toBeLessThan(1.6e6);
    expect(all.filter((a) => a.isEstimated).length).toBeLessThan(20);
  });
  it('finds an address however somebody writes it', () => {
    for (const written of ['Berger Straße 212', 'berger strasse 212', ' Berger Str. 212 ', 'Bergerstr.212', 'BERGER STR 212', 'Berger Straße 212, 60385 Frankfurt am Main', '212 Berger Straße']) {
      const found = book.find(written);
      expect(saying(found), written).toBe('Berger Straße 212');
      expect(found!.isExact).toBe(true);
    }
    expect(saying(book.find('Römerberg 23'))).toBe(saying(book.find('roemerberg 23')));
    expect(book.find('berger str.')).toMatchObject({ street: 'Berger Straße', wanted: '', address: null });
    expect(book.find('Champs-Élysées 5')).toBeNull();
    expect(book.find('')).toBeNull();
    expect(book.find('212')).toBeNull();
  });
  it('knows houses where they really are', () => {
    // The town hall is at Römerberg 23 (tools/coordinates.mjs, landmarks).
    const { address } = book.find('Römerberg 23')!;
    expect(Math.hypot(address!.x - 1328, address!.z - 890)).toBeLessThan(60);
  });
  it('gives the nearest number of the street when there is no such house', () => {
    const found = book.find('Berger Straße 9999')!;
    expect(found.isExact).toBe(false);
    const most = Math.max(...book.in('Berger Straße').map((a) => parseInt(a.number, 10)));
    expect(parseInt(found.address!.number, 10)).toBeGreaterThanOrEqual(most - 1);
  });
  it('tells a driver the nearest number', () => {
    const { address } = book.find('Berger Straße 212')!;
    expect(book.nearestNumber(address!, 'Berger Straße')).toBe('212');
    expect(book.nearestNumber({ x: 90000, z: 0 }, 'Berger Straße')).toBeNull();
  });
});

describe('a drive from an address', () => {
  /** What is wrong with a start; empty when it is a legal place */
  const problems = (house: Address) => {
    const start = startOf(house);
    if (!start) return ['no start'];
    const { network } = town;
    const link = network.links.find((l) => l.from.id === start.from && l.to.id === start.to)!;
    const at = link.path.beside(start.along, link.lanes[0]);
    const wrong: string[] = [];
    if (link.closed) wrong.push('closed');
    if (link.road.name !== start.street) wrong.push('another street');
    if (!network.onRoad(at)) wrong.push('beside the road');
    if (start.along < link.from.reach + 5 || start.along > link.path.length - link.to.reach - 5) wrong.push('in a junction');
    for (const c of town.crossings) if (c.road === link.road && Math.abs((link === link.road.links[0] ? c.metres : link.path.length - c.metres) - start.along) < 5) wrong.push('on a zebra');
    if (Math.abs(Math.hypot(at.x - house.x, at.z - house.z) - start.far) > 0.01) wrong.push('wrong distance');
    return wrong;
  };
  it('is legal for 300 houses anywhere in the city, and near nearly all of them', () => {
    const random = seeded(23);
    const sample = Array.from({ length: 300 }, () => all[Math.floor(random() * all.length)]);
    for (const house of sample) expect(problems(house), `${house.street} ${house.number}`).toEqual([]);
    const starts = sample.map((house) => ({ house, start: startOf(house)! }));
    const own = starts.filter(({ house, start }) => start.street === house.street);
    expect(own.length).toBeGreaterThan(300 * 0.85);
    const far = own.map(({ start }) => start.far).sort((a, b) => a - b);
    expect(far[150]).toBeLessThan(35);
    expect(far.at(-1)).toBeLessThan(250);
  });
  it('begins before the house, on its side of the street', () => {
    const house = book.find('Eschersheimer Landstraße 200')!.address!;
    const start = startOf(house)!;
    const link = town.network.links.find((l) => l.from.id === start.from && l.to.id === start.to)!;
    const { right, along } = link.path.project(house);
    expect(start.street).toBe('Eschersheimer Landstraße');
    expect(right).toBeGreaterThan(0);
    expect(Math.abs(along - start.along)).toBeLessThan(25);
  });
  it('uses the nearest street for cars when nobody may drive to the house', () => {
    const house = book.find('Zeil 106')!.address!;
    const start = startOf(house)!;
    expect(start.street).not.toBe('');
    expect(start.street).not.toBe('Zeil');
    expect(start.far).toBeLessThan(250);
  });
  it('makes a town in which an exam and a spot of the training work', () => {
    const random = seeded(5);
    for (let k = 0; k < 6; k++) {
      const house = all[Math.floor(random() * all.length)];
      const one = createCity(files, 'Altstadt', house.street, house);
      expect(one.name).toBe(`Frankfurt ${house.street} ${house.number}`);
      expect(() => new Exam('exam', Math.random, CLEAR_DAY, one)).not.toThrow();
      expect(spotAt(one, one.start, one.start.heading)?.link).toBe(one.start.link);
    }
  }, 120000);
});

describe('a missing or broken list', () => {
  it('leaves an empty book', () => {
    for (const broken of [{}, null, undefined, [], { streets: 5 }, { streets: [null, 3, [], ['A'], ['Aweg', 1, 'x']] }]) {
      const empty = new AddressBook(broken as AddressFile);
      expect(empty.isEmpty).toBe(true);
      expect(empty.find('Berger Straße 212')).toBeNull();
      expect([...empty.near({ x: 0, z: 0 }, 100)]).toEqual([]);
    }
    expect(new AddressBook({}).find('Berger Straße 212', (name) => findStreet(town.network, name))).toMatchObject({ street: 'Berger Straße', wanted: '212', address: null });
  });
});

describe('the field in the menu', async () => {
  vi.stubGlobal('location', { search: '' });
  const { answerFor, houseOf, streetOf, suggestions } = await import('../src/app/addresses');
  afterEach(() => void vi.unstubAllGlobals());

  it('keeps old saved streets and separates new addresses', () => {
    expect(['Berger Straße', 'Berger Straße 212', 'Berger Straße 212a', 'Elbestraße 10 HH', 'Habelstraße 9 ½', ''].map(streetOf)).toEqual(['Berger Straße', 'Berger Straße', 'Berger Straße', 'Elbestraße', 'Habelstraße', '']);
    for (const a of all) if (streetOf(`${a.street} ${a.number}`) !== a.street) throw new Error(`${a.street} ${a.number}`);
  });
  it('saves what it knows and says what it does not', () => {
    expect(answerFor(town, book, 'berger str. 212')).toEqual({ saved: 'Berger Straße 212', text: '' });
    expect(answerFor(town, book, 'mainzer landstr.')).toEqual({ saved: 'Mainzer Landstraße', text: '' });
    expect(answerFor(town, book, '  ')).toEqual({ saved: '', text: '' });
    expect(answerFor(town, book, 'Nowhere 3')).toMatchObject({ saved: null });
    const near = answerFor(town, book, 'Berger Straße 9999');
    expect(near.saved).toMatch(/^Berger Straße \d+/);
    expect(near.text).toContain('has no number 9999');
    for (const written of ['Zeil 106', 'Zeil 106 a']) {
      const { saved, instead, text } = answerFor(town, book, written);
      expect(saved).toBe('Zeil 106');
      expect(instead).toBeTruthy();
      expect(text).toContain(instead);
    }
    expect(answerFor(town, new AddressBook({}), 'Berger Straße 212')).toMatchObject({ saved: 'Berger Straße' });
  });
  it('suggests numbers as soon as the street is written', () => {
    expect(suggestions(book, 'Berger')).toBeNull();
    expect(suggestions(book, 'Berger Straße')).toBeNull();
    expect(suggestions(book, 'Berger Straße ')!.length).toBe(60);
    const short = suggestions(book, 'Berger Str. 21')!;
    expect(short.every(({ value, label }) => value.startsWith('Berger Straße 21') && label.startsWith('Berger Str. 21'))).toBe(true);
  });
  it('starts without the list when it cannot be loaded, and tries again', async () => {
    const answers = [{ ok: false }, { ok: true, arrayBuffer: async () => new TextEncoder().encode('{}').buffer }];
    const asked = vi.fn(async () => answers.shift());
    vi.stubGlobal('fetch', asked);
    expect(await houseOf('Berger Straße')).toBeNull();
    expect(asked).not.toHaveBeenCalled();
    expect(await houseOf('Berger Straße 212')).toBeNull();
    expect(await houseOf('Berger Straße 212')).toBeNull();
    expect(asked).toHaveBeenCalledTimes(2);
  });
});

describe('the plates on the houses', () => {
  it('show one text for a house with several numbers', () => {
    const at = (number: string, x = 0) => ({ street: 'A', number, x, z: 0, isEstimated: false });
    expect(plateTexts([at('12'), at('14'), at('16', 5)]).map((t) => t.text)).toEqual(['12-14', '16']);
    expect(plateTexts([at('7#')])).toEqual([]);
  });
  it.each(['Berger Straße 212', 'Kaiserstraße 60', 'Bolongarostraße 110'])('hang on real walls around %s, beside the shops and never in the road', async (written) => {
    const house = book.find(written)!.address!;
    await town.loadAround(house, 300);
    const plates: (NumberPlate & { onShop: boolean })[] = [];
    let expected = 0;
    for (const square of [...town.loaded.values()].filter((s) => Math.abs(s.x + 200 - house.x) < 250 && Math.abs(s.z + 200 - house.z) < 250)) {
      const { inside } = shopsByBlock(town, square.blocks, square);
      for (const block of square.blocks) {
        const houses = housesIn(block, book);
        if (block.tower || !houses.length) continue;
        expected += plateTexts(houses).length;
        const shops = inside.get(block) ?? [];
        const sides = sidesOf(block, town);
        const fronts = shopfrontsOf(shops, sides, town);
        for (const plate of platesOn(block, houses, shops, town)) {
          const wall = sides.find((s) => s.out.x === plate.out.x && s.out.z === plate.out.z && Math.abs((plate.at.x - s.from.x) * s.out.x + (plate.at.z - s.from.z) * s.out.z) < 0.3)!;
          expect(wall).toBeTruthy();
          const s = (plate.at.x - wall.from.x) * wall.along.x + (plate.at.z - wall.from.z) * wall.along.z;
          expect(s - plate.width / 2).toBeGreaterThan(0);
          expect(s + plate.width / 2).toBeLessThan(wall.width);
          expect(town.network.onRoad(plate.at)).toBe(false);
          expect(plate.y).toBeLessThan(block.height);
          plates.push({ ...plate, onShop: fronts.some((f) => f.side.from === wall.from && Math.abs(f.s - s) < f.width / 2) });
        }
      }
    }
    expect(plates.length).toBeGreaterThan(40);
    expect(plates.length).toBeGreaterThan(expected * 0.9);
    expect(plates.filter((p) => p.onShop).length).toBeLessThan(plates.length * 0.1);
    const shape = plateShape(plates);
    expect(shape.attributes.position.count).toBe(plates.reduce((sum, p) => sum + 4 * (p.text.length + 2), 0));
  });
  it('wait for the list, come near the driver and go behind him', async () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ width: 1 }), set: () => true }) }) });
    const one = createCity(files, 'Bornheim');
    const house = book.find('Berger Straße 212')!.address!;
    await one.loadAround(house, 100);
    const square = one.loaded.get(one.squareAt(house).join('_'))!;
    const THREE = await import('three/webgpu');
    const parent = new THREE.Group();
    const show = addHouseNumbers(parent, { town: one, blocks: square.blocks, square } as never);
    show(house.x, house.z);
    expect(parent.children.length).toBe(0);
    setAddresses(one, new AddressBook({}));
    show(house.x, house.z);
    expect(parent.children.length).toBe(0);
    setAddresses(one, book);
    let [most, frames] = [0, 0];
    for (; frames < 3000 && (frames < 50 || parent.children.length < 3); frames++) {
      const t = performance.now();
      show(house.x, house.z);
      most = Math.max(most, performance.now() - t);
    }
    expect(parent.children.length).toBeGreaterThan(2);
    expect(parent.children.length).toBeLessThanOrEqual(9);
    show(house.x + 2000, house.z);
    expect(parent.children.length).toBe(0);
  });
});
