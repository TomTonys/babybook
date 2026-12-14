import { api } from './api.js';
import { icon, toast, field, formValues } from './ui.js';
import { esc, formatAge, fmtDate } from './util.js';
import { renderOverview } from './views/overview.js';
import { renderVaccines } from './views/vaccines.js';
import { renderPrenatal } from './views/prenatal.js';
import { renderGrowth } from './views/growth.js';
import { renderFeeding } from './views/feeding.js';
import { renderSettings } from './views/settings.js';
import { renderAi } from './views/ai.js';

const app = document.getElementById('app');

const state = { user: null, babies: [], baby: null, route: 'overview' };

/**
 * 导航显隐。
 * 每条可加 autoHide：({ baby }) => 布尔，表示「按当前情况自动隐藏」；
 * 用户在设置页拨的开关（localStorage）优先级更高，能强制显示/隐藏。
 * 概览、设置不让关，关了就回不到设置页。
 */
const NAV = [
  { key: 'overview', hash: '#/', label: '概览', icon: 'home', locked: true },
  { key: 'feeding', hash: '#/feeding', label: '喂奶', icon: 'bottle', autoHide: ({ baby }) => !baby.isBorn },
  { key: 'vaccines', hash: '#/vaccines', label: '疫苗', icon: 'syringe', autoHide: ({ baby }) => !baby.isBorn },
  // 宝宝出生后默认收起产检；孕期则默认显示
  { key: 'prenatal', hash: '#/prenatal', label: '产检', icon: 'heart', autoHide: ({ baby }) => baby.isBorn },
  { key: 'growth', hash: '#/growth', label: '成长', icon: 'chart', autoHide: ({ baby }) => !baby.isBorn },
  { key: 'ai', hash: '#/ai', label: 'AI 助手', icon: 'sparkle' },
  { key: 'settings', hash: '#/settings', label: '设置', icon: 'settings', locked: true },
];

const NAV_STORE = 'bb_nav';

const VIEWS = {
  overview: renderOverview,
  feeding: renderFeeding,
  vaccines: renderVaccines,
  prenatal: renderPrenatal,
  growth: renderGrowth,
  ai: renderAi,
  settings: renderSettings,
};

