-- ============================================================
-- 0721 Ciallo 小按钮 — D1 数据库结构
-- 执行方式：
--   本地：npx wrangler d1 execute ciallo-db --local  --file=./schema.sql
--   线上：npx wrangler d1 execute ciallo-db --remote --file=./schema.sql
-- ============================================================

-- 两个按钮的累计点击次数
CREATE TABLE IF NOT EXISTS counters (
  k TEXT PRIMARY KEY,
  v INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO counters (k, v) VALUES ('only', 0);
INSERT OR IGNORE INTO counters (k, v) VALUES ('ciallo', 0);

-- 每日 PV / UV
CREATE TABLE IF NOT EXISTS daily (
  day TEXT PRIMARY KEY,
  pv  INTEGER NOT NULL DEFAULT 0,
  uv  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_daily_day ON daily (day);

-- 5 秒冷却用的上报时间戳（跨天有效）
CREATE TABLE IF NOT EXISTS visitors (
  uuid    TEXT PRIMARY KEY,
  last_ts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_visitors_last ON visitors (last_ts);

-- 按天去重：同一访客同一天只算一次 UV
CREATE TABLE IF NOT EXISTS uv_daily (
  uuid TEXT NOT NULL,
  day  TEXT NOT NULL,
  PRIMARY KEY (uuid, day)
);

CREATE INDEX IF NOT EXISTS idx_uv_daily_day ON uv_daily (day);

-- 累计去重访客（用于历史总 UV）
CREATE TABLE IF NOT EXISTS visitors_all (
  uuid TEXT PRIMARY KEY
);
