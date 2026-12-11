// 侧边栏：一轮批注的另一个视图（浮窗是默认视图）。数据在后台，这里只读 storage 和发消息。
// 比浮窗多的：缩略图、点一条跳回所在标签页、改措辞、拖动排序、复制前预览、以往各轮。
const { build, fmtSource, pages, withDefaults } = globalThis.__redlineSheet;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const send = (msg) => new Promise((resolve, reject) => {
  chrome.runtime.sendMessage(msg, (res) => {
    if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
    if (!res?.ok) return reject(new Error(res?.error || '扩展无响应'));
    resolve(res.result);
  });
});

let round = { items: [] };
let host = null;
let settings = withDefaults(null);
const thumbs = {};
let view = 'round';
let editing = null; // 正在改措辞的那一处
let confirmClear = false;
let detail = null; // 正在看的历史轮次

let toastTimer;
const TOAST_ICON = {
  ok: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>',
  error: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>',
};
// tone：ok = 成功、error = 失败；不传就是普通提示，不带图标
function toast(msg, { ms = 2600, tone = '' } = {}) {
  const t = $('.toast');
  t.dataset.tone = tone;
  $('i', t).innerHTML = TOAST_ICON[tone] || '';
  $('span', t).textContent = msg;
  t.hidden = false;
  t.classList.remove('out');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('out');
    toastTimer = setTimeout(() => { t.hidden = true; }, 160);
  }, ms);
}

// ───────────────────────── 视图切换 ─────────────────────────
function show(v) {
  view = v;
  for (const s of $$('.view')) s.hidden = s.dataset.view !== v;
  for (const r of $$('footer .row')) r.hidden = r.dataset.for !== v;
  for (const t of $$('.tab')) t.classList.toggle('on', t.dataset.tab === (v === 'round-detail' ? 'history' : v === 'preview' ? 'round' : v));
  $('.gear').classList.toggle('on', v === 'settings');
  $('.mode').hidden = v === 'settings';
  document.body.dataset.current = v; // 设置里已有本地助手的状态卡片，顶部提示条不再重复
  if (v === 'history') loadHistory();
  if (v === 'preview') $('[data-view=preview] .md').textContent = sheetText();
}
for (const t of $$('.tab')) t.onclick = () => show(t.dataset.tab);
for (const b of $$('.back')) b.onclick = () => show(view === 'round-detail' ? 'history' : 'round');

// ───────────────────────── 本轮 ─────────────────────────
const archived = () => !!round.exportedAt && round.updatedAt <= round.exportedAt;
const sheetText = () => (round.items.length
  ? build(round.items, { shotNote: host?.ok ? null : '未安装 Redline 本地助手，装好后可附带截图', settings, timeZone: host?.systemTz || undefined })
  : '');

function render() {
  const items = round.items;
  $('.count').textContent = items.length ? String(items.length) : '';
  $('[data-view=round] .empty').hidden = items.length > 0;
  for (const b of $$('.copy')) b.disabled = !items.length;
  $('.preview').disabled = !items.length;
  const clear = $('.clear');
  clear.hidden = !items.length;
  if (!confirmClear) clear.textContent = archived() ? '开始新一轮' : '清空';

  const tip = $('.hostTip');
  tip.hidden = !host || host.ok;
  if (host && !host.ok) {
    tip.textContent = host.reason === 'missing'
      ? '截图暂时附不上：需要先安装 Redline 本地助手。'
      : '本地助手出了问题，截图暂时附不上：' + (host.message || '');
    const a = document.createElement('a');
    a.textContent = '查看安装方法';
    a.onclick = () => openSettings('storage');
    tip.append(a);
  }

  if (editing) return; // 正在输入时不重画，免得光标丢失
  const list = $('.list');
  list.textContent = '';
  for (const g of pages(items)) {
    const group = document.createElement('div');
    group.className = 'group';
    const head = document.createElement('div');
    head.className = 'ghead';
    const u = new URL(g.url);
    head.innerHTML = '<b></b><span></span>';
    $('b', head).textContent = g.title || u.host;
    $('span', head).textContent = u.host + u.pathname + u.search + u.hash;
    group.append(head);
    for (const it of g.items) group.append(row(it, items.indexOf(it) + 1));
    list.append(group);
  }
}

