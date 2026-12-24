/** Length and width of a car in metres, without its mirrors */
export interface Size {
  length: number;
  width: number;
}

/** The kinds of cars in the traffic, with the real size of their 3D models. */
export const CAR_MODELS = {
  hatchback: { length: 4.1, width: 1.8 },
  sedan: { length: 4.85, width: 1.84 },
  estate: { length: 4.7, width: 1.85 },
  suv: { length: 4.65, width: 1.88 },
  van: { length: 5.95, width: 2.02 },
} satisfies Record<string, Size>;

export type CarModel = keyof typeof CAR_MODELS;

/** Which cars drive around. Vans are rare. */
export const FLEET: readonly CarModel[] = [
  'hatchback', 'sedan', 'estate', 'suv', 'van', 'hatchback', 'estate', 'sedan', 'suv', 'hatchback',
];
