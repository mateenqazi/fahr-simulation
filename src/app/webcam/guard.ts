/**
 * The face library of MediaPipe sends statistics about its use to Google and has no switch for that. Nothing may leave this computer while a
 * camera is on, so three things stop it: the build takes the sending out (tools/quietVision.mjs), this file lets the worker load only our own
 * files, and a test searches the finished website for foreign addresses.
 */

/** Files that the worker may load: the model and the parts of the library, all from this website */
export function isOwnFile(url: string, base: string) {
  try {
    const { origin, pathname, protocol } = new URL(url, base);
    return protocol !== 'data:' && protocol !== 'blob:' && origin === new URL(base).origin && /\/(vision\/[\w.-]+|models\/face\/[\w.-]+)$/.test(pathname);
  } catch {
    return false;
  }
}

type Net = { fetch: typeof fetch; XMLHttpRequest?: unknown; WebSocket?: unknown; EventSource?: unknown; WebTransport?: unknown; location: { href: string }; navigator?: { sendBeacon?: unknown } };

/** Closes all other ways out of a worker. Returns the addresses that were refused, for the tests. */
export function guard(scope: Net) {
  const refused: string[] = [];
  const own = scope.fetch.bind(scope);
  scope.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET');
    if (method.toUpperCase() !== 'GET' || init?.body || !isOwnFile(url, scope.location.href)) {
      refused.push(url);
      return Promise.reject(new TypeError('This worker loads only its own files.'));
    }
    return own(input as RequestInfo, { ...init, credentials: 'omit' });
  }) as typeof fetch;
  for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport'] as const) Object.defineProperty(scope, name, { value: undefined, configurable: false, writable: false });
  if (scope.navigator?.sendBeacon) Object.defineProperty(scope.navigator, 'sendBeacon', { value: () => false, configurable: false });
  return refused;
}