function row(it, n) {
  const el = document.createElement('div');
  el.className = 'item';
  el.dataset.id = it.id;
  el.dataset.url = it.page.url;
  el.draggable = true;
  el.innerHTML = `<div class="no"></div>
    <div class="txt"><div class="note"></div>
      <div class="meta"><span class="where"></span><span class="acts">
        <button class="edit" title="修改这条意见"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg></button>
        <button class="del" title="删除这一处"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg></button>
      </span></div>
    </div>
    <div class="thumb"></div>`;
  $('.no', el).textContent = n;
  $('.note', el).textContent = it.note;
  $('.where', el).textContent = fmtSource(it.source) || it.target.tag;
  if (thumbs[it.id]) {
    const t = $('.thumb', el);
    t.style.backgroundImage = `url("${thumbs[it.id]}")`;
    // 截图以元素为中心；特别宽的元素（整行标题、通栏）居中只能看到空白，改为从左边看起。
    if (it.shot?.width / it.shot?.height > 2.6) t.style.backgroundPosition = 'left center';
  }
  else $('.thumb', el).hidden = true;
  if (it.shot?.error && host?.ok) {
    const w = document.createElement('div');
    w.className = 'warn';
    w.textContent = '这张截图没保存下来：' + it.shot.error;
    $('.txt', el).append(w);
  }
  el.onclick = (e) => {
    if (e.target.closest('.acts, textarea')) return;
    jump(it.id);
  };
  $('.edit', el).onclick = () => startEdit(el, it);
  $('.del', el).onclick = () => send({ type: 'redline:remove-item', id: it.id }).catch((err) => toast('删除失败：' + err.message, { tone: 'error' }));
  dragAndDrop(el);
  return el;
}

async function jump(id) {
  const r = await send({ type: 'redline:focus-item', id }).catch((err) => ({ found: false, reason: err.message }));
  if (!r.found) toast(r.reason || '没找到这一处', { ms: 3200, tone: 'error' });
}

function startEdit(el, it) {
  if (editing) return;
  editing = it.id;
  const note = $('.note', el);
  const ta = document.createElement('textarea');
  ta.value = it.note;
  note.replaceWith(ta);
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  const done = async (save) => {
    if (editing !== it.id) return;
    editing = null;
    const v = ta.value.trim();
    if (save && v && v !== it.note) await send({ type: 'redline:patch-item', id: it.id, patch: { note: v } }).catch((err) => toast('保存失败：' + err.message, { tone: 'error' }));
    render();
  };
  ta.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); done(true); }
    if (e.key === 'Escape') { e.preventDefault(); done(false); }
  };
  ta.onblur = () => done(true);
}

// 拖动排序：只在同一页面的批注之间调整（修改意见按页面分组，跨页面拖动没有意义）。
let dragId = null;
function dragAndDrop(el) {
  el.addEventListener('dragstart', (e) => {
    dragId = el.dataset.id;
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  el.addEventListener('dragend', () => {
    dragId = null;
    el.classList.remove('dragging');
    for (const x of $$('.item')) x.classList.remove('drop-before', 'drop-after');
  });
  el.addEventListener('dragover', (e) => {
    const from = dragId && $(`.item[data-id="${dragId}"]`);
    if (!from || from === el || from.dataset.url !== el.dataset.url) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    el.classList.toggle('drop-after', after);
    el.classList.toggle('drop-before', !after);
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    const after = el.classList.contains('drop-after');
    el.classList.remove('drop-before', 'drop-after');
    const ids = round.items.map((x) => x.id).filter((x) => x !== dragId);
    if (!dragId || !ids.includes(el.dataset.id)) return;
    ids.splice(ids.indexOf(el.dataset.id) + (after ? 1 : 0), 0, dragId);
    send({ type: 'redline:reorder', ids }).catch((err) => toast('排序失败：' + err.message, { tone: 'error' }));
  });
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg, { tone: 'ok' });
  } catch {
    toast('没能写入剪贴板，请打开预览手动复制', { tone: 'error' });
  }
}

