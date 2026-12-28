import type { Point } from './geometry';
import { looseName } from './streetStart';
import type { Town } from './Town';

/** A row is one street: its name, a first place, and then each number with its distance to that place, in tenths of a metre. */
type Row = [name: string, x: number, z: number, ...numbers: (string | number)[]];
/** The file that tools/addresses.mjs writes. An empty one is allowed: then there are streets, but no houses to look for. */
export interface AddressFile {
  date?: string;
  streets?: Row[];
  /** Houses for which the map has no street; they got the nearest one. */
  estimated?: Row[];
}

/** One number of a house. A house with the numbers 12 to 14 has several of them at the same place. */
export interface Address extends Point {
  street: string;
  number: string;
  isEstimated: boolean;
}

/** What somebody has written, as far as the map knows it */
export interface FoundAddress {
  street: string;
  /** The number that was asked for; empty for a street alone */
  wanted: string;
  /** The house itself, or the nearest number in this street; null without a number or without houses */
  address: Address | null;
  isExact: boolean;
}

/** Metres of a square in which houses are looked for */
const CELL = 100;
/** Metres by which a house on the other side seems farther away */
const LEFT = 15;
const plainNumber = (n: string) => n.replace(/\s+/g, '').toLowerCase();
const cellAt = (x: number, z: number) => Math.floor(x / CELL) * 10007 + Math.floor(z / CELL);
export const addressLabel = ({ street, number }: Pick<Address, 'street' | 'number'>) => `${street} ${number}`;

/** Divides "Berger Str. 212 a, Frankfurt" into all possible streets and numbers; the most probable ones come first. */
export function partsOf(written: string): { street: string; number: string }[] {
  const text = written.split(',')[0].trim().replace(/(str\.)(?=\d)/i, '$1 ');
  const parts = [{ street: text, number: '' }];
  // Some streets have a number in their name, so the last one counts first.
  for (const { index } of [...text.matchAll(/(?<=\D)\d/g)].reverse()) parts.push({ street: text.slice(0, index).trim(), number: text.slice(index).trim() });
  // "Cargo City Süd C582"
  const last = text.match(/^(.+) (\S*\d\S*)$/);
  if (last) parts.push({ street: last[1], number: last[2] });
  const english = text.match(/^(\d+\s?[a-z]?)\s+(\D.*)$/i);
  if (english) parts.push({ street: english[2], number: english[1] });
  return parts;
}

/** All real house numbers of the city. The rows stay as they are in the file, so that 88,000 houses need little memory and time. */
export class AddressBook {
  private readonly rows = new Map<string, Row[]>();
  private readonly byName = new Map<string, string>();
  private readonly estimated: ReadonlySet<Row>;
  private cells: Map<number, Address[]> | null = null;

  constructor(file: AddressFile | null | undefined) {
    const good = (rows: unknown) => (Array.isArray(rows) ? (rows as Row[]).filter((r) => Array.isArray(r) && typeof r[0] === 'string' && Number.isFinite(r[1]) && Number.isFinite(r[2])) : []);
    const estimated = good(file?.estimated);
    this.estimated = new Set(estimated);
    for (const row of [...good(file?.streets), ...estimated]) {
      this.rows.set(row[0], [...(this.rows.get(row[0]) ?? []), row]);
      if (!this.byName.has(looseName(row[0]))) this.byName.set(looseName(row[0]), row[0]);
    }
  }

  get isEmpty() {
    return !this.rows.size;
  }

  get streets(): string[] {
    return [...this.rows.keys()];
  }

  /** The real name of a street that has houses */
  street(written: string): string | null {
    return this.byName.get(looseName(written)) ?? null;
  }

  private *read(row: Row): Generator<Address> {
    const isEstimated = this.estimated.has(row);
    for (let k = 3; k + 2 < row.length; k += 3) yield { street: row[0], number: String(row[k]), x: (row[1] + Number(row[k + 1])) / 10, z: (row[2] + Number(row[k + 2])) / 10, isEstimated };
  }

  /** All houses of a street, by their numbers */
  in(street: string): Address[] {
    return (this.rows.get(street) ?? []).flatMap((row) => [...this.read(row)]);
  }

  /** The house of an address, however somebody writes it. `streets` are names that count although no house belongs to them. */
  find(written: string, streets: (name: string) => string | null = () => null): FoundAddress | null {
    for (const { street: name, number } of partsOf(written)) {
      const street = name && (this.street(name) ?? streets(name));
      if (!street) continue;
      const address = number ? this.house(street, number) : null;
      return { street, wanted: number, address, isExact: !!address && plainNumber(address.number) === plainNumber(number) };
    }
    return null;
  }

  /** This number, or the nearest one. The other side of the street is a little farther away. */
  private house(street: string, wanted: string): Address | null {
    const all = this.in(street);
    if (!all.length) return null;
    const [number, plain] = [parseInt(wanted, 10), plainNumber(wanted)];
    const far = (a: Address) => {
      const n = parseInt(a.number, 10);
      if (plainNumber(a.number) === plain) return -1;
      return Number.isNaN(n) ? Infinity : Math.abs(n - number) + ((n - number) % 2 ? 1.5 : 0) + (a.number === String(n) ? 0 : 0.1);
    };
    // Some numbers are in the map twice, a few of them by mistake far away. The one near the other houses of the street is right.
    const middle = (key: 'x' | 'z') => all.map((a) => a[key]).sort((a, b) => a - b)[all.length >> 1];
    const [x, z] = [middle('x'), middle('z')];
    const away = (a: Address) => Math.hypot(a.x - x, a.z - z);
    return all.reduce((best, a) => (far(a) < far(best) || (far(a) === far(best) && away(a) < away(best)) ? a : best));
  }

  /** The houses closer than `radius` metres to a place */
  *near(p: Point, radius: number): Generator<Address> {
    const cells = (this.cells ??= this.sort());
    for (let x = Math.floor((p.x - radius) / CELL); x <= Math.floor((p.x + radius) / CELL); x++)
      for (let z = Math.floor((p.z - radius) / CELL); z <= Math.floor((p.z + radius) / CELL); z++)
        for (const a of cells.get(x * 10007 + z) ?? []) if (Math.hypot(a.x - p.x, a.z - p.z) < radius) yield a;
  }

  private sort() {
    const cells = new Map<number, Address[]>();
    for (const rows of this.rows.values())
      for (const row of rows)
        for (const a of this.read(row)) {
          const key = cellAt(a.x, a.z);
          const list = cells.get(key);
          if (list) list.push(a);
          else cells.set(key, [a]);
        }
    return cells;
  }

  /** The number of the nearest house in this street, for a driver who wants to know where he is. With a heading, the right side counts more. */
  nearestNumber(p: Point & { heading?: number }, street: string, radius = 45): string | null {
    const { heading } = p;
    let best: { number: string; far: number } | null = null;
    for (const a of this.near(p, radius)) {
      if (a.street !== street) continue;
      const isLeft = heading !== undefined && (a.x - p.x) * Math.cos(heading) + (a.z - p.z) * Math.sin(heading) < 0;
      const far = Math.hypot(a.x - p.x, a.z - p.z) + (isLeft ? LEFT : 0);
      if (far < (best?.far ?? Infinity)) best = { number: a.number, far };
    }
    return best && best.number;
  }
}

/** The numbers arrive long after the streets, so they are kept beside the town and not in it. */
const books = new WeakMap<Town, AddressBook>();
export const setAddresses = (town: Town, book: AddressBook) => void books.set(town, book);
export const addressesOf = (town: Town): AddressBook | undefined => books.get(town);
