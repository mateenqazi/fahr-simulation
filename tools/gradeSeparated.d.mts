type Point = { x: number; z: number };
export interface Bridge extends Point {
  names: string[];
}
export interface ArmOf<Edge> {
  edge: Edge;
  name: string;
  heading: number;
}
export function bridgesOver(
  ways: { nodes: number[]; geometry: { lat: number; lon: number }[]; tags: Record<string, string | undefined> }[],
  place: (p: { lat: number; lon: number }) => Point,
): Bridge[];
export function straightOnly<Key, Edge>(bridges: Bridge[], nodes: [Key, Point][], armsOf: (key: Key) => ArmOf<Edge>[]): Map<Key, Map<Edge, Edge>>;
