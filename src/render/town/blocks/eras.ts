import type { Era } from '../../../core/town';

/** How the houses of one time look. The colours and shares are ESTIMATES by eye, not measured on the houses. */
export interface EraLook {
  walls: readonly string[];
  /** Colours of the clay or slate roof, for houses whose roof the map does not describe */
  tiles: readonly string[];
  roof: 'mansard' | 'gabled' | 'flat';
  /** Stone around the windows, a plain white frame, or a dark one without bars */
  frame: 'stone' | 'plain' | 'dark';
  /** Width and height of a window compared with the usual one */
  window: readonly [wide: number, high: number];
  /** Sandstone of the ledges; null for walls without any */
  ledge: readonly string[] | null;
  /** One house in so many has brick, shutters or balconies; 0 for none */
  brick: number;
  shutters: number;
  balconies: number;
}

export const ERAS: Record<Era, EraLook> = {
  // Red and yellow sandstone from the Main valley, a slate mansard, high windows, often clinker
  founders: {
    walls: ['#ead9b8', '#e6cfa6', '#f1e6cf', '#d9c3a0', '#e4d6c4', '#efe0c0', '#d8cbb8', '#e9d3c0'], tiles: ['#4a5058', '#525963', '#434c59', '#5a5552'], roof: 'mansard',
    frame: 'stone', window: [1, 1.14], ledge: ['#a5705a', '#b0806a', '#d0b98f', '#c7ab80'], brick: 6, shutters: 0, balconies: 3,
  },
  village: {
    walls: ['#f3efe4', '#efe6d2', '#f0e0c0', '#e9e4da', '#e6d6bb', '#f2ead8'], tiles: ['#864936', '#985439', '#a76447', '#745048'], roof: 'gabled',
    frame: 'plain', window: [0.95, 0.9], ledge: null, brick: 0, shutters: 2, balconies: 0,
  },
  postwar: {
    walls: ['#e9e5da', '#dedbd2', '#efe9d6', '#e3dcc6', '#d9dbd8', '#ece0cc', '#e8ddd2', '#d5d3ca'], tiles: ['#7d4a3a', '#864936', '#6b4a42', '#745048'], roof: 'gabled',
    frame: 'plain', window: [1.22, 0.92], ledge: null, brick: 17, shutters: 9, balconies: 2,
  },
  modern: {
    walls: ['#f4f4f1', '#ececea', '#e4e2dd', '#f1efe8', '#cfcfcc', '#8f8d88'], tiles: ['#6d7072'], roof: 'flat',
    frame: 'dark', window: [1.35, 1.2], ledge: null, brick: 14, shutters: 0, balconies: 1,
  },
};
