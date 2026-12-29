export interface Box { south: number; west: number; north: number; east: number }
export interface FeedStop { id: string; name: string; lat: number; lon: number; parent: string; platform: string; kind: number; wheelchair: number }
export interface FeedTime { stop: string; order: number; arrives: number | null; leaves: number | null; noPickup: boolean; isLast: boolean }
export interface Feed {
  stops: Map<string, FeedStop>;
  parents: Map<string, FeedStop>;
  routes: Map<string, { id: string; name: string; type: number; agency: string }>;
  trips: Map<string, { id: string; route: string; service: string; headsign: string; direction: string; shape: string }>;
  times: Map<string, FeedTime[]>;
  calendars: Map<string, { days: boolean[]; from: number; to: number }>;
  exceptions: Map<string, Map<number, boolean>>;
  frequencies: Map<string, { from: number; to: number; every: number }[]>;
  shapes: Map<string, { lat: number; lon: number; order: number }[]>;
  agencies: Map<string, string>;
  info: { publisher: string; version: string; from: number | null; to: number | null } | null;
  problems: Record<string, number>;
}
export function fieldsOf(line: string): string[];
export function readFeed(path: string, box: Box): Promise<Feed>;
