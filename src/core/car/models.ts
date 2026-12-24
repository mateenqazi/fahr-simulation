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
