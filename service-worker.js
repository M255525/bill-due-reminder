// 加入主畫面＋離線可用。network-first＋同源快取備援，不快取跨網域請求。
// github.io 所有工具共用同一個 Cache Storage：activate 只能刪「自己前綴」的舊快取，不可刪別人的。
// 上線後改版要把 CACHE_NAME 尾數 +1 再 push。
const CACHE_NAME = 'bill-due-reminder-shell-v2';
const SHELL_FILES = [
  './',
  './index.html',
  './data.js',
  './watermark.js',
  './app.js',
  './feedback.js',
  './manual.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k.indexOf(CACHE_NAME.replace(/\d+$/, '')) === 0).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  event.respondWith(
    fetch(event.request, { cache: 'reload' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});

// ---------- 推播 ----------
// 伺服器只送來 {at}（或測試 {test:1}），不含帳單內容；這裡讀 IndexedDB 裡的帳單，自己組通知文字。
importScripts('./data.js');
const D = self.BDR;
function readState() {
  return new Promise((res) => {
    const q = indexedDB.open('bdr', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('kv');
    q.onerror = () => res(null);
    q.onsuccess = () => {
      const db = q.result;
      try {
        const g = db.transaction('kv').objectStore('kv').get('state');
        g.onsuccess = () => { db.close(); res(g.result || null); };
        g.onerror = () => { db.close(); res(null); };
      } catch (e) { db.close(); res(null); }
    };
  });
}
// 告訴開著的頁面收到推播了（畫面顯示「剛剛收到」；測試也靠這個確認，Windows 查不到原生通知）
function tellPages(title) { return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => l.forEach((c) => c.postMessage({ bdrPush: title, at: Date.now() }))); }
function todayStr() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
async function onPush(data) {
  const st = await readState();
  const opt = { icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'bdr-due', renotify: true, data: { url: './index.html' } };
  if (data.test) { await self.registration.showNotification('🔔 推播測試成功', Object.assign(opt, { tag: 'bdr-test', body: '帳單快到期時，會像這樣跳出提醒。' })); return tellPages('🔔 推播測試成功'); }
  let msg = null, bills = [];
  if (st && Array.isArray(st.bills)) {
    D.setCustomCats(st.cats);
    bills = st.bills.map((b) => D.normBill(b, todayStr()));
    msg = D.pushMessage(bills, todayStr());
  }
  if (!msg) msg = st ? { title: '帳單繳費提醒', body: '目前沒有快到期的帳單 👍' } : { title: '🔔 有帳單快到期了', body: '打開帳單繳費提醒看看哪些要繳。' };
  await self.registration.showNotification(msg.title, Object.assign(opt, { body: msg.body }));
  tellPages(msg.title);
  // 順手把之後的提醒時間重新排一次（網頁很久沒開也不會斷）
  if (st && st.push && st.push.on && st.push.key && st.api) {
    const times = D.pushTimes(bills, Date.now(), st.prefs && st.prefs.time, 120);
    try { await fetch(st.api + '/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: st.push.key, times }) }); } catch (e) {}
  }
}
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {}
  event.waitUntil(onPush(data));
});

// 點通知就打開（或切回）工具
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./index.html');
    })
  );
});
