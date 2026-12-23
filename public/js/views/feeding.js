import { api } from '../api.js';
import { icon, chip, emptyState, openModal, toast, confirmDialog, field, formValues } from '../ui.js';
import {
  esc, fmtDate, fmtNum, todayStr, nowParts, durationLabel, amountUnit,
} from '../util.js';

/** 种类的中文简称与配色（完整名称由后端带 kindLabel） */
const KIND = {
  breast: { short: '母', tone: 'accent' },
  formula: { short: '配', tone: 'amber' },
};

/** 常用奶量，一键填好 */
const PRESETS = {
  ml: [30, 60, 90, 120, 150, 180],
  min: [5, 10, 15, 20, 30],
};

/**
 * 弹窗表单。state 在弹窗生命周期内共享（种类/单位切换、一键数值都要读它）
 */
function openFeedingForm(ctx, record = null) {
  const r = record || {};
  const { date: d0, time: t0 } = nowParts();
  const init = {
    kind: r.kind || 'breast',
    unit: r.unit || (r.kind === 'formula' ? 'ml' : 'min'),
    amount: r.amount > 0 ? r.amount : '',
    date: r.fed_at ? String(r.fed_at).slice(0, 10) : d0,
    time: r.fed_at ? String(r.fed_at).slice(11, 16) : t0,
  };

  const body = `
    <div class="feed-form">
      <div class="field field--wide">
        <label>喂了什么</label>
        <div class="seg seg--big" id="ff-kind">
          <button type="button" data-kind="breast">🤱 母乳</button>
          <button type="button" data-kind="formula">🍼 配方奶</button>
        </div>
      </div>

      <div class="field field--wide">
        <label>怎么喂的</label>
        <div class="seg seg--big" id="ff-unit">
          <button type="button" data-unit="min">亲喂（记分钟）</button>
          <button type="button" data-unit="ml">瓶喂（记毫升）</button>
        </div>
        <span class="hint" id="ff-unit-hint"></span>
      </div>

      <div class="form-grid">
        ${field({ label: '奶量', name: 'amount', type: 'number', step: '1', inputmode: 'decimal', value: init.amount, placeholder: '数字', min: 0, max: 500 })}
        <div class="field">
          <label>常用量</label>
          <div class="feed-presets" id="ff-presets"></div>
        </div>
        <div class="field field--wide">
          <label>喂养时间</label>
          <div class="feed-when">
            <div class="feed-when__ctl">
              <button type="button" class="icon-btn" data-step="-10" title="早 10 分钟">−</button>
              <input type="time" id="ff-time" name="time" lang="zh-CN" step="60" value="${init.time}" />
              <button type="button" class="icon-btn" data-step="10" title="晚 10 分钟">+</button>
              <button type="button" class="btn btn--ghost btn--sm" id="ff-now">现在</button>
            </div>
            <input type="date" id="ff-date" name="date" value="${init.date}" max="${todayStr()}" />
          </div>
          <span class="hint">别忘了前几天，改这里补录</span>
        </div>
        ${field({ label: '备注', name: 'note', value: r.note || '', wide: true, placeholder: '可选，比如 夜里那一顿、吐了一点…' })}
      </div>
    </div>
    <input type="hidden" name="kind" value="${esc(init.kind)}" />
    <input type="hidden" name="unit" value="${esc(init.unit)}" />`;

  const modal = openModal({
    title: record ? '编辑喂奶记录' : '记一次喂奶',
    subtitle: record ? '' : '母乳亲喂和瓶喂的单位不同，选一下就行',
    body,
    confirmText: record ? '保存' : '记下来',
    onSubmit: async (fd) => {
      const data = formValues(fd);
      const payload = {
        kind: data.kind,
        unit: data.unit,
        amount: data.amount,
        fed_at: `${data.date} ${data.time}`,
        note: data.note,
      };
      if (!payload.amount) throw new Error(payload.unit === 'min' ? '填一下喂了多久' : '填一下喂了多少毫升');
      if (record) await api.patch(`/feedings/${record.id}`, payload);
      else await api.post(`/babies/${ctx.baby.id}/feedings`, payload);
      toast(record ? '已保存' : '记好了', 'ok');
      ctx.reload();
    },
  });

  const { form } = modal;
  const kindInput = form.querySelector('[name="kind"]');
  const unitInput = form.querySelector('[name="unit"]');
  const amountInput = form.querySelector('[name="amount"]');
  const timeInput = form.querySelector('#ff-time');
  const dateInput = form.querySelector('#ff-date');

  function paint() {
    const kind = kindInput.value;
    const unit = unitInput.value;
    form.querySelectorAll('#ff-kind button').forEach((b) => b.classList.toggle('active', b.dataset.kind === kind));
    form.querySelectorAll('#ff-unit button').forEach((b) => b.classList.toggle('active', b.dataset.unit === unit));

    const amountField = amountInput.closest('.field');
    amountField.querySelector('label').innerHTML = unit === 'min'
      ? `喂了多久（分钟）<span style="color:var(--accent)">*</span>`
      : `奶量（毫升）<span style="color:var(--accent)">*</span>`;
    amountInput.placeholder = unit === 'min' ? '15' : '90';
    amountInput.max = unit === 'min' ? 240 : 500;

    const hint = form.querySelector('#ff-unit-hint');
    if (kind === 'formula') {
      hint.textContent = '配方奶一般记毫升；按分钟喂的那种（比如米粉混奶）也能选分钟。';
    } else if (unit === 'min') {
      hint.textContent = '亲喂：数一下这次吃了大概几分钟。';
    } else {
      hint.textContent = '瓶喂：母乳挤出来再喂，记毫升。';
    }

    const presets = form.querySelector('#ff-presets');
    presets.innerHTML = PRESETS[unit]
      .map((v) => `<button type="button" class="chip chip--ghost feed-preset" data-v="${v}">${v}${unit === 'min' ? ' 分' : ' ml'}</button>`)
      .join('');
    presets.querySelectorAll('.feed-preset').forEach((b) => {
      b.addEventListener('click', () => {
        amountInput.value = b.dataset.v;
        amountInput.focus({ preventScroll: true });
      });
    });
  }

  form.querySelectorAll('#ff-kind button').forEach((b) => {
    b.addEventListener('click', () => {
      const prev = kindInput.value;
      kindInput.value = b.dataset.kind;
      // 换成配方奶时默认切到毫升；换成母乳保持当前单位（亲喂/瓶喂都可能）
      if (b.dataset.kind === 'formula' && unitInput.value !== 'ml') {
        unitInput.value = 'ml';
        amountInput.value = '';
      }
      if (prev !== b.dataset.kind && b.dataset.kind === 'breast' && !amountInput.value) {
        // 母乳默认亲喂
        unitInput.value = 'min';
      }
      paint();
    });
  });

  form.querySelectorAll('#ff-unit button').forEach((b) => {
    b.addEventListener('click', () => {
      if (unitInput.value === b.dataset.unit) return;
      unitInput.value = b.dataset.unit;
      amountInput.value = '';
      paint();
      amountInput.focus({ preventScroll: true });
    });
  });

  form.querySelectorAll('[data-step]').forEach((b) => {
    b.addEventListener('click', () => {
      const step = Number(b.dataset.step);
      const [h, m] = (timeInput.value || nowParts().time).split(':').map(Number);
      let total = h * 60 + m + step;
      const today = todayStr();
      if (dateInput.value === today) {
        // 不越过「现在」：往未来推时以当前时刻为上限
        const now = nowParts();
        const nowTotal = Number(now.time.slice(0, 2)) * 60 + Number(now.time.slice(3));
        if (total > nowTotal) total = nowTotal;
      }
      total = ((total % 1440) + 1440) % 1440;
      timeInput.value = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    });
  });

  form.querySelector('#ff-now').addEventListener('click', () => {
    const now = nowParts();
    dateInput.value = now.date;
    timeInput.value = now.time;
  });

  paint();
  return modal;
}

