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

  el.querySelectorAll('[data-day]').forEach((b) => {
    b.addEventListener('click', () => {
      const d = new Date(`${selected}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + Number(b.dataset.day));
      const target = d.toISOString().slice(0, 10);
      location.hash = target === today ? '#/feeding' : `#/feeding?date=${target}`;
    });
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
  if (ctx.query.get('add')) setTimeout(add, 60);

  return el;
}
