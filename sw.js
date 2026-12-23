// Hálózat először, gyorsítótár tartaléknak: frissül magától, de net nélkül is megnyílik.
const CACHE = 'celtabla-v7';
const FILES = ['./', 'style.css', 'app.js', 'logic.js', 'sync.js', 'config.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('celtabla-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true })
        || (e.request.mode === 'navigate' && await cache.match('./'));
      if (hit) return hit;
      throw err;
    }
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' })
    .then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});

/* ---- Bezárt appos értesítés ---- */
const savedKey = () => new Promise((resolve, reject) => {
  const open = indexedDB.open('celtabla', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kv');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const get = open.result.transaction('kv').objectStore('kv').get('key');
    get.onsuccess = () => { open.result.close(); resolve(get.result); };
    get.onerror = () => reject(get.error);
  };
});
async function readPush(data) {
  try {
    const raw = Uint8Array.from(atob(data.text().replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, await savedKey(), raw.subarray(12));
    return JSON.parse(new TextDecoder().decode(text));
  } catch {
    // Az iPhone elveszi az engedélyt, ha egy értesítés nem jelenik meg, ezért valamit mindig mutatunk.
    return { title: 'Céltábla', body: 'Van egy emlékeztetőd.' };
  }
}
self.addEventListener('push', (e) => {
  e.waitUntil(readPush(e.data).then((m) => self.registration.showNotification(m.title, { body: m.body, icon: 'icons/icon-192.png' })));
});