/* ── 今日卡片 ─────────────────────────────────────────── */
function statLine(n, unit, label) {
  return `${fmtNum(n)}${unit ? `<small>${unit}</small>` : ''}`;
}

function todayCard(view) {
  const s = view.day.stats;
  const last = view.last;
  const lastText = last
    ? last.hasGap && last.gapMin != null
      ? `上次 ${esc(last.time)} 喂的，<b>${esc(durationLabel(last.gapMin))}前</b>`
      : `上次是 ${esc(fmtDate(last.date, { year: false }))} ${esc(last.time)}`
    : '还没有喂奶记录';
  return `<div class="feed-today">
    <div class="feed-today__main">
      <div class="feed-today__label">${icon('clock', 'icon-sm')} ${last && last.hasGap ? '距上次喂奶' : '上次喂奶'}</div>
      <div class="feed-today__big">${!last ? '还没记' : last.hasGap && last.gapMin != null ? esc(durationLabel(last.gapMin)) : `${esc(fmtDate(last.date, { year: false }))} ${esc(last.time)}`}</div>
      <div class="feed-today__sub">${lastText}${last && last.amount ? ` · ${esc(last.kindLabel)} ${fmtNum(last.amount)} ${esc(amountUnit(last.unit))}` : ''}</div>
    </div>
    <div class="feed-today__grid">
      <div class="feed-mini"><span>今天次数</span><b>${s.sessions}<small>次</small></b></div>
      <div class="feed-mini"><span>母乳</span><b>${s.breastSessions}<small>次</small></b>${s.minutes ? `<i>亲喂 ${fmtNum(s.minutes)} 分</i>` : ''}${s.breastMl ? `<i>瓶喂 ${fmtNum(s.breastMl)} ml</i>` : ''}</div>
      <div class="feed-mini"><span>配方奶</span><b>${s.formulaSessions}<small>次</small></b>${s.formulaMl ? `<i>${fmtNum(s.formulaMl)} ml</i>` : ''}</div>
      <div class="feed-mini"><span>今天奶量</span><b>${fmtNum(s.ml)}<small>ml</small></b>${s.minutes ? `<i>另有亲喂 ${fmtNum(s.minutes)} 分</i>` : ''}</div>
    </div>
  </div>`;
}

