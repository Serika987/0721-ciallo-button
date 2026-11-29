/**
 * 0721 Ciallo 小按钮 — Cloudflare Workers 版
 *
 * 与 Node 版的接口完全一致：
 *   GET  /api/counts          → {only, ciallo, total}
 *   POST /api/click/:key      → {only, ciallo, total}   (key ∈ only|ciallo)
 *   POST /api/visit           → {ok:true}               (body: {id, path})
 *   GET  /api/stats           → {pv, uv, today, days:[{date,pv,uv}]}
 *
 * 静态资源（public/）由 Workers Static Assets 直接托管，不经过本脚本，
 * 因此带宽免费无限、且不消耗 Workers 请求配额。
 */

const TIME_ZONE = 'Asia/Shanghai';
const MAX_DAYS_KEPT = 31;
const MAX_SEEN = 100000;
const PV_COOLDOWN_MS = 5000;

const VALID_KEYS = new Set(['only', 'ciallo']);

/* ------------------------------------------------------------------ */
/* 日期工具                                                             */
/* ------------------------------------------------------------------ */

/** 本地时区日期 YYYY-MM-DD（不能用 toISOString，那是 UTC） */
function localDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** YYYY-MM-DD 往前推 n 天（中国无夏令时，UTC 算术安全） */
function subtractDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return localDateString(new Date(Date.UTC(y, m - 1, d) - n * 86400000));
}

/* ------------------------------------------------------------------ */
/* 响应工具                                                             */
/* ------------------------------------------------------------------ */

function sendJson(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

/* ------------------------------------------------------------------ */
/* 数据访问                                                             */
/* ------------------------------------------------------------------ */

async function getCounts(db) {
  const { results } = await db
    .prepare('SELECT k, v FROM counters')
    .all();
  const map = { only: 0, ciallo: 0 };
  for (const row of results) {
    if (row.k in map) map[row.k] = row.v;
  }
  return { only: map.only, ciallo: map.ciallo, total: map.only + map.ciallo };
}

/* ------------------------------------------------------------------ */
/* 主入口                                                               */
/* ------------------------------------------------------------------ */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      /* ---------- GET /api/counts ---------- */
      if (pathname === '/api/counts' && request.method === 'GET') {
        return sendJson(200, await getCounts(env.DB));
      }

      /* ---------- POST /api/click/:key ---------- */
      if (pathname.startsWith('/api/click/') && request.method === 'POST') {
        const key = pathname.slice('/api/click/'.length);
        if (!VALID_KEYS.has(key)) return sendJson(400, { error: 'Unknown sound' });

        // 原子自增：SQLite 单条 UPDATE 天然原子，彻底消除读-改-写竞态
        await env.DB
          .prepare('UPDATE counters SET v = v + 1 WHERE k = ?')
          .bind(key)
          .run();

        return sendJson(200, await getCounts(env.DB));
      }

      /* ---------- POST /api/visit ---------- */
      if (pathname === '/api/visit' && request.method === 'POST') {
        return await handleVisit(request, env);
      }

      /* ---------- GET /api/stats ---------- */
      if (pathname === '/api/stats' && request.method === 'GET') {
        return await handleStats(env);
      }

      /* ---------- /birthday 暂时隐藏（生日季已过，明年 8 月改回即可） ---------- */
      if (pathname.startsWith('/birthday')) {
        return new Response(null, {
          status: 302,
          headers: { Location: '/', 'Cache-Control': 'no-store' }
        });
      }

      /* ---------- 其余请求交给静态资源层 ---------- */
      return env.ASSETS.fetch(request);
    } catch (error) {
      return sendJson(500, { error: 'Internal error', detail: String(error) });
    }
  }
};

/* ------------------------------------------------------------------ */
/* /api/visit                                                           */
/* ------------------------------------------------------------------ */

