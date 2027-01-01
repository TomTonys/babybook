'use strict';
/**
 * 喂奶记录：查、增、改、删 + 统计。
 * 单位：ml = 瓶喂（母乳挤出来喂 / 配方奶），min = 亲喂母乳时长。
 */
const { q, one } = require('../db');
const { todayStr, addDays } = require('./dates');
const T = require('./times');

const KINDS = ['breast', 'formula'];
const UNITS = ['ml', 'min'];
const KIND_LABEL = { breast: '母乳', formula: '配方奶' };
const MAX_AMOUNT = { ml: 500, min: 240 };

/** 单位 → 金额上下限，非法返回 null */
function parseAmount(value, unit) {
  if (value === '' || value === null || value === undefined) return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > (MAX_AMOUNT[unit] ?? 0)) return null;
  return Math.round(n * 10) / 10;
}

function emptyBucket() {
  return {
    sessions: 0,           // 次数
    breastSessions: 0,
    formulaSessions: 0,
    ml: 0,                 // 瓶喂毫升合计
    mlSessions: 0,
    breastMl: 0,
    formulaMl: 0,
    minutes: 0,            // 亲喂分钟合计
    minuteSessions: 0,
  };
}

function accumulate(bucket, row) {
  bucket.sessions += 1;
  const amount = Number(row.amount) || 0;
  if (row.kind === 'breast') bucket.breastSessions += 1;
  else bucket.formulaSessions += 1;
  if (row.unit === 'min') {
    bucket.minutes += amount;
    bucket.minuteSessions += 1;
  } else {
    bucket.ml += amount;
    bucket.mlSessions += 1;
    if (row.kind === 'breast') bucket.breastMl += amount;
    else bucket.formulaMl += amount;
  }
}

function summarize(rows) {
  const total = emptyBucket();
  for (const r of rows) accumulate(total, r);
  return total;
}

/** 列表 + 分组 + 统计；rows 需按 fed_at 升序 */
function buildDay(rows, date, today) {
  const items = rows.filter((r) => T.sliceDate(r.fed_at) === date);
  items.sort((a, b) => (a.fed_at < b.fed_at ? 1 : a.fed_at > b.fed_at ? -1 : b.id - a.id));
  // 每条的「距上次」：按 fed_at 升序，跨天连着算；当天第一条要跟前面一天（或更早）的最后一条比
  const asc = rows
    .filter((r) => r.fed_at <= `${date} 23:59:59`)
    .sort((a, b) => (a.fed_at < b.fed_at ? -1 : a.fed_at > b.fed_at ? 1 : a.id - b.id));
  const gapOf = new Map();
  for (let i = 1; i < asc.length; i += 1) {
    gapOf.set(asc[i].id, T.minutesBetween(asc[i - 1].fed_at, asc[i].fed_at));
  }
  for (const r of items) {
    r.gapMin = gapOf.has(r.id) ? gapOf.get(r.id) : null;
    r.date = T.sliceDate(r.fed_at);
    r.time = T.sliceTime(r.fed_at);
    r.kindLabel = KIND_LABEL[r.kind] || r.kind;
  }
  return {
    date,
    weekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
    isToday: date === today,
    items,
    stats: summarize(items),
  };
}

async function loadRows(babyId, fromDate, toDate) {
  const rows = await q(
    `SELECT id, baby_id, kind, amount, unit, fed_at, note, created_at
       FROM feedings
      WHERE baby_id = ? AND fed_at >= ? AND fed_at < ?
      ORDER BY fed_at ASC, id ASC`,
    [babyId, `${fromDate} 00:00:00`, `${addDays(toDate, 1)} 00:00:00`],
  );
  // DECIMAL 经 mysql2 出来是字符串（'100.0'），统一转数字，前端直接可用
  return rows.map((r) => ({ ...r, amount: Number(r.amount) || 0 }));
}

/**
 * 某天：列表、当天统计、距离上次（当天/昨天最后一条）多久、最近 7 天每天的次数与总量。
 * 近 7 天固定以「今天」为终点（today-6 ~ today），不随选中日期变化；
 * 若选中的日期在近 7 天之外（补看更早的日子），列表照常查那天，图表仍是最近的 7 天。
 */
async function dayView(babyId, date, today = todayStr()) {
  const weekStart = addDays(today, -6);
  // 取数范围 = 近 7 天 ∪ 选中日及其前一天（「距上次」要看前一天最后一条）
  const from = date < weekStart ? addDays(date, -1) : addDays(today, -7);
  const to = date > today ? date : today;
  const rows = await loadRows(babyId, from, to);

  const day = buildDay(rows, date, today);

  const week = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = addDays(today, -i);
    const items = rows.filter((r) => T.sliceDate(r.fed_at) === d);
    week.push({
      date: d,
      sessions: items.length,
      ml: items.filter((r) => r.unit === 'ml').reduce((s, r) => s + (Number(r.amount) || 0), 0),
      minutes: items.filter((r) => r.unit === 'min').reduce((s, r) => s + (Number(r.amount) || 0), 0),
      breast: items.filter((r) => r.kind === 'breast').length,
      formula: items.filter((r) => r.kind === 'formula').length,
    });
  }
  const weekEnd = addDays(today, 1);
  const weekTotal = summarize(
    rows.filter((r) => {
      const d = T.sliceDate(r.fed_at);
      return d >= week[0].date && d < weekEnd;
    }),
  );

  // 上次喂奶：当天（或更早）最后一条，且不晚于此刻
  let last = null;
  const now = T.nowStr();
  const before = rows.slice().reverse().find((r) => r.fed_at <= now);
  if (before) {
    last = {
      fed_at: before.fed_at,
      date: T.sliceDate(before.fed_at),
      time: T.sliceTime(before.fed_at),
      kind: before.kind,
      kindLabel: KIND_LABEL[before.kind],
      amount: Number(before.amount) || 0,
      unit: before.unit,
      hasGap: date === today,
      gapMin: date === today ? Math.max(0, T.minutesBetween(before.fed_at, now)) : null,
    };
  }

  return {
    today,
    now,
    last,
    day,
    week,
    weekTotal,
    counts: {
      day: day.stats.sessions,
      week: weekTotal.sessions,
    },
  };
}

async function lastFeeding(babyId, today = todayStr()) {
  const row = await one(
    'SELECT fed_at, kind, amount, unit FROM feedings WHERE baby_id = ? AND fed_at <= ? ORDER BY fed_at DESC, id DESC LIMIT 1',
    [babyId, `${today} 23:59:59`],
  );
  return row || null;
}

module.exports = {
  KINDS, UNITS, KIND_LABEL, MAX_AMOUNT, parseAmount,
  accumulate, summarize, buildDay, loadRows, dayView, lastFeeding,
};