/* ── 近 7 天 ─────────────────────────────────────────── */
function weekBars(week, weekTotal, selected) {
  const max = Math.max(1, ...week.map((d) => d.sessions));
  return `<div class="feed-week">
    ${week.map((d) => {
      const label = `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8, 10))}`;
      const h = Math.round((d.sessions / max) * 100);
      return `<a class="feed-week__col ${d.date === selected ? 'is-active' : ''} ${d.sessions ? '' : 'is-empty'}" href="#/feeding?date=${d.date}" title="${esc(fmtDate(d.date))}：${d.sessions} 次，${fmtNum(d.ml)} ml">
        <span class="feed-week__n">${d.sessions || ''}</span>
        <span class="feed-week__bar"><i style="height:${d.sessions ? Math.max(8, h) : 2}%"></i></span>
        <span class="feed-week__d">${esc(label)}</span>
      </a>`;
    }).join('')}
  </div>
  <div class="feed-week__sum">
    近 7 天：${weekTotal.sessions} 次 · 瓶喂 ${fmtNum(weekTotal.ml)} ml${weekTotal.minutes ? ` · 亲喂 ${fmtNum(weekTotal.minutes)} 分` : ''}
  </div>`;
}

/* ── 列表 ────────────────────────────────────────────── */
function listHtml(items) {
  if (!items.length) {
    return emptyState({
      iconName: 'bottle',
      title: '这一天还没喂奶记录',
      desc: '喂完点一下「记一次喂奶」，时间和奶量就都存下来了。',
      action: '<button class="btn" id="add-empty">记一次喂奶</button>',
    });
  }
  return `<div class="feed-list">
    ${items.map((r) => `
      <div class="feed-item" data-id="${r.id}">
        <div class="feed-item__time">${esc(r.time)}${r.gapMin != null ? `<span>隔 ${esc(durationLabel(r.gapMin))}</span>` : ''}</div>
        <div class="feed-item__kind feed-item__kind--${KIND[r.kind] ? KIND[r.kind].tone : ''}">${esc(KIND[r.kind] ? KIND[r.kind].short : '奶')}</div>
        <div class="feed-item__main">
          <div class="feed-item__title">${esc(r.kindLabel)} · <b>${fmtNum(r.amount)} ${esc(amountUnit(r.unit))}</b></div>
          <div class="feed-item__sub">${r.unit === 'min' ? '亲喂' : '瓶喂'}${r.note ? ` · ${esc(r.note)}` : ''}</div>
        </div>
        <div class="feed-item__actions">
          <button class="icon-btn" data-action="edit" aria-label="编辑">${icon('pen', 'icon-sm')}</button>
          <button class="icon-btn" data-action="del" aria-label="删除">${icon('trash', 'icon-sm')}</button>
        </div>
      </div>`).join('')}
  </div>`;
}