async function handleVisit(request, env) {
  const raw = await request.text();
  // sendBeacon 会发 text/plain，这里不校验 Content-Type，一律当 JSON 解析
  if (raw.length > 1024) return sendJson(400, { error: 'Body too large' });

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return sendJson(400, { error: 'Bad JSON' });
  }

  const idRaw = typeof body.id === 'string' ? body.id.trim() : '';
  const id = /^[A-Za-z0-9._-]{8,128}$/.test(idRaw) ? idRaw : null;
  if (!id) return sendJson(400, { error: 'Bad id' });

  // path 目前仅校验不落盘，保留供将来按页面拆分统计
  let page = typeof body.path === 'string' ? body.path.trim().slice(0, 200) : '/';
  if (!page.startsWith('/') || !/^[A-Za-z0-9/._~%-]*$/.test(page)) page = '/';

  const now = Date.now();
  const today = localDateString(new Date(now));

  // 冷却检查：同一 id 在 PV_COOLDOWN_MS 内重复上报直接忽略
  const existing = await env.DB
    .prepare('SELECT last_ts FROM visitors WHERE uuid = ?')
    .bind(id)
    .first();

  if (existing && now - existing.last_ts < PV_COOLDOWN_MS) {
    return sendJson(200, { ok: true });
  }

  // 记录/更新冷却时间戳
  await env.DB
    .prepare(
      'INSERT INTO visitors (uuid, last_ts) VALUES (?, ?) ' +
      'ON CONFLICT(uuid) DO UPDATE SET last_ts = excluded.last_ts'
    )
    .bind(id, now)
    .run();

  // 当日去重：同一 uuid 同一天只算一次 UV
  const seenToday = await env.DB
    .prepare('SELECT 1 AS hit FROM uv_daily WHERE uuid = ? AND day = ?')
    .bind(id, today)
    .first();

  // PV 每天 +1；若是当天首次访问，UV 也 +1
  await env.DB
    .prepare(
      'INSERT INTO daily (day, pv, uv) VALUES (?, 1, ?) ' +
      'ON CONFLICT(day) DO UPDATE SET pv = pv + 1, uv = uv + ?'
    )
    .bind(today, seenToday ? 0 : 1, seenToday ? 0 : 1)
    .run();

  if (!seenToday) {
    await env.DB
      .prepare('INSERT OR IGNORE INTO uv_daily (uuid, day) VALUES (?, ?)')
      .bind(id, today)
      .run();

    // 累计 UV：只统计从未出现过的 uuid
    const everSeen = await env.DB
      .prepare('SELECT 1 AS hit FROM visitors_all WHERE uuid = ?')
      .bind(id)
      .first();

    if (!everSeen) {
      const count = await env.DB
        .prepare('SELECT COUNT(*) AS n FROM visitors_all')
        .bind()
        .first();
      if (count.n < MAX_SEEN) {
        await env.DB
          .prepare('INSERT OR IGNORE INTO visitors_all (uuid) VALUES (?)')
          .bind(id)
          .run();
      }
    }
  }

  // 清理过期的按日去重记录，避免无限增长
  const cutoff = subtractDays(today, MAX_DAYS_KEPT);
  await env.DB
    .prepare('DELETE FROM uv_daily WHERE day < ?')
    .bind(cutoff)
    .run();

  return sendJson(200, { ok: true });
}

/* ------------------------------------------------------------------ */
/* /api/stats                                                           */
/* ------------------------------------------------------------------ */

async function handleStats(env) {
  const today = localDateString();
  const [{ results: rows }, lifetimePv, lifetimeUv] = await Promise.all([
    env.DB
      .prepare('SELECT day, pv, uv FROM daily WHERE day >= ? ORDER BY day')
      .bind(subtractDays(today, 29))
      .all(),
    env.DB.prepare('SELECT COALESCE(SUM(pv),0) AS n FROM daily').first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM visitors_all').first()
  ]);

  const byDay = new Map(rows.map((r) => [r.day, r]));

  const days = [];
  for (let i = 29; i >= 0; i--) {
    const key = subtractDays(today, i);
    const entry = byDay.get(key);
    days.push({
      date: key,
      pv: entry ? entry.pv : 0,
      uv: entry ? entry.uv : 0
    });
  }

  return sendJson(200, {
    pv: lifetimePv.n,
    uv: lifetimeUv.n,
    today,
    days
  });
}
