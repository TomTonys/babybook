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
      // 柱内显示当天总量（瓶喂毫升 + 亲喂分钟），纯数字不带单位
      const total = (Number(d.ml) || 0) + (Number(d.minutes) || 0);
      return `<a class="feed-week__col ${d.date === selected ? 'is-active' : ''} ${d.sessions ? '' : 'is-empty'}" href="#/feeding?date=${d.date}" data-jump="${d.date}" title="${esc(fmtDate(d.date))}：${d.sessions} 次，${fmtNum(d.ml)} ml">
        <span class="feed-week__n">${d.sessions || ''}</span>
        <span class="feed-week__bar"><i style="height:${d.sessions ? Math.max(8, h) : 2}%"></i>${total ? `<span class="feed-week__fill">${fmtNum(total)}</span>` : ''}</span>
        <span class="feed-week__d">${esc(label)}</span>
      </a>`;
    }).join('')}
  </div>
  <div class="feed-week__sum">
    近 7 天：${weekTotal.sessions} 次 · 瓶喂 ${fmtNum(weekTotal.ml)} ml${weekTotal.minutes ? ` · 亲喂 ${fmtNum(weekTotal.minutes)} 分` : ''}
  </div>`;
}

/** 「某天 的记录」卡片：切日期时原地重绘这一块，上面不动 */
function dayCardHtml(view, today) {
  const selected = view.day.date;
  return `
    <div class="card__head">
      <div class="card__title">${icon('bottle')} ${selected === today ? '今天' : fmtDate(selected)} 的记录</div>
      <div class="feed-daypick">
        <input type="date" id="feed-day-pick" value="${esc(selected)}" max="${today}" aria-label="选择日期" />
      </div>
      <div class="feed-daynav">
        <button class="btn btn--ghost btn--sm" data-day="-1">‹ 前一天</button>
        ${selected !== today ? '<button class="btn btn--ghost btn--sm" data-jump-today>回到今天</button>' : ''}
        <button class="btn btn--ghost btn--sm" data-day="1" ${selected >= today ? 'disabled' : ''}>后一天 ›</button>
      </div>
    </div>
    ${listHtml(view.day.items)}`;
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
    fr.onerror = () => reject(new Error('读取图片失败'));
    fr.readAsDataURL(file);
  });
}

/** 把图片缩到最长边 1600px，转成 JPEG data URL（减小上传体积、提高识别稳定性） */
async function shrinkImage(file, maxSide = 1600) {
  const dataUrl = await readFileAsDataUrl(file);
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error('图片打不开'));
    img.src = dataUrl;
  });
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * 图片识别弹窗：选图 → 识别 → 确认/修改列表（日期/时间/奶量）→ 批量添加
 */
function openRecognize(ctx, date) {
  const targetDate = date || todayStr();
  const state = { image: null, preview: '', items: [], busy: false };

  const rowHtml = (it, i) => `
    <div class="rec-row" data-i="${i}">
      <div class="rec-row__main">
        <div class="rec-row__fields">
          <label>日期 <input type="date" data-f="date" value="${esc(it.date || targetDate)}" max="${todayStr()}" /></label>
          <label>时间 <input type="time" data-f="time" value="${esc(it.time || '')}" /></label>
          <select data-f="kind">
            <option value="breast" ${it.kind === 'breast' ? 'selected' : ''}>母乳</option>
            <option value="formula" ${it.kind === 'formula' ? 'selected' : ''}>配方奶</option>
          </select>
          <select data-f="unit">
            <option value="min" ${it.unit === 'min' ? 'selected' : ''}>分钟</option>
            <option value="ml" ${it.unit === 'ml' ? 'selected' : ''}>毫升</option>
          </select>
          <input type="number" data-f="amount" step="1" min="0" value="${it.amount ?? ''}" placeholder="奶量" />
        </div>
        <div class="rec-row__note">${it.note ? `备注：${esc(it.note)}` : ''}</div>
      </div>
      <button type="button" class="icon-btn" data-del="${i}" aria-label="删掉这条">${icon('x', 'icon-sm')}</button>
    </div>`;

  const modal = openModal({
    title: '图片识别喂奶',
    subtitle: '选一张喂奶记录截图或奶瓶照片，AI 读出日期、时间和奶量，确认后一键批量添加',
    body: `
      <div class="rec-upload">
        <input type="file" id="rec-file" accept="image/png,image/jpeg,image/webp" hidden />
        <label class="rec-drop" id="rec-drop" for="rec-file">
          <div class="rec-drop__icon">${icon('camera', 'icon-lg')}</div>
          <b>点这里选图片，或把图片拖进来</b>
          <span>截图、手写记录、奶瓶刻度都行</span>
        </label>
        <div class="rec-preview" id="rec-preview" hidden>
          <img id="rec-preview-img" alt="" />
          <div class="rec-preview__side">
            <button type="button" class="btn btn--soft btn--sm" id="rec-go">${icon('sparkle', 'icon-sm')} 开始识别</button>
            <button type="button" class="btn btn--ghost btn--sm" id="rec-again">换一张图</button>
          </div>
        </div>
        <div class="rec-status" id="rec-status"></div>
      </div>
      <div class="rec-result" id="rec-result" hidden>
        <div class="rec-result__head">
          <b>识别结果</b>
          <span>每条都能改日期/时间/奶量，确认后点下面的按钮批量记下来</span>
        </div>
        <div id="rec-rows"></div>
        <button type="button" class="btn btn--ghost btn--sm" id="rec-add-row">${icon('plus', 'icon-sm')} 手动加一条</button>
      </div>`,
    hideSubmit: true,
    confirmText: '',
  });

  const { form } = modal;
  const fileInput = form.querySelector('#rec-file');
  const drop = form.querySelector('#rec-drop');
  const previewBox = form.querySelector('#rec-preview');
  const previewImg = form.querySelector('#rec-preview-img');
  const statusEl = form.querySelector('#rec-status');
  const resultBox = form.querySelector('#rec-result');
  const rowsEl = form.querySelector('#rec-rows');

  function setStatus(text, tone = '') {
    statusEl.textContent = text || '';
    statusEl.className = `rec-status ${tone ? `rec-status--${tone}` : ''}`;
  }

  function paintRows() {
    rowsEl.innerHTML = state.items.length
      ? state.items.map(rowHtml).join('')
      : '<div class="rec-empty">没识别出记录，可以手动加一条，或换张更清晰的图。</div>';
    resultBox.hidden = !state.items.length;
    form.querySelectorAll('.rec-row').forEach((row) => {
      const it = state.items[Number(row.dataset.i)];
      row.querySelectorAll('[data-f]').forEach((input) => {
        input.addEventListener('input', () => {
          it[input.dataset.f] = input.dataset.f === 'amount' ? Number(input.value) || 0 : input.value;
          if (input.dataset.f === 'unit') {
            // 换单位时奶量上限跟着变
            const amt = row.querySelector('[data-f="amount"]');
            amt.max = it.unit === 'min' ? 240 : 500;
          }
        });
      });
      row.querySelector('[data-del]').addEventListener('click', (e) => {
        // data-del 在按钮上，不在行上；以前取 row.dataset.del 拿到 undefined→NaN→0，总删第一条
        const idx = Number(e.currentTarget.dataset.del);
        if (Number.isInteger(idx) && idx >= 0 && idx < state.items.length) {
          state.items.splice(idx, 1);
          paintRows();
        }
      });
    });
  }

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('请选择图片文件', 'error'); return; }
    setStatus('处理图片…');
    try {
      state.image = await shrinkImage(file);
      state.preview = state.image;
      previewImg.src = state.image;
      previewBox.hidden = false;
      drop.hidden = true;
      setStatus('图片已就绪，点「开始识别」');
      syncFooter();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  function syncFooter() {
    const foot = form.querySelector('.modal__foot');
    if (!foot) return;
    foot.classList.add('rec-foot-wrap');
    let hint = foot.querySelector('#rec-hint');
    let batchBtn = foot.querySelector('#rec-batch');
    if (!hint) {
      hint = document.createElement('span');
      hint.className = 'rec-foot__hint';
      hint.id = 'rec-hint';
      foot.insertBefore(hint, foot.firstChild);
    }
    if (!batchBtn) {
      batchBtn = document.createElement('button');
      batchBtn.type = 'button';
      batchBtn.className = 'btn';
      batchBtn.id = 'rec-batch';
      batchBtn.textContent = '批量添加';
      batchBtn.disabled = true;
      batchBtn.addEventListener('click', batchAdd);
      foot.appendChild(batchBtn);
    }
    batchBtn.disabled = !state.items.length;
    hint.textContent = state.items.length ? `共 ${state.items.length} 条` : '';
  }

  async function recognizeNow() {
    if (!state.image || state.busy) return;
    state.busy = true;
    setStatus('AI 正在识别图片…');
    try {
      const r = await api.post(`/babies/${ctx.baby.id}/feedings/recognize`, { image: state.image, date: targetDate });
      state.items = (r.items || []).map((it) => ({
        ...it,
        time: it.time || '',
        // 图片里写的是哪天就记哪天；识别不出日期才用当前页的日期兜底
        date: it.date || targetDate,
      }));
      paintRows();
      setStatus(state.items.length ? `识别出 ${state.items.length} 条，检查一下再添加` : '没识别出喂奶记录，换个更清楚的图，或手动加一条', state.items.length ? '' : 'warn');
    } catch (err) {
      setStatus(err.message || '识别失败', 'error');
    } finally {
      state.busy = false;
      syncFooter();
    }
  }

  async function batchAdd() {
    if (!state.items.length) return;
    const rows = form.querySelectorAll('.rec-row');
    for (let i = 0; i < state.items.length; i += 1) {
      const it = state.items[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(it.date || ''))) {
        setStatus(`第 ${i + 1} 条还没填日期，补一下再添加`, 'error');
        rows[i]?.querySelector('[data-f="date"]')?.focus();
        return;
      }
      if (!/^\d{2}:\d{2}$/.test(String(it.time || ''))) {
        setStatus(`第 ${i + 1} 条还没填时间，补一下再添加`, 'error');
        rows[i]?.querySelector('[data-f="time"]')?.focus();
        return;
      }
    }
    const items = state.items.map((it) => ({
      kind: it.kind,
      unit: it.unit,
      amount: it.amount,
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
    }
  }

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

    <div class="card card--week">
      <div class="card__head">
        <div class="card__title">${icon('chart')} 近 7 天</div>
        <div class="card__hint">点柱子跳到那天</div>
      </div>
      ${weekBars(view.week, view.weekTotal, selected)}
    </div>

    <div class="card card--day">${dayCardHtml(view, today)}</div>`;

  const add = () => openFeedingForm(ctx);
  el.querySelector('#add-feeding')?.addEventListener('click', add);
  el.querySelector('#recognize-feeding')?.addEventListener('click', () => openRecognize(ctx, selected === today ? today : selected));

  // ── 明细卡片原地刷新：切日期只换当天卡片 + 柱状图高亮，上面的概览不动 ──
  let cur = view;
  const dayCard = el.querySelector('.card--day');
  const weekCard = el.querySelector('.card--week');
  let switchSeq = 0; // 连点时只认最后一次，前一次返回的旧数据丢弃

  function bindDay() {
    el.querySelectorAll('[data-jump]').forEach((a) => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        switchDay(a.dataset.jump);
      });
    });
    el.querySelector('#add-empty')?.addEventListener('click', add);
    el.querySelector('[data-jump-today]')?.addEventListener('click', () => switchDay(today));
    el.querySelectorAll('[data-day]').forEach((b) => {
      b.addEventListener('click', () => {
        const d = new Date(`${cur.day.date}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + Number(b.dataset.day));
        const target = d.toISOString().slice(0, 10);
        if (target > today) return;
        switchDay(target);
      });
    });

    el.querySelector('#feed-day-pick')?.addEventListener('change', (e) => {
      const picked = e.target.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(picked) || picked > today) {
        e.target.value = cur.day.date;
        return;
      }
      switchDay(picked);
    });

    el.querySelectorAll('.feed-item').forEach((node) => {
      const r = cur.day.items.find((x) => x.id === Number(node.dataset.id));
      node.querySelector('[data-action="edit"]')?.addEventListener('click', () => openFeedingForm(ctx, r));
      node.querySelector('[data-action="del"]')?.addEventListener('click', async () => {
        if (!(await confirmDialog(`删除 ${r.date} ${r.time} 这条喂奶记录？`, { confirmText: '删除' }))) return;
        await api.del(`/feedings/${r.id}`);
        toast('已删除');
        // 删完只刷新当前卡片；卡片里没有记录时也要能把空状态按钮绑上
        ctx.reload();
      });
    });
  }

  async function switchDay(date) {
    if (date === cur.day.date) return;
    const seq = ++switchSeq;
    // 先把地址栏同步了，刷新/前进后退不会丢当前日期
    try {
      history.replaceState(null, '', date === today ? '#/feeding' : `#/feeding?date=${date}`);
    } catch { /* 忽略 */ }
    dayCard.classList.add('is-loading');
    try {
      const next = await api.get(`/babies/${baby.id}/feedings${date !== today ? `?date=${date}` : ''}`);
      if (seq !== switchSeq) return; // 期间又点了别的日期，这次结果作废
      cur = next;
      dayCard.innerHTML = dayCardHtml(next, today);
      // 柱状图只换高亮那一格（不整卡重绘，避免柱动画/闪烁）
      weekCard.querySelectorAll('[data-jump]').forEach((a) => {
        a.classList.toggle('is-active', a.dataset.jump === next.day.date);
      });
      bindDay();
    } catch (err) {
      if (seq !== switchSeq) return;
      toast(err.message || '加载失败', 'error');
    } finally {
      if (seq === switchSeq) dayCard.classList.remove('is-loading');
    }
  }

  bindDay();

  // 从概览页「记一次喂奶」跳过来：#/feeding?add=1
  if (ctx.query.get('add')) setTimeout(add, 60);

  return el;
}
