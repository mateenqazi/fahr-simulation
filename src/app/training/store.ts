import { isRecord, type DriveRecord } from '../../core/progress';
import { readRoute, tooManyPoints, type SavedRoute } from '../../core/routing';

const KEYS = { drives: 'fahrsimulation-drives', routes: 'fahrsimulation-routes', lastTest: 'fahrsimulation-last-test' };
/** Older drives are forgotten: the browser has little space. */
const MOST_DRIVES = 150;

function read(key: string): unknown[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function write(key: string, list: readonly unknown[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Drives and routes stay in this browser. Nothing is sent anywhere. */
export const store = {
  drives: (): DriveRecord[] => read(KEYS.drives).filter(isRecord),
  addDrive(record: DriveRecord) {
    let list = [record, ...store.drives().filter((d) => d.id !== record.id)].slice(0, MOST_DRIVES);
    // A full storage loses the oldest drives first.
    while (!write(KEYS.drives, list) && list.length > 1) list = list.slice(0, Math.floor(list.length / 2));
  },
  clearDrives: () => write(KEYS.drives, []),
  routes: (): SavedRoute[] => read(KEYS.routes).flatMap((r) => readRoute(r, 'storage') ?? []),
  saveRoute(route: SavedRoute) {
    if (tooManyPoints(route)) return false;
    const list = store.routes();
    const at = list.findIndex((r) => r.id === route.id);
    if (at < 0) list.unshift(route);
    else list[at] = route;
    return write(KEYS.routes, list);
  },
  /** The way of the last test, so that the next one is another one */
  lastTest: () => String(read(KEYS.lastTest)[0] ?? ''),
  setLastTest: (way: string) => write(KEYS.lastTest, [way]),
  removeRoute: (id: string) => write(KEYS.routes, store.routes().filter((r) => r.id !== id)),
};

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
