// ETA Business service worker (scope /biz). Works offline (Spec 7): the app
// shell, today's bookings, guest lists and payment statuses stay on the phone.
// New payments need signal, because money has to move, so the pay endpoints
// (QR, bills, refunds) are never served from cache.
const SHELL = 'eta-biz-shell-v1'
const DATA = 'eta-biz-data-v1'

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/biz']))) })
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('eta-biz-') && k !== SHELL && k !== DATA).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})

const cacheable = url => /^\/api\/biz\/[^/]+\/today$/.test(url.pathname) && !url.search || /^\/api\/biz\/businesses$/.test(url.pathname)

self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return
  if (url.pathname.startsWith('/api/')) {
    if (!cacheable(url)) return
    // Network first; the last good copy when there's no signal.
    e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(DATA).then(c => c.put(req.url, copy)) } return res })
      .catch(() => caches.open(DATA).then(c => c.match(req.url)).then(hit => hit || new Response(JSON.stringify({ error: 'Offline', code: 'OFFLINE' }), { status: 503, headers: { 'content-type': 'application/json' } }))))
    return
  }
  if (req.mode === 'navigate' && url.pathname.startsWith('/biz')) {
    e.respondWith(fetch(req).then(res => { const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)); return res }).catch(() => caches.match(req).then(hit => hit || caches.match('/biz'))))
  }
})
