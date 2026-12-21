'use strict';
/**
 * 喂奶图片识别：把一张喂奶记录截图/照片交给识图模型，解析成结构化的喂奶记录。
 * 识图模型优先用 ai_config.visionModel，留空则沿用 ai_config.model。
 */
const { loadConfig } = require('../routes/ai');
const D = require('./dates');
const T = require('./times');
const F = require('./feedings');

const SYSTEM = [
  '你是「宝宝簿」的喂奶记录识别助手。',
  '用户会发一张图片（可能是喂奶记录 App 的截图、手写记录、奶瓶刻度照片）。',
  '从图片里找出「每一次喂奶」的时间和奶量，并判断是母乳还是配方奶。',
  '严格要求：',
  '1. 只输出 JSON 数组，不要任何解释文字、不要 markdown 代码块标记。',
  '2. 数组每项：{"date":"YYYY-MM-DD","time":"HH:mm","amount":数字,"unit":"ml"或"min","kind":"breast"或"formula","note":"可选"}',
  '3. 亲喂（母乳直接吃）记分钟(unit=min)，瓶喂记毫升(unit=ml)且在 note 里可写“瓶喂/挤出来的”。',
  '4. 图片里能看到日期（如“2026年12月18日”“12-18”“12/18”“昨天”）时，把对应日期换算成 YYYY-MM-DD 填到 date；',
  '   同一天的多条记录 date 相同。图片里有多天的记录时，每一天的条目都保留，各自带自己的 date。',
  '   图片里没有任何日期线索时，date 填 null（系统会按你指定的默认日期处理）。',
  '5. 看不清数字的条目宁可省略，不要编造奶量；如果只缺时间，time 填 null 并保留该条。',
  '6. 图片里没有任何喂奶记录时，输出 []。',
].join('\n');

function stripCodeFence(text) {
  return String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

/** 从模型回复里抠出 JSON 数组（有时会带一句前言） */
function extractJsonArray(text) {
  const cleaned = stripCodeFence(text);
  try {
    const v = JSON.parse(cleaned);
    if (Array.isArray(v)) return v;
  } catch { /* 继续尝试 */ }
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const v = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(v)) return v;
    } catch { /* 无法解析 */ }
  }
  return null;
}

function normalizeKind(value) {
  const s = String(value || '').toLowerCase();
  if (/formula|配方|奶粉/.test(s)) return 'formula';
  if (/breast|母乳|亲喂/.test(s)) return 'breast';
  if (s === 'formula') return 'formula';
  return null;
}

function normalizeUnit(value, kind) {
  const s = String(value || '').toLowerCase();
  if (/min|分钟|分|亲喂/.test(s)) return 'min';
  if (/ml|毫升|瓶喂/.test(s)) return 'ml';
  // 兜底：母乳默认亲喂分钟，配方奶默认毫升
  return kind === 'breast' ? 'min' : 'ml';
}

/**
 * 解析模型返回的数组 → 规范化列表，过滤掉不合法的。
 * 每条：{ time, date, fed_at, amount, unit, kind, note, confidence }
 */
function normalizeItems(list, date) {
  const today = date || D.todayStr();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object') continue;
    const kind = normalizeKind(raw.kind) || 'formula';
    const unit = normalizeUnit(raw.unit, kind);
    const amount = F.parseAmount(raw.amount, unit);
    if (amount === null || amount <= 0) continue;
    // 时间：接受 HH:mm，也接受 2026-12-19 08:30 这种带日期的
    const timeRaw = raw.time == null ? '' : String(raw.time || raw.fed_at || '').trim();
    const m = /(?:(\d{4}-\d{2}-\d{2})[ T])?(\d{1,2}):(\d{2})/.exec(timeRaw);
    // 日期：单条自己的 date 优先 >> 时间字段里带的日期 >> 默认日期
    let ownDate = '';
    const dRaw = raw.date == null ? '' : String(raw.date).trim();
    const dm = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(dRaw);
    if (dm) {
      ownDate = `${dm[1]}-${String(Number(dm[2])).padStart(2, '0')}-${String(Number(dm[3])).padStart(2, '0')}`;
    }
    const day = ownDate && D.isDate(ownDate) ? ownDate : (m && m[1] ? m[1] : today);
    // 没有时间的条目保留，时间留空让用户补；这样“只写了奶量”的图也能用
    const hh = m ? String(Math.min(23, Number(m[2]))).padStart(2, '0') : '';
    const mm = m ? String(Math.min(59, Number(m[3]))).padStart(2, '0') : '';
    const time = hh ? `${hh}:${mm}` : '';
    const fedAt = `${day} ${time || '08:00'}`;
    if (time && !T.isDateTime(fedAt)) continue;
    out.push({
      time,
      date: day,
      fed_at: fedAt,
      kind,
      kindLabel: F.KIND_LABEL[kind],
      amount,
      unit,
      note: String(raw.note || '').slice(0, 255),
    });
  }
  // 按时间排序
  out.sort((a, b) => (a.fed_at < b.fed_at ? -1 : a.fed_at > b.fed_at ? 1 : 0));
  return out;
}

/** 调模型识别图片。imageDataUrl: data:image/...;base64,... */
async function recognize(imageDataUrl, date) {
  const cfg = await loadConfig();
  if (!cfg.baseUrl) throw new Error('还没有配置 AI 服务，请先到「AI 设置」填写 API 地址');
  const model = cfg.visionModel || cfg.model;
  if (!model) throw new Error('请先在「AI 设置」里填写模型名（或识图模型）');

  const today = date || D.todayStr();
  const sys = `${SYSTEM}\n今天是 ${today}（Asia/Shanghai）。`;

  const body = {
    model,
    temperature: 0.1,
    max_tokens: 2000,
    messages: [
      { role: 'system', content: sys },
      {
        role: 'user',
        content: [
          { type: 'text', text: '识别这张图片里的喂奶记录，输出 JSON 数组。' },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      },
    ],
  };

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/v1/chat/completions`, {
      method: 'POST', headers, body: JSON.stringify(body),
      signal: AbortSignal.timeout(90000),
    });
  } catch (err) {
    throw new Error(`无法连接识图服务：${err.message}`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = (data && data.error && (data.error.message || JSON.stringify(data.error))) || '';
    throw new Error(`识图服务返回 ${res.status}${detail ? `：${detail}` : ''}`.slice(0, 300));
  }
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('识图服务没有返回内容');
  const arr = extractJsonArray(Array.isArray(text) ? text.map((p) => p.text || '').join('') : text);
  if (!arr) throw new Error('没能从识图结果里解析出记录，换个更清楚的图试试');
  return { items: normalizeItems(arr, today), raw: text };
}

module.exports = { recognize, normalizeItems, extractJsonArray };
