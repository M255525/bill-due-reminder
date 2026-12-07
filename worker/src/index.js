// 帳單繳費提醒 推播後端（Cloudflare Worker＋D1，排程每 5 分鐘）
// 隱私：只存「什麼時候要叫」(fires.at) 和推播位址。帳單名稱、金額都不上傳——
// 推播到了以後，手機上的 service worker 讀自己存的帳單，自己組通知文字。
// Web Push（RFC 8291 aes128gcm＋VAPID）照抄「我很好」每日報平安的寫法，不依賴套件。
const MAX_FIRES = 300;               // 每支手機最多排幾個提醒時間
const HORIZON_MS = 130 * 864e5;      // 只收 130 天內的時間
const SWEEP_PUSHES = 15;             // 免費方案一輪最多 50 次對外請求，保守一點，做不完下一輪接著送
const LATE_DROP_MS = 12 * 3600e3;    // 晚了 12 小時以上就不補送（例如服務中斷很久）
const IDLE_DELETE_DAYS = 180;
const CLEANUP_UTC_HOUR = 19;         // 台北凌晨三點
const VAPID_REUSE_S = 6 * 3600;
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

// ---------- Web Push ----------
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}
async function encryptPayload(sub, text) {
  const uaPub = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, pair.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ikm = await hkdf(auth, shared, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  const head = new Uint8Array(21);
  head.set(salt); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65;
  return concat(head, asPub, body);
}
const vapidCache = new Map();
async function vapidHeader(env, endpoint) {
  const aud = new URL(endpoint).origin, nowS = Math.floor(Date.now() / 1000);
  const cached = vapidCache.get(aud);
  if (cached && cached.until > nowS) return cached.value;
  const pub = unb64u(env.VAPID_PUBLIC);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: env.VAPID_PRIVATE, ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const data = b64u(enc.encode('{"typ":"JWT","alg":"ES256"}')) + '.' + b64u(enc.encode(JSON.stringify({ aud, exp: nowS + 12 * 3600, sub: env.SITE_URL })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(data));
  const value = `vapid t=${data}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
  vapidCache.set(aud, { value, until: nowS + VAPID_REUSE_S });
  return value;
}
// 回傳 'ok'｜'gone'（訂閱失效，已刪）｜'fail'
async function pushOne(env, dev, msg) {
  try {
    const res = await fetch(dev.endpoint, {
      method: 'POST',
      headers: { Authorization: await vapidHeader(env, dev.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' },
      body: await encryptPayload(dev, JSON.stringify(msg)),
    });
    if (res.status === 404 || res.status === 410) {
      await env.DB.batch([env.DB.prepare('DELETE FROM fires WHERE device_id=?').bind(dev.id), env.DB.prepare('DELETE FROM devices WHERE id=?').bind(dev.id)]);
      return 'gone';
    }
    if (!res.ok) console.log('push failed', res.status, new URL(dev.endpoint).host, (await res.text()).slice(0, 200));
    return res.ok ? 'ok' : 'fail';
  } catch (e) { console.log('push error', String(e)); return 'fail'; }
}

// ---------- 共用 ----------
class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
async function hit(env, key, limit, seconds) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO rate (k,n,exp) VALUES (?1,1,?2)
     ON CONFLICT(k) DO UPDATE SET n=CASE WHEN exp<?3 THEN 1 ELSE n+1 END, exp=CASE WHEN exp<?3 THEN ?2 ELSE exp END
     RETURNING n`).bind(key, now + seconds * 1000, now).first();
  return row.n <= limit;
}
async function sha(s) { return b64u(await crypto.subtle.digest('SHA-256', enc.encode(s))).slice(0, 32); }
async function ipKey(req) { return sha('bdr:' + (req.headers.get('CF-Connecting-IP') || 'local')); }
// 裝置金鑰：手機自己產生的 32 字亂碼，伺服器只存雜湊
async function deviceId(b) {
  const k = String(b.key || '');
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(k)) throw new Fail(400, '裝置識別碼不正確。');
  return sha('device:' + k);
}
function checkSubscription(env, s) {
  if (!s || typeof s.endpoint !== 'string' || !s.keys || !s.keys.p256dh || !s.keys.auth) throw new Fail(400, '通知設定不完整。');
  if (s.endpoint.length > 1000 || String(s.keys.p256dh).length > 200 || String(s.keys.auth).length > 100) throw new Fail(400, '通知設定不正確。');
  const u = new URL(s.endpoint);
  const local = env.ALLOW_LOCAL_PUSH === '1' && u.hostname === '127.0.0.1';
  if (!local && (u.protocol !== 'https:' || !PUSH_HOSTS.some((r) => r.test(u.hostname)))) throw new Fail(400, '這個通知服務不支援。');
}
function cleanTimes(arr) {
  const now = Date.now(), set = new Set();
  for (const x of Array.isArray(arr) ? arr : []) {
    const t = Math.round(Number(x) / 60000) * 60000;   // 對齊到分鐘
    if (Number.isFinite(t) && t > now - 60000 && t < now + HORIZON_MS) set.add(t);
  }
  return [...set].sort((a, b) => a - b).slice(0, MAX_FIRES);
}
function writeTimes(env, id, times) {
  return [env.DB.prepare('DELETE FROM fires WHERE device_id=?').bind(id),
    ...times.map((t) => env.DB.prepare('INSERT OR IGNORE INTO fires (device_id,at) VALUES (?,?)').bind(id, t))];
}

