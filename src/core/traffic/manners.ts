import type { VehicleModel } from '../car';

/** What is different from a normal car */
export interface Manner {
  /** m/s that this vehicle never exceeds */
  fastest?: number;
  /** Faster (above 1) or slower than others */
  haste?: number;
  /** Metres to the right of the middle of the lane */
  side?: number;
  /** Narrow enough to pass waiting cars, and to drive around an obstacle beside somebody else */
  slim?: boolean;
  staysInLane?: boolean;
  /** Uses the cycle lane at the side of the road, where there is one */
  onCycleLane?: boolean;
  /** Stops at bus stops */
  stops?: boolean;
  /** Has a blue light: others make way, and it does not wait for lights */
  siren?: boolean;
  /** Drives where the others make room */
  betweenLanes?: boolean;
}

export const MANNERS: Partial<Record<VehicleModel, Manner>> = {
  cyclist: { fastest: 5, side: 1.25, slim: true, staysInLane: true, onCycleLane: true },
  bus: { haste: 0.9, side: 0.35, staysInLane: true, stops: true },
  tram: { haste: 0.85, staysInLane: true },
  ambulance: { haste: 1.35, siren: true, betweenLanes: true, staysInLane: true },
};