/* ── 图片识别 ─────────────────────────────────────────── */
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error('读图失败'));
    fr.readAsDataURL(file);
  });
}

function compressImage(file, maxSide = 1600) {
  return new Promise(async (resolve, reject) => {
    try {
      const url = await readFileAsDataUrl(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('图片打不开'));
      img.src = url;
    } catch (e) { reject(e); }
  });
}

function openRecognize(ctx, date) {
  const today = todayStr();
  const targetDate = date || today;
  const state = { items: [], busy: false };

  const body = `
    <div class="rec-upload">
      <label class="rec-drop" id="rec-drop">
        <div class="rec-drop__icon">${icon('camera')}</div>
        <b>选一张截图或照片</b>
        <span>AI 会读出里面的喂奶时间和奶量</span>
        <input type="file" id="rec-file" accept="image/*" hidden />
      </label>
      <div class="rec-preview" id="rec-preview" hidden>
        <img id="rec-img" alt="预览" />
        <div class="rec-preview__side">
          <button type="button" class="btn btn--ghost btn--sm" id="rec-again">换一张</button>
          <button type="button" class="btn btn--sm" id="rec-go">${icon('camera', 'icon-sm')} 开始识别</button>
        </div>
      </div>
      <div class="rec-status" id="rec-status"></div>
      <div class="rec-result" id="rec-result" hidden>
        <div class="rec-result__head">
          <b>识别到这些，核对一下</b>
          <span id="rec-count"></span>
        </div>
        <div id="rec-rows"></div>
        <button type="button" class="btn btn--ghost btn--sm" id="rec-add-row">${icon('plus', 'icon-sm')} 再加一条</button>
      </div>
    </div>`;

  const modal = openModal({
    title: '图片识别喂奶记录',
    subtitle: '识别只是帮你填表，确认后再添加',
    body,
    footer: `<div class="rec-foot__hint" id="rec-foot-hint">先选一张图</div>
      <button type="button" class="btn btn--ghost" data-close>取消</button>
      <button type="button" class="btn" id="rec-submit" disabled>批量添加</button>`,
  });

  const { form, footer } = modal;
  const drop = form.querySelector('#rec-drop');
  const fileInput = form.querySelector('#rec-file');
  const preview = form.querySelector('#rec-preview');
  const img = form.querySelector('#rec-img');
  const status = form.querySelector('#rec-status');
  const resultBox = form.querySelector('#rec-result');
  const rowsBox = form.querySelector('#rec-rows');
  const countEl = form.querySelector('#rec-count');
  const footHint = footer.querySelector('#rec-foot-hint');
  const submitBtn = footer.querySelector('#rec-submit');

  function setStatus(text, tone = '') {
    status.textContent = text;
    status.className = `rec-status${tone ? ` rec-status--${tone}` : ''}`;
  }

  function syncFooter() {
    const n = state.items.length;
    submitBtn.disabled = !n || state.busy;
    countEl.textContent = n ? `共 ${n} 条` : '';
    footHint.textContent = n ? `将按每条自己的日期写入` : '先选一张图';
  }

  function paintRows() {
    rowsBox.innerHTML = state.items.map((it, i) => `
      <div class="rec-row" data-i="${i}">
        <div class="rec-row__main">
          <div class="rec-row__fields">
            <label>日期 <input type="date" data-k="date" value="${esc(it.date)}" max="${today}" /></label>
            <label>时间 <input type="time" data-k="time" value="${esc(it.time)}" /></label>
            <label>类型
              <select data-k="kind">
                <option value="breast" ${it.kind === 'breast' ? 'selected' : ''}>母乳</option>
                <option value="formula" ${it.kind === 'formula' ? 'selected' : ''}>配方奶</option>
              </select>
            </label>
            <label>单位
              <select data-k="unit">
                <option value="min" ${it.unit === 'min' ? 'selected' : ''}>亲喂·分钟</option>
                <option value="ml" ${it.unit === 'ml' ? 'selected' : ''}>瓶喂·毫升</option>
              </select>
            </label>
            <label>数量 <input type="number" data-k="amount" value="${esc(it.amount)}" min="0" step="1" /></label>
            <button type="button" class="icon-btn" data-del="${i}" aria-label="删掉这条">${icon('x', 'icon-sm')}</button>
          </div>
          <div class="rec-row__note">${it.note ? esc(it.note) : ''}</div>
        </div>
      </div>`).join('');

    rowsBox.querySelectorAll('.rec-row').forEach((row) => {
      const idx = Number(row.dataset.i);
      const item = state.items[idx];
      if (!item) return;
      row.querySelectorAll('[data-k]').forEach((c) => {
        c.addEventListener('input', () => {
          const k = c.dataset.k;
          item[k] = k === 'amount' ? Number(c.value) || 0 : c.value;
        });
      });
      row.querySelector('[data-del]').addEventListener('click', (e) => {
        // data-del 在按钮上，不在行上；以前取 row.dataset.del 拿到 undefined→NaN→0，总删第一条
        const idx2 = Number(e.currentTarget.dataset.del);
        if (Number.isInteger(idx2) && idx2 >= 0 && idx2 < state.items.length) {
          state.items.splice(idx2, 1);
          paintRows();
          syncFooter();
        }
      });
    });
  }

  async function recognizeNow() {
    state.busy = true;
    syncFooter();
    setStatus('正在识别…');
    try {
      const dataUrl = img.src;
      const r = await api.post(`/babies/${ctx.baby.id}/feedings/recognize`, { image: dataUrl, date: targetDate });
      state.items = r.items.map((it) => ({
        date: it.date || targetDate,
        time: it.time,
        kind: it.kind === 'breast' ? 'breast' : 'formula',
        unit: it.unit === 'min' ? 'min' : 'ml',
        amount: Number(it.amount) || '',
        note: it.note || '',
      }));
      resultBox.hidden = !state.items.length;
      paintRows();
      if (state.items.length) {
        setStatus('识别完成了，核对一下时间和奶量');
      } else {
        setStatus('没认出喂奶记录，换一张清楚的试试', 'warn');
      }
    } catch (err) {
      setStatus(err.message || '识别失败', 'error');
    }
    state.busy = false;
    syncFooter();
  }

  async function handleFile(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setStatus('只能选图片文件', 'error');
    state.items = [];
    resultBox.hidden = true;
    rowsBox.innerHTML = '';
    syncFooter();
    try {
      setStatus('正在处理图片…');
      img.src = await compressImage(file);
      preview.hidden = false;
      drop.hidden = true;
      setStatus('图片准备好了，点「开始识别」');
    } catch (err) {
      setStatus(err.message || '图片处理失败', 'error');
    }
  }

  submitBtn.addEventListener('click', async () => {
    if (!state.items.length || state.busy) return;
    state.busy = true;
    syncFooter();
    setStatus('正在添加…');
    const items = state.items.map((it) => ({
      kind: it.kind,
      unit: it.unit,
      amount: Number(it.amount) || 0,
      fed_at: `${it.date} ${it.time}`,
      note: it.note || '',
    }));
    try {
      const r = await api.post(`/babies/${ctx.baby.id}/feedings/batch`, { items });
      modal.close();
      await ctx.reload();
      toast(`已添加 ${r.inserted} 条喂奶记录`, 'ok');
    } catch (err) {
      setStatus(err.message || '添加失败', 'error');
      state.busy = false;
      syncFooter();
    }
  });

  fileInput.addEventListener('change', (e) => handleFile(e.target.files[0]));
  form.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-drag'); });
  form.addEventListener('dragleave', () => drop.classList.remove('is-drag'));
  form.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-drag');
    handleFile(e.dataTransfer.files[0]);
  });
  form.querySelector('#rec-go').addEventListener('click', recognizeNow);
  form.querySelector('#rec-again').addEventListener('click', () => {
    previewBox.hidden = true;
    drop.hidden = false;
    fileInput.value = '';
    setStatus('');
  });
  form.querySelector('#rec-add-row').addEventListener('click', () => {
    state.items.push({ date: targetDate, time: nowParts().time, kind: 'formula', unit: 'ml', amount: '', note: '' });
    paintRows();
    syncFooter();
  });

  syncFooter();
  return modal;
}

