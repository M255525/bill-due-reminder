-- 帳單繳費提醒 推播後端：只存「什麼時候要叫」和這支手機的推播位址，不存帳單名稱與金額
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,          -- SHA-256(裝置金鑰) 前 32 字；金鑰只在手機上
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS fires (
  device_id TEXT NOT NULL,
  at INTEGER NOT NULL,          -- 要推播的時間（毫秒）
  PRIMARY KEY (device_id, at)
);
CREATE INDEX IF NOT EXISTS fires_at ON fires(at);
CREATE TABLE IF NOT EXISTS rate (k TEXT PRIMARY KEY, n INTEGER NOT NULL, exp INTEGER NOT NULL);
