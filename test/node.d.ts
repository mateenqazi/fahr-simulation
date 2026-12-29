/** The tests read maps, 3D models and films from disk. */
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function existsSync(path: string): boolean;
  export function readdirSync(path: string, options?: { recursive?: boolean; encoding?: 'utf8' }): string[];
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function writeFileSync(path: string, data: string): void;
  export function statSync(path: string): { size: number };
}
declare module 'node:zlib' {
  export function gunzipSync(data: Uint8Array): { toString(): string };
  export function gzipSync(data: Uint8Array): Uint8Array;
}
declare module 'node:crypto' {
  export function createHash(kind: string): { update(data: Uint8Array): { digest(as: 'hex'): string } };
}
declare const process: { env: Record<string, string | undefined> };
