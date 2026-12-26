export type Density = 'light' | 'normal' | 'dense';

export interface HazardSettings {
  density: Density;
  /** Cyclists, buses, trams, roadworks, people who cross anywhere, doors, emergency vehicles */
  hazards: boolean;
}

/** How many cars drive around, compared with the usual number of a town */
const CARS: Record<Density, number> = { light: 0.5, normal: 1, dense: 1.6 };
export const carsFor = (usual: number, density: Density) => Math.max(2, Math.round(usual * CARS[density]));

/** How many roads have an obstacle or somebody who crosses without a zebra crossing */
export const SHARE: Record<Density, { obstacle: number; stray: number; door: number }> = {
  light: { obstacle: 0.1, stray: 0.15, door: 0.03 },
  normal: { obstacle: 0.18, stray: 0.3, door: 0.05 },
  dense: { obstacle: 0.26, stray: 0.45, door: 0.08 },
};
/** Special vehicles around the driver */
export const SPECIALS: Record<Density, { cyclist: number; bus: number; tram: number }> = {
  light: { cyclist: 2, bus: 1, tram: 1 },
  normal: { cyclist: 4, bus: 2, tram: 1 },
  dense: { cyclist: 7, bus: 3, tram: 2 },
};