for (const b of $$('.copy')) {
  b.onclick = async () => {
    b.disabled = true;
    try {
      const { text, count } = await send({ type: 'redline:export' });
      window.__redlineLastSheet = text;
      await copyText(text, `已复制 ${count} 处修改意见，粘贴给 AI 即可`);
    } catch (err) {
      toast('没能生成修改意见：' + err.message, { ms: 4000, tone: 'error' });
    } finally {
      b.disabled = !round.items.length;
    }
  };
}
$('.preview').onclick = () => show('preview');
$('.clear').onclick = () => {
  if (!archived() && !confirmClear) {
    confirmClear = true;
    $('.clear').textContent = '再点一次清空';
    setTimeout(() => { confirmClear = false; render(); }, 2500);
    return;
  }
  confirmClear = false;
  send({ type: 'redline:new-round' }).catch((err) => toast('操作失败：' + err.message, { tone: 'error' }));
};
// 只关掉侧边栏、回到页面浮窗；默认面板仍以设置为准
$('.to-float').onclick = () => window.close();

// ───────────────────────── 历史轮次 ─────────────────────────
const fmtWhen = (id) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})/.exec(id);
  if (!m) return id;
  const today = new Date();
  const sameYear = +m[1] === today.getFullYear();
  return `${sameYear ? '' : m[1] + '年'}${+m[2]}月${+m[3]}日 ${m[4]}:${m[5]}`;
};
const hostOf = (s) => { try { const u = new URL(s.split(' — ').pop()); return u.host + u.pathname; } catch { return s; } };

async function loadHistory() {
  const box = $('.rounds');
  const empty = $('[data-view=history] .empty');
  const clearBtn = $('.clear-history');
  box.textContent = '';
  empty.hidden = true;
  clearBtn.hidden = true;
  let rounds;
  try {
    rounds = await send({ type: 'redline:rounds' });
  } catch (err) {
    empty.hidden = false;
    empty.textContent = host?.reason === 'missing' ? '以往各轮保存在你的电脑上，需要先安装 Redline 本地助手（见上方提示）。' : '没能读取以往各轮：' + err.message;
    return;
  }
  if (!rounds.length) {
    empty.hidden = false;
    empty.textContent = `还没有记录。每次「复制给 AI」都会保存一份，保留 ${host?.roundDays || 90} 天。`;
    return;
  }
  // 本轮的记录不在清空范围内，只剩本轮时不显示按钮
  clearBtn.hidden = !rounds.some((r) => r.id !== round.id);
  for (const r of rounds) {
    const el = document.createElement('div');
    el.className = 'round-row';
    el.innerHTML = '<div class="top"><span class="when"></span><span class="n"></span></div><div class="first"></div><div class="pages"></div>';
    $('.when', el).textContent = fmtWhen(r.id) + (r.id === round.id ? ' · 本轮' : '');
    $('.n', el).textContent = r.count != null ? `${r.count} 处` : '';
    $('.first', el).textContent = r.first;
    $('.pages', el).textContent = [...new Set(r.pages.map(hostOf))].join('、');
    el.onclick = () => openRound(r.id);
    box.append(el);
  }
}

