'use strict';
const express = require('express');
const { q, one } = require('../db');
const auth = require('../auth');
const { wrap, fail, str, date, intId } = require('../lib/http');
const D = require('../lib/dates');
const T = require('../lib/times');
const F = require('../lib/feedings');
const V = require('../lib/vision');

const router = express.Router();
router.use(auth.requireAuth);

// 直接 return one(...)：one() 返回 Promise，若先 await 再 return，调用方若漏写 await 会拿到 undefined
function babyOf(id) {
  return id ? one('SELECT id, birth_date FROM babies WHERE id = ?', [id]) : null;
}

/**
 * 读取并校验表单。mode=new 时所有字段都要，mode=patch 时只处理传了的字段。
 * 返回 { data } 或 { error }
 */
function readFeeding(body, { mode, row, baby, maxBackDays = 14 }) {
  const b = body || {};
  const out = {};

  // 先定单位与类型，因为奶量上限随单位变化
  const kind = b.kind !== undefined ? b.kind : row ? row.kind : 'formula';
  if (!F.KINDS.includes(kind)) return { error: '请选择母乳或配方奶' };
  const unit = b.unit !== undefined && b.unit !== '' ? b.unit : row ? row.unit : 'ml';
  if (!F.UNITS.includes(unit)) return { error: '奶量单位只能是毫升或分钟' };
  if (b.unit !== undefined && b.unit !== '' && row && row.unit !== unit && (b.amount === undefined || b.amount === '')) {
    return { error: '换单位后请重新填写奶量' };
  }

  if (b.kind !== undefined) out.kind = kind;
  if (b.unit !== undefined) out.unit = unit;

  // 奶量：新建时必须 > 0；patch 时可原样保留
  if (b.amount !== undefined || mode === 'new') {
    const raw = b.amount === undefined ? (row ? row.amount : '') : b.amount;
    const amount = F.parseAmount(raw, unit);
    if (amount === null) return { error: `奶量请填 0～${F.MAX_AMOUNT[unit]} 之间的数字` };
    if (amount <= 0) return { error: unit === 'min' ? '请填写喂了多久（分钟）' : '请填写奶量（毫升）' };
    out.amount = amount;
  }

  // 时间：不填默认现在；补录允许往前 14 天内，最多比现在晚 5 分钟（时钟误差）
  if (b.fed_at !== undefined && b.fed_at !== '') {
    const when = T.normalize(b.fed_at);
    if (!when) return { error: '喂养时间格式不对' };
    if (baby && baby.birth_date && T.sliceDate(when) < baby.birth_date) {
      return { error: '喂养时间早于出生日期了，检查一下' };
    }
    const diff = T.minutesBetween(T.nowStr(), when);
    if (diff > 5) return { error: '喂养时间不能晚于现在' };
    if (diff < -60 * 24 * maxBackDays) return { error: maxBackDays === 14 ? '只能补录最近 14 天内的喂奶' : `只能补录最近 ${maxBackDays} 天内的喂奶` };
    out.fed_at = when;
  } else if (mode === 'new') {
    out.fed_at = T.nowStr();
  }

  if (b.note !== undefined) out.note = str(b.note, 255);
  return { data: out };
}

// ── 某宝宝某天的喂奶 ──────────────────────────────────────────────
router.get('/babies/:id/feedings', wrap(async (req, res) => {
  const id = intId(req.params.id);
  const baby = await babyOf(id);
  if (!baby) return fail(res, 404, '宝宝不存在');
  const today = D.todayStr();
  const day = date(req.query.date) || today;
  if (day > today) return fail(res, 400, '还没到的日子不记录');
  res.json(await F.dayView(id, day, today));
}));