// ---------- API ----------
const actions = {
  async config(env) { return { vapid: env.VAPID_PUBLIC }; },

  // 開啟推播：登記（或更新）這支手機的推播位址，同時寫入提醒時間
  async subscribe(env, req, b) {
    if (!(await hit(env, 'sub:' + (await ipKey(req)), 30, 3600))) throw new Fail(429, '操作太頻繁，請一小時後再試。');
    const id = await deviceId(b);
    checkSubscription(env, b.subscription);
    const s = b.subscription, t = Date.now(), times = cleanTimes(b.times);
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO devices (id,endpoint,p256dh,auth,created_at,last_seen) VALUES (?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint, p256dh=excluded.p256dh, auth=excluded.auth, last_seen=excluded.last_seen`)
        .bind(id, s.endpoint, s.keys.p256dh, s.keys.auth, t, t),
      ...writeTimes(env, id, times),
    ]);
    return { ok: true, count: times.length, next: times[0] || null };
  },

  // 帳單改了、繳了：整批換掉提醒時間
  async sync(env, req, b) {
    const id = await deviceId(b);
    if (!(await hit(env, 'sync:' + id, 200, 3600))) throw new Fail(429, '同步太頻繁，請稍後再試。');
    const dev = await env.DB.prepare('SELECT id FROM devices WHERE id=?').bind(id).first();
    if (!dev) throw new Fail(404, '這支手機的推播已關閉，請重新開啟。');
    const times = cleanTimes(b.times);
    await env.DB.batch([...writeTimes(env, id, times), env.DB.prepare('UPDATE devices SET last_seen=? WHERE id=?').bind(Date.now(), id)]);
    return { ok: true, count: times.length, next: times[0] || null };
  },

  async status(env, req, b) {
    const id = await deviceId(b);
    const dev = await env.DB.prepare('SELECT id FROM devices WHERE id=?').bind(id).first();
    if (!dev) return { on: false };
    const r = await env.DB.prepare('SELECT COUNT(*) n, MIN(at) next FROM fires WHERE device_id=?').bind(id).first();
    return { on: true, count: r.n, next: r.next };
  },

  async unsubscribe(env, req, b) {
    const id = await deviceId(b);
    await env.DB.batch([env.DB.prepare('DELETE FROM fires WHERE device_id=?').bind(id), env.DB.prepare('DELETE FROM devices WHERE id=?').bind(id)]);
    return { ok: true };
  },

  async test(env, req, b) {
    const id = await deviceId(b);
    if (!(await hit(env, 'test:' + id, 10, 3600))) throw new Fail(429, '測試太多次了，請一小時後再試。');
    const dev = await env.DB.prepare('SELECT * FROM devices WHERE id=?').bind(id).first();
    if (!dev) throw new Fail(404, '這支手機還沒開啟推播。');
    const r = await pushOne(env, dev, { test: 1, at: Date.now() });
    return { sent: r === 'ok' ? 1 : 0 };
  },
};

// ---------- 排程：每 5 分鐘 ----------
async function sendDue(env, t) {
  // 每支手機同一輪只送一則（同一時間好幾個提醒合成一則，手機端會列出全部到期帳單）
  const { results } = await env.DB.prepare(
    `SELECT d.*, MAX(f.at) at FROM fires f JOIN devices d ON d.id=f.device_id
     WHERE f.at<=?1 GROUP BY d.id ORDER BY MIN(f.at) LIMIT ?2`).bind(t, SWEEP_PUSHES).all();
  if (!results.length) return 0;
  let sent = 0;
  // 先刪再送：就算這一輪被中斷也不會重送
  await env.DB.batch(results.map((d) => env.DB.prepare('DELETE FROM fires WHERE device_id=? AND at<=?').bind(d.id, t)));
  await Promise.all(results.map(async (d) => {
    if (d.at < t - LATE_DROP_MS) return;
    if ((await pushOne(env, d, { at: d.at })) === 'ok') sent++;
  }));
  return sent;
}
async function cleanup(env, t) {
  const idle = t - IDLE_DELETE_DAYS * 864e5;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rate WHERE exp<?').bind(t),
    env.DB.prepare('DELETE FROM fires WHERE device_id IN (SELECT id FROM devices WHERE last_seen<?)').bind(idle),
    env.DB.prepare('DELETE FROM devices WHERE last_seen<?').bind(idle),
  ]);
}
async function sweep(env, scheduledAt) {
  const t = Date.now(), at = new Date(scheduledAt);
  try { await sendDue(env, t); }
  finally { if (at.getUTCHours() === CLEANUP_UTC_HOUR && at.getUTCMinutes() < 5) await cleanup(env, t); }
}

// ---------- 進入點 ----------
function cors(req) {
  const o = req.headers.get('Origin') || '';
  const ok = o === 'https://m255525.github.io' || /^http:\/\/(localhost|127\.0\.0\.1):(8936|8946)$/.test(o);
  return { 'Access-Control-Allow-Origin': ok ? o : 'https://m255525.github.io', 'Access-Control-Allow-Methods': 'POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
}
export default {
  async fetch(req, env, ctx) {
    const h = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...h, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    const name = new URL(req.url).pathname.replace(/^\/api\//, '').replace(/^\//, '');
    if (req.method !== 'POST' || !Object.hasOwn(actions, name)) return json({ error: '找不到這個功能。' }, 404);
    try {
      const body = await req.json().catch(() => ({}));
      return json(await actions[name](env, req, body, ctx));
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      console.log('error', e && e.stack);
      return json({ error: '伺服器暫時出問題，請稍後再試。' }, 500);
    }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(sweep(env, event.scheduledTime)); },
};
