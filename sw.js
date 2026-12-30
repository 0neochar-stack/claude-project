// Lets the studio open with no internet once it has been visited. Network first, so updates arrive straight away.
const NAME = 'spare-room-3';
const FILES = ['./', 'index.html', 'css/studio.css', 'manifest.webmanifest', 'icons/icon.svg', 'vendor/lamejs.js', ...['audio', 'drums', 'dsp', 'engine', 'files', 'instruments', 'jobs', 'knob', 'lab', 'looper', 'loops', 'main', 'midi', 'model', 'mp3', 'panel', 'recorder-worklet', 'rooms', 'state', 'store', 'theory', 'timeline', 'tools', 'worker', 'zip'].map(f => `js/${f}.js`)];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== NAME).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(NAME).then(k => k.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
