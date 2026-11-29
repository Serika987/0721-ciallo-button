-- ============================================================
-- 从旧主机迁移真实数据到 D1
-- 来源：192.168.10.186 ~/web/data/{counts,visits}.json（2026-08-28 快照）
--
-- 执行：
--   npx wrangler d1 execute ciallo-db --local  --file=./seed.sql
--   npx wrangler d1 execute ciallo-db --remote --file=./seed.sql
--
-- 注意：执行前必须先跑 schema.sql
-- ============================================================

-- ---------- 1. 计数（当前值：only 39 / ciallo 40 / total 79） ----------
UPDATE counters SET v = 39 WHERE k = 'only';
UPDATE counters SET v = 40 WHERE k = 'ciallo';

-- ---------- 2. 每日 PV/UV（8/15 – 8/28） ----------
INSERT INTO daily (day, pv, uv) VALUES ('2026-08-15', 12, 5) ON CONFLICT(day) DO UPDATE SET pv=excluded.pv, uv=excluded.uv;
INSERT INTO daily (day, pv, uv) VALUES ('2026-08-16',  2, 1) ON CONFLICT(day) DO UPDATE SET pv=excluded.pv, uv=excluded.uv;
INSERT INTO daily (day, pv, uv) VALUES ('2026-08-17',  1, 1) ON CONFLICT(day) DO UPDATE SET pv=excluded.pv, uv=excluded.uv;
INSERT INTO daily (day, pv, uv) VALUES ('2026-08-20',  2, 1) ON CONFLICT(day) DO UPDATE SET pv=excluded.pv, uv=excluded.uv;
INSERT INTO daily (day, pv, uv) VALUES ('2026-08-21',  4, 1) ON CONFLICT(day) DO UPDATE SET pv=excluded.pv, uv=excluded.uv;
INSERT INTO daily (day, pv, uv) VALUES ('2026-08-22',  1, 1) ON CONFLICT(day) DO UPDATE SET pv=excluded.pv, uv=excluded.uv;
INSERT INTO daily (day, pv, uv) VALUES ('2026-08-28',  4, 1) ON CONFLICT(day) DO UPDATE SET pv=excluded.pv, uv=excluded.uv;

-- ---------- 3. 累计去重访客（8 个历史访客） ----------
-- 保留原 uuid，这样老访客回来不会重复计入总 UV
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('deploy-check-0001');
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('82d91631-5dcb-40a4-ab0b-53fa8f851c51');
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('xmstrx3ybm6spuyafdr');
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('6b953910-6362-4e23-a3db-2462bfd37342');
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('xmsu4xpo8mdw77y1rka');
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('76c4b408-4a72-46cc-a780-d7d0362972d7');
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('xmt0zyry2tdolsgxq1k');
INSERT OR IGNORE INTO visitors_all (uuid) VALUES ('04a5f207-18dc-4cd9-9101-cdf2ba06be71');

-- ---------- 4. 当日去重表补 8/28 的记录 ----------
-- visits.json 里 8/28 的 seenToday 只有 1 个 id
INSERT OR IGNORE INTO uv_daily (uuid, day) VALUES ('04a5f207-18dc-4cd9-9101-cdf2ba06be71', '2026-08-28');

-- ---------- 5. 校验 ----------
SELECT 'counters' AS t, k, v FROM counters;
SELECT 'daily' AS t, day, pv, uv FROM daily ORDER BY day;
SELECT 'visitors_all' AS t, COUNT(*) AS n FROM visitors_all;