/** 用户手动开关：{ prenatal: true/false }，没设过就按自动规则 */
function navOverrides() {
  try {
    const raw = JSON.parse(localStorage.getItem(NAV_STORE) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function setNavOverride(key, visible) {
  const all = navOverrides();
  all[key] = Boolean(visible);
  localStorage.setItem(NAV_STORE, JSON.stringify(all));
}

/** 是否显示：手动设置优先，否则按 autoHide 规则 */
function navVisible(item, ctx) {
  if (item.locked) return true;
  const manual = navOverrides()[item.key];
  if (typeof manual === 'boolean') return manual;
  return item.autoHide ? !item.autoHide(ctx) : true;
}

function visibleNav() {
  const ctx = { baby: state.baby };
  return NAV.filter((item) => navVisible(item, ctx));
}

/** 设置页用：列出可开关的项及当前生效状态 */
function navSettings() {
  const ctx = { baby: state.baby };
  return NAV.filter((item) => !item.locked).map((item) => {
    const manual = navOverrides()[item.key];
    return {
      key: item.key,
      label: item.label,
      icon: item.icon,
      visible: navVisible(item, ctx),
      manual: typeof manual === 'boolean' ? manual : null,
      autoVisible: item.autoHide ? !item.autoHide(ctx) : true,
    };
  });
}

function currentRoute() {
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
  return VIEWS[hash] ? hash : 'overview';
}

/** 带参数跳转：go('#/feeding', { add: 1 }) → #/feeding?add=1 */
function go(hash, query) {
  const target = query ? `${hash}?${new URLSearchParams(query).toString()}` : hash;
  if (location.hash === target) return;
  location.hash = target;
}

/** 读取当前 hash 里的查询参数 */
function routeQuery() {
  const idx = location.hash.indexOf('?');
  return new URLSearchParams(idx < 0 ? '' : location.hash.slice(idx + 1));
}

function avatar(baby, cls = '') {
  if (baby && baby.avatar) {
    return `<div class="avatar ${cls}"><img src="${esc(baby.avatar)}" alt="" /></div>`;
  }
  const letter = baby ? (baby.nickname || baby.name || '宝').slice(0, 1) : '宝';
  return `<div class="avatar ${cls}">${esc(letter)}</div>`;
}

/* ── 登录 ─────────────────────────────────────────────── */
function renderLogin() {
  state.user = null;
  app.innerHTML = `
    <div class="login">
      <div class="login__brand">
        <div class="login__logo">${icon('baby')}<span>BABYBOOK</span></div>
        <div>
          <h1>宝宝簿</h1>
          <p>把产检、出生、疫苗和每一次长高，都收进一本只属于你们家的册子里。</p>
        </div>
        <div class="login__logo" style="letter-spacing:.08em;font-size:12px;color:rgba(244,239,230,.5)">
          自托管 · 数据在自己的服务器
        </div>
      </div>
      <div class="login__panel">
        <form class="login__box" id="login-form">
          <h2>欢迎回来</h2>
          <p>登录后继续记录宝宝的成长</p>
          <div class="field" style="margin-bottom:14px">
            <label for="login-user">账号</label>
            <input id="login-user" name="username" autocomplete="username" required />
          </div>
          <div class="field" style="margin-bottom:20px">
            <label for="login-pass">密码</label>
            <input id="login-pass" name="password" type="password" autocomplete="current-password" required />
          </div>
          <button class="btn btn--block" type="submit">登录</button>
          <div class="login__foot">首次部署的管理员账号见服务器启动日志，或 .env 中的 ADMIN_USER / ADMIN_PASSWORD</div>
        </form>
      </div>
    </div>`;

  const form = document.getElementById('login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const values = formValues(form);
      await api.post('/auth/login', values);
      await boot();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
  form.querySelector('input').focus();
}

/* ── 首次引导 ─────────────────────────────────────────── */
function renderOnboarding() {
  app.innerHTML = `
    <div class="onboard">
      <form class="onboard__card" id="onboard-form">
        <div class="onboard__mark">${icon('baby', 'icon-lg')}</div>
        <h1>先建一份宝宝档案</h1>
        <p class="lead">还没出生也可以先建：填预产期，产检记录就有了孕周；出生后再补出生信息，疫苗表会自动排好。</p>
        <div class="form-grid">
          ${field({ label: '姓名 / 小名', name: 'name', placeholder: '比如 小满', required: true, wide: true })}
          ${field({ label: '性别', name: 'gender', type: 'select', options: [
            { value: 'female', label: '女宝宝' }, { value: 'male', label: '男宝宝' }, { value: 'unknown', label: '暂不填写' },
          ] })}
          ${field({ label: '预产期', name: 'due_date', type: 'date', hint: '用于计算孕周' })}
          ${field({ label: '出生日期', name: 'birth_date', type: 'date', hint: '已出生再填，留空表示孕期' })}
          ${field({ label: '出生体重（克）', name: 'birth_weight_g', type: 'number', placeholder: '3250', min: 200, max: 9000 })}
          ${field({ label: '出生身长（cm）', name: 'birth_length_cm', type: 'number', placeholder: '50.2', step: '0.1', min: 20, max: 80 })}
        </div>
        <div style="margin-top:22px">
          <button class="btn btn--block" type="submit">创建档案</button>
        </div>
        <div class="onboard__foot">数据保存在你自己的 MySQL 里，不会上传到任何第三方。</div>
      </form>
    </div>`;

  const form = document.getElementById('onboard-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = formValues(form);
    if (!body.birth_date && !body.due_date) {
      toast('请至少填写预产期或出生日期', 'error');
      return;
    }
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const { baby } = await api.post('/babies', body);
      localStorage.setItem('bb_baby', String(baby.id));
      await boot();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

/* ── 主框架 ───────────────────────────────────────────── */
function shellHtml() {
  return `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand__mark">${icon('baby', 'icon-lg')}</div>
          <div>
            <div class="brand__name">宝宝簿</div>
            <div class="brand__sub">BabyBook</div>
          </div>
        </div>
        <div class="baby-switch">
          <label>当前宝宝</label>
          <select id="baby-select"></select>
        </div>
        <nav class="nav">
          ${visibleNav().map(navLink).join('')}
        </nav>
        <div class="sidebar__foot">
          <div class="user-line"><span class="dot"></span><span>${esc(state.user.displayName || state.user.username)}</span></div>
          <button class="logout-btn" id="logout-btn">${icon('logout', 'icon-sm')} 退出登录</button>
        </div>
      </aside>
      <main class="main">
        <header class="mobile-top" id="mobile-top"></header>
        <div class="container" id="view"></div>
      </main>
      <nav class="tabbar">
        ${visibleNav().map(navLink).join('')}
      </nav>
    </div>`;

  // mobile-top 只渲染骨架，内容随后填充
}

function navLink(n) {
  return `<a href="${n.hash}" data-key="${n.key}">${icon(n.icon)}<span>${n.label}</span></a>`;
}

/** 重新渲染侧栏和底栏的导航项（切宝宝、改设置后调用） */
function renderNav() {
  const html = visibleNav().map(navLink).join('');
  document.querySelectorAll('.nav, .tabbar').forEach((box) => { box.innerHTML = html; });
  markActive();
}

function markActive() {
  document.querySelectorAll('.nav a, .tabbar a').forEach((a) => {
    a.classList.toggle('active', a.dataset.key === state.route);
  });
}

function updateShellMeta() {
  const { babies, baby } = state;
  const select = document.getElementById('baby-select');
  if (select) {
    select.innerHTML = babies.map((b) => (
      `<option value="${b.id}" ${baby && b.id === baby.id ? 'selected' : ''}>${esc(b.nickname || b.name)}${b.isBorn ? '' : '（孕期中）'}</option>`
    )).join('');
  }
  renderNav();
  const top = document.getElementById('mobile-top');
  if (top && baby) {
    top.innerHTML = `
      ${avatar(baby, 'avatar--sm')}
      <div class="grow">
        <b>${esc(baby.nickname || baby.name)}</b>
        <span>${baby.isBorn ? esc(baby.ageText) : `孕 ${esc(baby.gestLabel || '—')}`}</span>
      </div>
      <button class="icon-btn" id="mobile-switch" aria-label="切换宝宝">${icon('chevron')}</button>`;
    top.querySelector('#mobile-switch').addEventListener('click', () => {
      if (state.babies.length < 2) return go('#/settings');
      const ids = state.babies.map((b) => b.id);
      const next = ids[(ids.indexOf(state.baby.id) + 1) % ids.length];
      selectBaby(next);
    });
  }
}

function selectBaby(id) {
  const baby = state.babies.find((b) => b.id === Number(id));
  if (!baby) return;
  state.baby = baby;
  localStorage.setItem('bb_baby', String(baby.id));
  updateShellMeta();
  renderRoute();
}

async function loadBabies() {
  const { babies } = await api.get('/babies');
  state.babies = babies || [];
  const saved = Number(localStorage.getItem('bb_baby'));
  state.baby = state.babies.find((b) => b.id === saved) || state.babies[0] || null;
  if (state.baby) localStorage.setItem('bb_baby', String(state.baby.id));
}

function shell() {
  app.innerHTML = shellHtml();
  updateShellMeta();
  document.getElementById('baby-select').addEventListener('change', (e) => selectBaby(e.target.value));
  document.getElementById('logout-btn').addEventListener('click', async () => {
    await api.post('/auth/logout').catch(() => {});
    state.user = null;
    renderLogin();
  });
}

async function renderRoute() {
  state.route = currentRoute();
  // 当前页被用户关掉时，别让人卡在一个进不去的页面上
  if (VIEWS[state.route] && !visibleNav().some((n) => n.key === state.route)) {
    state.route = 'overview';
    location.replace('#/');
  }
  markActive();
  const view = document.getElementById('view');
  if (!view) return;
  view.innerHTML = `<div class="card" style="padding:40px;text-align:center;color:var(--muted)">加载中…</div>`;
  try {
    const node = await VIEWS[state.route]({
      baby: state.baby,
      babies: state.babies,
      user: state.user,
      go,
      query: routeQuery(),
      // 设置页用来画导航开关
      navItems: () => navSettings(),
      setNavVisible: (key, visible) => {
        setNavOverride(key, visible);
        renderNav();
      },
      resetNav: () => {
        localStorage.removeItem(NAV_STORE);
        renderNav();
      },
      reload: async () => {
        await loadBabies();
        updateShellMeta();
        await renderRoute();
      },
    });
    view.replaceChildren(node);
    window.scrollTo({ top: 0 });
  } catch (err) {
    view.innerHTML = `<div class="card"><div class="empty">
      <div class="empty__icon">${icon('alert', 'icon-lg')}</div>
      <h3>页面没加载出来</h3><p>${esc(err.message)}</p>
      <button class="btn btn--soft" id="retry-btn">重试</button></div></div>`;
    const retry = document.getElementById('retry-btn');
    if (retry) retry.addEventListener('click', renderRoute);
  }
}

async function boot() {
  try {
    const { user } = await api.get('/auth/me');
    state.user = user;
  } catch {
    renderLogin();
    return;
  }
  try {
    await loadBabies();
  } catch (err) {
    toast(err.message, 'error');
    renderLogin();
    return;
  }
  if (!state.babies.length) {
    renderOnboarding();
    return;
  }
  shell();
  renderRoute();
}

window.addEventListener('hashchange', () => {
  if (state.user && state.babies.length) renderRoute();
});
window.addEventListener('auth:expired', () => {
  if (state.user) renderLogin();
});

boot();