export async function renderFeeding(ctx) {
  const { baby } = ctx;
  const today = todayStr();
  const qDate = ctx.query.get('date');
  const day = qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : today;
  const view = await api.get(`/babies/${baby.id}/feedings${day !== today ? `?date=${day}` : ''}`);
  const selected = view.day.date;

  const el = document.createElement('div');
  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>喂奶</h1>
        <p>每喂完记一下：时间、奶量、母乳还是配方奶。${baby.isBorn ? `现在是 ${esc(baby.ageText)}` : ''}</p>
      </div>
      <div class="page-head__actions">
        <button class="btn btn--ghost btn--sm" id="recognize-feeding">${icon('camera', 'icon-sm')} 图片识别</button>
        <button class="btn btn--sm" id="add-feeding">${icon('plus', 'icon-sm')} 记一次喂奶</button>
      </div>
    </div>

    <div class="card feed-card">${todayCard(view)}</div>

    <div class="card">
      <div class="card__head">
        <div class="card__title">${icon('chart')} 近 7 天</div>
        <div class="card__hint">点柱子跳到那天</div>
      </div>
      ${weekBars(view.week, view.weekTotal, selected)}
    </div>

    <div class="card">
      <div class="card__head">
        <div class="card__title">${icon('bottle')} ${selected === today ? '今天' : fmtDate(selected)} 的记录</div>
        <div class="feed-daypick">
          <input type="date" id="feed-day-pick" value="${esc(selected)}" max="${today}" aria-label="选择日期" />
        </div>
        <div class="feed-daynav">
          <button class="btn btn--ghost btn--sm" data-day="-1">‹ 前一天</button>
          ${selected !== today ? '<a class="btn btn--ghost btn--sm" href="#/feeding">回到今天</a>' : ''}
          <button class="btn btn--ghost btn--sm" data-day="1" ${selected >= today ? 'disabled' : ''}>后一天 ›</button>
        </div>
      </div>
      ${listHtml(view.day.items)}
    </div>`;

  const add = () => openFeedingForm(ctx);
  el.querySelector('#add-feeding')?.addEventListener('click', add);
  el.querySelector('#add-empty')?.addEventListener('click', add);
  el.querySelector('#recognize-feeding')?.addEventListener('click', () => openRecognize(ctx, selected === today ? today : selected));

  el.querySelectorAll('[data-day]').forEach((b) => {
    b.addEventListener('click', () => {
      const d = new Date(`${selected}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + Number(b.dataset.day));
      const target = d.toISOString().slice(0, 10);
      location.hash = target === today ? '#/feeding' : `#/feeding?date=${target}`;
    });
  });

  el.querySelector('#feed-day-pick')?.addEventListener('change', (e) => {
    const picked = e.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(picked) || picked > today) {
      e.target.value = selected;
      return;
    }
    location.hash = picked === today ? '#/feeding' : `#/feeding?date=${picked}`;
  });

  el.querySelectorAll('.feed-item').forEach((node) => {
    const r = view.day.items.find((x) => x.id === Number(node.dataset.id));
    node.querySelector('[data-action="edit"]')?.addEventListener('click', () => openFeedingForm(ctx, r));
    node.querySelector('[data-action="del"]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`删除 ${r.date} ${r.time} 这条喂奶记录？`, { confirmText: '删除' }))) return;
      await api.del(`/feedings/${r.id}`);
      toast('已删除');
      ctx.reload();
    });
  });

  // 从概览页「记一次喂奶」跳过来：#/feeding?add=1
  if (ctx.query.get('add')) openFeedingForm(ctx);

  return el;
}