// 删的是本机文件、找不回来，所以和「清空」本轮一样要连点两次
let confirmClearHistory = false;
$('.clear-history').onclick = async () => {
  const b = $('.clear-history');
  if (!confirmClearHistory) {
    confirmClearHistory = true;
    b.textContent = '再点一次清空';
    setTimeout(() => { confirmClearHistory = false; b.textContent = '清空历史'; }, 2500);
    return;
  }
  confirmClearHistory = false;
  b.textContent = '清空历史';
  try {
    const r = await send({ type: 'redline:clear-history' });
    toast(`已清空 ${r.rounds} 轮历史${r.shots ? `和 ${r.shots} 张截图` : ''}`, { tone: 'ok' });
  } catch (err) {
    toast('没能清空：' + err.message, { ms: 4000, tone: 'error' });
  }
  loadHistory();
};

async function openRound(id) {
  try {
    detail = await send({ type: 'redline:read-round', id });
  } catch (err) {
    toast('读取失败：' + err.message, { tone: 'error' });
    return;
  }
  $('.rtitle').textContent = fmtWhen(id);
  const line = $('.note-line');
  line.textContent = detail.missing
    ? `${detail.shots} 张截图中有 ${detail.missing} 张已超过保留期被清理（截图保留 ${host?.shotDays || 7} 天），对应的截图路径会打不开。`
    : `保存在 ${detail.path}`;
  $('[data-view=round-detail] .md').textContent = detail.markdown;
  show('round-detail');
}
$('.copy-history').onclick = () => detail && copyText(detail.markdown, '已复制这一轮的修改意见');

// ───────────────────────── 数据 ─────────────────────────
async function load() {
  const all = await chrome.storage.local.get(null);
  round = all.round || { items: [] };
  host = all.host || null;
  settings = withDefaults(all.settings);
  applyTheme();
  for (const [k, v] of Object.entries(all)) if (k.startsWith('thumb:')) thumbs[k.slice(6)] = v;
  render();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const [k, c] of Object.entries(changes)) {
    if (k === 'round') round = c.newValue || { items: [] };
    else if (k === 'host') host = c.newValue || null;
    else if (k === 'settings') { settings = withDefaults(c.newValue); applyTheme(); }
    else if (k.startsWith('thumb:')) { if (c.newValue) thumbs[k.slice(6)] = c.newValue; else delete thumbs[k.slice(6)]; }
  }
  render();
  if (view === 'preview') $('[data-view=preview] .md').textContent = sheetText();
});

// 从扩展菜单的「选项」打开时是一个普通标签页，只显示设置，也不算「开着侧边栏」。
const STANDALONE = new URLSearchParams(location.search).get('page') === 'settings';

(async () => {
  await load();
  if (STANDALONE) {
    document.body.classList.add('standalone');
    document.title = 'Redline 设置';
    show('settings');
    return;
  }
  const win = await chrome.windows.getCurrent();
  myWindow = win.id;
  takeRequest((await chrome.storage.local.get('panelRequest')).panelRequest);
  // 长连接让后台知道这个窗口开着侧边栏（页面上的浮窗随之让位），关闭时自动断开。
  chrome.runtime.connect({ name: 'sidepanel:' + win.id });
  send({ type: 'redline:ensure-injected', windowId: win.id }).catch(() => {});
  send({ type: 'redline:host-status' }).catch(() => {});
})();

// ───────────────────────── 外观与设置入口 ─────────────────────────
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = settings.theme === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : settings.theme;
  document.documentElement.dataset.theme = t;
}
darkQuery.addEventListener('change', applyTheme);
$('.gear').onclick = () => (view === 'settings' ? show('round') : openSettings());
function openSettings(section) {
  show('settings');
  const el = section && document.getElementById('set-' + section);
  if (el) el.scrollIntoView({ block: 'start' });
  else $('main').scrollTop = 0;
}
// 浮窗提示里的「查看安装方法」会打开侧边栏并留下这条请求，侧边栏据此直接显示设置。
function takeRequest(req) {
  if (req && Date.now() - req.at < 10000 && req.windowId === myWindow) {
    openSettings(req.section);
    chrome.storage.local.remove('panelRequest');
  }
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.panelRequest?.newValue) takeRequest(changes.panelRequest.newValue);
});

let myWindow = null;

// 给自动化测试用
window.__redlinePanel = { render, show, jump };
