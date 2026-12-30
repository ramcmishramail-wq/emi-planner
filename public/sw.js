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

/** Files the page links to, as full addresses on this site. */
function linkedFiles(html) {
  const links = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)];
  return links.map((match) => new URL(match[1], PAGE).href);
}

/** Stores the page with every file it needs, and only then drops files from older versions. */
async function store(response) {
  const files = linkedFiles(await response.clone().text());
  const cache = await caches.open(CACHE);
  const wanted = [];
  for (const file of files) if (!file.startsWith(ASSETS) || !(await saved(file))) wanted.push(file);
  await cache.addAll(wanted);
  await cache.put(PAGE, response);
  for (const { url } of await cache.keys()) {
    if (url !== PAGE && !files.includes(url)) await cache.delete(url);
  }
}

async function fromNetworkFirst(request, fallback, onSuccess) {
  try {
    const response = await fetch(request);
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
    event.respondWith(saved(request).then((hit) => hit ?? fetch(request)));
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
