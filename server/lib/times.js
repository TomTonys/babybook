'use strict';
/**
 * 时间工具：喂奶这类「带时刻」的记录用。
 * 时刻一律以 Asia/Shanghai 的「YYYY-MM-DD HH:mm」字符串流转，与库里的 DATETIME（+08:00）对齐，
 * 不依赖容器时区。
 */
const { TZ, isDate, diffDays } = require('./dates');

const MIN = 60 * 1000;

function parts(ts = Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const out = {};
  for (const p of fmt.formatToParts(new Date(ts))) out[p.type] = p.value;
  return out;
}

/** 当前时刻 YYYY-MM-DD HH:mm */
function nowStr() {
  const p = parts();
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 校验并规范化：接受 秒 可省略，空格或 T 分隔都行 */
function isDateTime(s) {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::\d{2})?$/.exec(s.trim());
  if (!m) return false;
  if (!isDate(m[1])) return false;
  return Number(m[2]) < 24 && Number(m[3]) < 60;
}

function normalize(s) {
  if (!isDateTime(s)) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(s.trim());
  return `${m[1]} ${m[2]}:${m[3]}`;
}

/** 「YYYY-MM-DD HH:mm」→ 毫秒时间戳（视为 +08:00） */
function toMs(s) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || ''));
  if (!m) return NaN;
  const [y, mo, d] = m[1].split('-').map(Number);
  return Date.UTC(y, mo - 1, d, Number(m[2]) - 8, Number(m[3]));
}

function sliceDate(s) {
  return String(s || '').slice(0, 10);
}

function sliceTime(s) {
  return String(s || '').slice(11, 16);
}

/** 两个时刻相差多少分钟（b - a） */
function minutesBetween(a, b) {
  return Math.round((toMs(b) - toMs(a)) / MIN);
}

/** 人话时长：215 分钟 → 3 小时 35 分 */
function durationLabel(minutes) {
  if (minutes == null || !Number.isFinite(minutes)) return '';
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h} 小时 ${m} 分`;
  if (h) return `${h} 小时`;
  return `${m} 分`;
}

/** 由某天 00:00 起往前推几天 */
function addDaysToDate(dateStr, n) {
  const { addDays } = require('./dates');
  return addDays(dateStr, n);
}

module.exports = {
  TZ, parts, nowStr, isDateTime, normalize, toMs, sliceDate, sliceTime,
  minutesBetween, durationLabel, addDaysToDate, diffDays,
};
