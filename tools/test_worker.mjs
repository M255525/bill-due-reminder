// 本機整合測試：先在 worker/ 建本機 D1（d1 execute --local --file=schema.sql）、.dev.vars 放 ALLOW_LOCAL_PUSH=1 與 VAPID_PRIVATE，
// 再跑 wrangler dev --port 8956 --ip 127.0.0.1 --test-scheduled，最後 node tools/test_worker.mjs
// （從「我很好」每日報平安的測試改來）
// 假推播伺服器會實際解密 Worker 送來的內容並驗證 VAPID 簽章，確認加密不是「看起來有送」。
import http from 'node:http';
import crypto from 'node:crypto';

const API = process.env.API || 'http://127.0.0.1:8956';
const b64 = (b) => Buffer.from(b).toString('base64url');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const post = async (a, b) => { const r = await fetch(`${API}/api/${a}`, { method: 'POST', body: JSON.stringify(b) }); return { s: r.status, ...(await r.json()) }; };

function device() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { ecdh, auth: crypto.randomBytes(16), inbox: [] };
}
function hkdf(salt, ikm, info, len) { return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len)); }
function decrypt(d, buf) {
  const salt = buf.subarray(0, 16), idlen = buf[20], asPub = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen);
  const shared = d.ecdh.computeSecret(asPub);
  const ikm = hkdf(d.auth, shared, Buffer.concat([Buffer.from('WebPush: info\0'), d.ecdh.getPublicKey(), asPub]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const g = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  g.setAuthTag(ct.subarray(ct.length - 16));
  const p = Buffer.concat([g.update(ct.subarray(0, ct.length - 16)), g.final()]);
  if (p[p.length - 1] !== 2) throw new Error('padding delimiter');
  return JSON.parse(p.subarray(0, -1).toString());
}
function vapidOk(h) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h || ''); if (!m) return false;
  const [hd, pl, sig] = m[1].split('.');
  const pub = Buffer.from(m[2], 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) }, format: 'jwk' });
  return crypto.verify('sha256', Buffer.from(hd + '.' + pl), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
}

const devices = {}; let badSig = 0, gone = 0;
const srv = http.createServer((q, s) => {
  const ch = []; q.on('data', (c) => ch.push(c)); q.on('end', () => {
    if (q.url === '/gone') { gone++; s.writeHead(410); return s.end(); }
    const d = devices[q.url.slice(1)];
    if (!vapidOk(q.headers.authorization)) badSig++;
    try { d.inbox.push(decrypt(d, Buffer.concat(ch))); } catch (e) { d.inbox.push({ error: String(e) }); }
    s.writeHead(201); s.end();
  });
});
await new Promise((r) => srv.listen(8957, '127.0.0.1', r));
const subOf = (name) => { const d = devices[name] ||= device(); return { endpoint: `http://127.0.0.1:8957/${name}`, keys: { p256dh: b64(d.ecdh.getPublicKey()), auth: b64(d.auth) } }; };
const sweep = async () => { await fetch(`${API}/__scheduled?cron=*/5+*+*+*+*`); await new Promise((r) => setTimeout(r, 1200)); };

const key = (n) => ('k' + n).padEnd(32, 'x');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const soon = () => Date.now() + 4000;

ok((await post('config', {})).vapid.length === 87, 'config 回公鑰');
ok((await post('subscribe', { key: 'short', subscription: subOf('a'), times: [] })).s === 400, '裝置識別碼太短被拒');
ok((await post('subscribe', { key: key('a'), subscription: { endpoint: 'https://evil.example/x', keys: { p256dh: 'a', auth: 'b' } }, times: [] })).s === 400, '不明推播網址被拒');
ok((await post('sync', { key: key('nobody'), times: [] })).s === 404, '沒開推播的裝置不能同步');

const far = Math.ceil(Date.now() / 60000) * 60000 + 86400e3;   // 整分鐘，+20 秒會對齊回同一分鐘
const r1 = await post('subscribe', { key: key('a'), subscription: subOf('a'), times: [far, far + 20000, Date.now() - 3600e3, Date.now() + 200 * 864e5, 'x'] });
ok(r1.s === 200 && r1.count === 1, '只收未來 130 天內、對齊分鐘去重：' + r1.count);
const st = await post('status', { key: key('a') });
ok(st.on && st.count === 1 && st.next === Math.round(far / 60000) * 60000, 'status 回下一次時間');

await sweep();
ok(devices.a.inbox.length === 0, '時間未到不推播');

// 兩個時間都到了，同一輪只送一則
const nb = Math.ceil((Date.now() + 3000) / 60000) * 60000;   // 下一個整分鐘（伺服器會對齊到分鐘）
await post('sync', { key: key('a'), times: [nb, nb + 60000, far] });
await post('subscribe', { key: key('b'), subscription: subOf('b'), times: [nb] });
await post('subscribe', { key: key('g'), subscription: { ...subOf('g'), endpoint: 'http://127.0.0.1:8957/gone' }, times: [nb] });
await wait(nb + 63000 - Date.now());
await sweep();
ok(devices.a.inbox.length === 1 && typeof devices.a.inbox[0].at === 'number', '到時間推播、內容可解密、只帶時間：' + JSON.stringify(devices.a.inbox));
ok(!JSON.stringify(devices.a.inbox).match(/name|amount|title/), '推播內容不含帳單資料');
ok(devices.b.inbox.length === 1, '第二支手機也收到');
ok(badSig === 0, 'VAPID 簽章正確');
await sweep();
ok(devices.a.inbox.length === 1, '送過的不重送');
ok((await post('status', { key: key('a') })).count === 1, '還剩明天那一個');

const t = await post('test', { key: key('a') });
ok(t.sent === 1 && devices.a.inbox[1].test === 1, '測試推播');

// 訂閱失效（410）就整支手機刪掉
ok(gone === 1 && !(await post('status', { key: key('g') })).on, '410 失效的手機自動刪除');

const off = await post('unsubscribe', { key: key('b') });
ok(off.ok && !(await post('status', { key: key('b') })).on, '關閉推播會刪掉');

srv.close();
console.log(`\n${pass} 通過，${fail} 失敗`);
process.exit(fail ? 1 : 0);
