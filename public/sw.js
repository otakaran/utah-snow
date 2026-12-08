// Offline shell (served as /sw.js with no-cache; main.tsx registers it in production). A cold open with no signal
// gets the cached app, which renders the last snapshot (localStorage) under the Offline banner.
// - Navigations: network first (deploys and the build guard stay instant); offline, the cached '/'.
// - '/' is cached only together with every /assets/* and /fonts/* file it needs, so a cached shell never points at
//   chunks a redeploy dropped; /assets/* entries the new shell does not use are pruned.
// - /assets/* and /fonts/*: cache first. Only ok, non-HTML answers are stored: a missing asset gets the SPA's 200 HTML.
// - Never /api/* and never another origin: no respondWith, so those reach the network untouched.
const CACHE = 'utahsnow-v1'; // a new name drops every old entry on activate
const SHELL = '/';
const STATIC = /^\/(assets|fonts)\//;

const storable = (res) => res.ok && !(res.headers.get('content-type') || '').includes('text/html');
const refs = (text) => text.match(/\/(?:assets|fonts)\/[\w.@~-]+/g) || [];

/** The cached file, else the network's answer (stored when storable; `strict` throws when it is not). */
async function fromCache(cache, path, strict) {
  const hit = await cache.match(path);
  if (hit) return hit;
  const res = await fetch(path);
  if (storable(res)) await cache.put(path, res.clone());
  else if (strict) throw new Error(`not cacheable: ${path}`);
  return res;
}

/** Stores a fresh '/' once its scripts, styles and their fonts are all cached; a failure keeps the old shell. */
async function keepShell(html) {
  const cache = await caches.open(CACHE);
  const need = new Set(refs(await html.clone().text()));
  for (const path of need) {
    const res = await fromCache(cache, path, true); // a Set's for..of also visits the fonts added below
    if (path.endsWith('.css')) for (const font of refs(await res.text())) need.add(font);
  }
  await cache.put(SHELL, html);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/assets/') && !need.has(path)) await cache.delete(req);
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    fetch(SHELL, { cache: 'no-store' })
      .then((res) => (res.ok ? keepShell(res) : undefined))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (url.pathname === SHELL && res.ok) e.waitUntil(keepShell(res.clone()).catch(() => {}));
          return res;
        })
        .catch(() => caches.match(SHELL).then((hit) => hit || Response.error())),
    );
  } else if (STATIC.test(url.pathname)) {
    e.respondWith(caches.open(CACHE).then((cache) => fromCache(cache, url.pathname, false)));
  }
});
