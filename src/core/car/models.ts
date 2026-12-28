import { seeded } from '../random';


/** Length and width of a car in metres, without its mirrors */
export interface Size {
  length: number;
  width: number;
}

export interface ModelSize extends Size {
  /** Metres between the front and the rear wheels */
  wheelbase: number;
}

/** The kinds of cars in the traffic, with the real size of their 3D models. */
export const CAR_MODELS = {
  hatchback: { length: 4.1, width: 1.8, wheelbase: 2.6 },
  sedan: { length: 4.85, width: 1.84, wheelbase: 2.83 },
  estate: { length: 4.7, width: 1.85, wheelbase: 2.8 },
  suv: { length: 4.65, width: 1.88, wheelbase: 2.75 },
  van: { length: 5.95, width: 2.02, wheelbase: 3.66 },
} satisfies Record<string, ModelSize>;

export type CarModel = keyof typeof CAR_MODELS;

/** Which cars drive around. Vans are rare. */
export const FLEET: readonly CarModel[] = [
  'hatchback', 'sedan', 'estate', 'suv', 'van', 'hatchback', 'estate', 'sedan', 'suv', 'hatchback',
];

/** Vehicles that are not cars. Each drive has only a few of them. */
export const SPECIAL_MODELS = {
  cyclist: { length: 1.8, width: 0.6, wheelbase: 1.08 },
  bus: { length: 11.8, width: 2.45, wheelbase: 5.9 },
  // A low-floor tram of the type S in Frankfurt: 30 x 2.40 m in three parts
  tram: { length: 30, width: 2.4, wheelbase: 1.8 },
  ambulance: { length: 5.95, width: 2.02, wheelbase: 3.66 },
} satisfies Record<string, ModelSize>;
export type SpecialModel = keyof typeof SPECIAL_MODELS;
export type VehicleModel = CarModel | SpecialModel;
export const sizeOfModel = (model: VehicleModel): ModelSize => ({ ...CAR_MODELS, ...SPECIAL_MODELS })[model];
export const isSpecial = (model: VehicleModel): model is SpecialModel => model in SPECIAL_MODELS;


/** The parts of the tram from the front to the back, in metres. Between them it bends. The whole length is published; how long each part is, is estimated. */
export const TRAM_PARTS: readonly number[] = [11.25, 7.5, 11.25];

/** How one car looks. It belongs to the car as long as it drives, and the same drive gives the same looks again. */
export interface Look {
  /** Everything else comes from it, also the number plate. */
  seed: number;
  paint: string;
  /** 0 clean, 1 not washed for months */
  dirt: number;
  isTaxi: boolean;
}

/**
 * Colours and how often one sees them. The shares are estimates: most cars in Germany are grey, black or white, then come blue and red.
 * They are not counted in Frankfurt.
 */
const PAINTS: readonly (readonly [string, number])[] = [
  ['#767d83', 14], ['#4b5258', 10], ['#a9adb0', 9], ['#1c2024', 20], ['#2b2f33', 5], ['#ecebe5', 14], ['#dcdedd', 6],
  ['#27466e', 7], ['#1e2f4d', 4], ['#8f1f1b', 6], ['#2f4a3a', 2.5], ['#5d3a2e', 1.5], ['#c08f2a', 1],
];
/** Firms buy their vans in white. An estimate, too. */
const VAN_PAINTS: readonly (readonly [string, number])[] = [['#ecebe5', 62], ['#a9adb0', 10], ['#4b5258', 9], ['#c08f2a', 7], ['#27466e', 7], ['#1c2024', 5]];
/** Light ivory, as German taxis usually have it */
export const TAXI_PAINT = '#dfcea9';
/** Where nothing is known about the place, one of so many large cars is a taxi; an estimate. */
const TAXI = 0.05;

/** Mixes numbers into one that looks like chance. */
export function hashOf(...numbers: number[]) {
  let h = 0x9e3779b9;
  for (const n of numbers) h = Math.imul(h ^ Math.round(n), 0x85ebca6b) ^ (h >>> 13);
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
  return (h ^ (h >>> 15)) >>> 0;
}

const looks = new WeakMap<object, Look>();
interface Dressed { x: number; z: number; model?: string }

/** Decides how a car looks from the place where it begins, so that no other decision of the drive changes. */
export function dress(car: Dressed, taxi?: boolean): Look {
  const seed = hashOf(car.x * 100, car.z * 100);
  const random = seeded(seed);
  const paints = car.model === 'van' ? VAN_PAINTS : PAINTS;
  let rest = random() * paints.reduce((sum, [, share]) => sum + share, 0);
  const [paint] = paints.find(([, share]) => (rest -= share) < 0) ?? paints[0];
  const isTaxi = taxi ?? (random() < TAXI && (car.model === 'sedan' || car.model === 'estate'));
  const look = { seed, paint: isTaxi ? TAXI_PAINT : paint, dirt: isTaxi ? 0 : Math.max(0, random() * 1.6 - 0.8), isTaxi };
  looks.set(car, look);
  return look;
}
export const lookOf = (car: Dressed, taxi?: boolean): Look => looks.get(car) ?? dress(car, taxi);
