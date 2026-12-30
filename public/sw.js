/*
 * Keeps the last version of the app on the device, so that it opens with no network.
 *
 * Files in assets/ have a hash in their name and never change, so they come from the cache
 * first. Everything else comes from the network first, so a new version shows up at once.
 */
const CACHE = 'emi-planner';
const PAGE = new URL('./', self.location.href).href;
const ASSETS = new URL('./assets/', self.location.href).href;

/** Looks in this app's own cache only, since other pages on the same site can have caches too. */
async function saved(request) {
  const cache = await caches.open(CACHE);
  // Module scripts are requested with an Origin header and stored without one. If the server
  // sends "Vary: Origin", a plain match would miss them.
  return cache.match(request, { ignoreVary: true });
}

const addresses = (names) => names.map((name) => new URL(name, PAGE).href);

/** Stores the page with every file it needs, and only then drops files from older versions. */
async function store(response) {
  const html = await response.clone().text();
  const files = addresses([...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]));
  // The page may need these later. They are kept if they are here, but not fetched in advance.
  const later = addresses(html.match(/name="later" content="([^"]*)"/)?.[1].split(' ') ?? []);
  const cache = await caches.open(CACHE);
  const wanted = [];
  for (const file of files) if (!file.startsWith(ASSETS) || !(await saved(file))) wanted.push(file);
  await cache.addAll(wanted);
  await cache.put(PAGE, response);
  for (const { url } of await cache.keys()) {
    if (url !== PAGE && !files.includes(url) && !later.includes(url)) await cache.delete(url);
  }
}

async function fromCacheFirst(event) {
  const hit = await saved(event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok) {
    const copy = response.clone();
    const keep = caches.open(CACHE).then((cache) => cache.put(event.request, copy));
    event.waitUntil(keep.catch(() => undefined));
  }
  return response;
}

async function fromNetworkFirst(request, fallback, onSuccess) {
  try {
    // The server lets a browser reuse the page for ten minutes. Asking anyway costs little.
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.ok) onSuccess?.(response.clone());
    return response;
  } catch {
    return (await saved(fallback)) ?? Response.error();
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    fetch(PAGE, { cache: 'reload' }).then((response) => {
      if (!response.ok) throw new Error(`Page answered ${response.status}`);
      return store(response);
    }),
  );
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(PAGE)) return;
  if (url.href.startsWith(ASSETS)) {
    event.respondWith(fromCacheFirst(event));
  } else if (url.origin + url.pathname === PAGE) {
    // Only the page itself is stored here. Opening the icon in a tab must not replace it.
    event.respondWith(
      fromNetworkFirst(request, PAGE, (response) =>
        event.waitUntil(store(response).catch(() => undefined)),
      ),
    );
  } else {
    event.respondWith(fromNetworkFirst(request, request));
  }
});