router.post('/babies/:id/feedings', wrap(async (req, res) => {
  const id = intId(req.params.id);
  const baby = await babyOf(id);
  if (!baby) return fail(res, 404, '宝宝不存在');
  const { data, error } = readFeeding(req.body, { mode: 'new', baby });
  if (error) return fail(res, 400, error);
  const cols = Object.keys(data);
  const result = await q(
    `INSERT INTO feedings (baby_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`,
    [id, ...cols.map((c) => data[c])],
  );
  const row = await one('SELECT * FROM feedings WHERE id = ?', [result.insertId]);
  res.status(201).json({ feeding: row });
}));

router.patch('/feedings/:id', wrap(async (req, res) => {
  const id = intId(req.params.id);
  const row = id && await one('SELECT * FROM feedings WHERE id = ?', [id]);
  if (!row) return fail(res, 404, '记录不存在');
  const baby = await babyOf(row.baby_id);
  const { data, error } = readFeeding(req.body, { mode: 'patch', row, baby });
  if (error) return fail(res, 400, error);
  const cols = Object.keys(data);
  if (!cols.length) return fail(res, 400, '没有需要更新的内容');
  await q(
    `UPDATE feedings SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
    [...cols.map((c) => data[c]), id],
  );
  res.json({ feeding: await one('SELECT * FROM feedings WHERE id = ?', [id]) });
}));

router.delete('/feedings/:id', wrap(async (req, res) => {
  const id = intId(req.params.id);
  if (!id) return fail(res, 400, '参数错误');
  await q('DELETE FROM feedings WHERE id = ?', [id]);
  res.json({ ok: true });
}));

// ── 图片识别（喂奶记录截图/照片）──────────────────────────────────
// 校验 data URL：只接受图片，单张 ≤ 5MB
function imageDataUrl(value) {
  const m = /^data:image\/(png|jpe?g|webp);base64,([\w+/=]+)$/.exec(String(value || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > 5 * 1024 * 1024) return null;
  return String(value);
}

router.post('/babies/:id/feedings/recognize', wrap(async (req, res) => {
  const id = intId(req.params.id);
  const baby = await babyOf(id);
  if (!baby) return fail(res, 404, '宝宝不存在');
  const img = imageDataUrl(req.body && req.body.image);
  if (!img) return fail(res, 400, '请上传一张图片（PNG/JPG/WebP，5MB 以内）');
  // date 只是「图片里没写日期时的默认日期」（页面当前看的那天，默认今天）
  const wantDate = date(req.body && req.body.date) || D.todayStr();
  try {
    const { items } = await V.recognize(img, wantDate);
    res.json({ items, date: wantDate });
  } catch (err) {
    fail(res, 502, err.message);
  }
}));

// ── 批量添加（库里直接写多条）────────────────────────────────────
router.post('/babies/:id/feedings/batch', wrap(async (req, res) => {
  const id = intId(req.params.id);
  const baby = await babyOf(id);
  if (!baby) return fail(res, 404, '宝宝不存在');
  const list = Array.isArray(req.body && req.body.items) ? req.body.items : null;
  if (!list || !list.length) return fail(res, 400, '没有可添加的记录');
  if (list.length > 50) return fail(res, 400, '一次最多添加 50 条');

  const today = D.todayStr();
  const built = [];
  const errors = [];
  list.forEach((raw, i) => {
    // 批量添加（含图片识别）可以是更早的日期，放宽到 180 天；仍受「不早于出生」「不晚于现在」限制
    const { data, error } = readFeeding(raw, { mode: 'new', baby, maxBackDays: 180 });
    if (error) { errors.push(`第 ${i + 1} 条：${error}`); return; }
    // 页面「今日批量」场景：没给时间就按今天 00:00 起，也不会晚于现在
    built.push(data);
  });
  if (!built.length) return fail(res, 400, errors[0] || '没有有效记录');

  let inserted = 0;
  for (const data of built) {
    const cols = Object.keys(data);
    await q(
      `INSERT INTO feedings (baby_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`,
      [id, ...cols.map((c) => data[c])],
    );
    inserted += 1;
  }
  res.status(201).json({ inserted, total: list.length, errors, date: today });
}));

module.exports = router;
module.exports.readFeeding = readFeeding;
