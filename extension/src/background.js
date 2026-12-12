// 扩展后台：一轮批注的唯一持有者，以及截图、本地助手、侧边栏、跨标签页跳转、设置。
//
// 数据都在 chrome.storage.local（浏览器重启后还在、所有标签页共享）：
//   round        当前这一轮 { id, startedAt, updatedAt, exportedAt, items: [...] }
//   thumb:<id>   每处的缩略图（侧边栏显示用），单独存，免得每次改批注都搬动图片
//   ui           { preferred: 'float' | 'side', preferredByUser, sideWindows: [windowId] }
//   host         本地助手（原生消息组件）的状态 { ok, reason, root, systemTz, ... }
//   settings     用户设置，默认值见 sheet.js 的 DEFAULT_SETTINGS
// 页面上的浮窗和侧边栏只是两个视图：读这里的数据，改动都发消息到这里，由这里串行写入。
importScripts('locales/en.js', 'locales/zh-CN.js', 'i18n.js', 'sheet.js');
const { build, summary, roundId, groupByPage, withDefaults } = globalThis.__redlineSheet;
const I18N = globalThis.__redlineI18n;
const { t } = I18N;

// 注入页面的脚本，与 manifest 的 content_scripts 保持一致。文案只给页面层：浏览器在同一页面里对扩展的同一个文件
// 只注入一次（不分隔离层和页面层），两边都列上的话页面层会拿不到。
const BRIDGE_FILES = ['src/bridge.js'];
const CORE_FILES = ['src/locales/en.js', 'src/locales/zh-CN.js', 'src/i18n.js', 'src/sheet.js', 'src/core.js'];

// 本地助手低于这个版本时提示更新：0.3.0 起保存每轮时会一并存下摘要，历史列表不再依赖修改意见的语言。
const MIN_HOST = '0.3.0';
const older = (a, b) => {
  const pa = String(a || '0').split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== pb[i]) return (pa[i] || 0) < pb[i];
  return false;
};

// 测试会改 hostName 来模拟「本地助手没装」。
const config = (globalThis.redline = { hostName: 'com.redline.host' });

const emptyRound = () => ({ id: null, startedAt: null, updatedAt: null, exportedAt: null, items: [] });

// ───────────────────────── 串行写入 ─────────────────────────
let chain = Promise.resolve();
const serial = (fn) => (chain = chain.then(fn, fn));

async function getRound() {
  const { round } = await chrome.storage.local.get('round');
  return round || emptyRound();
}
async function putRound(round) {
  round.items = groupByPage(round.items);
  round.updatedAt = Date.now();
  await chrome.storage.local.set({ round });
  return round;
}
const mutate = (fn) => serial(async () => {
  const round = await getRound();
  const out = await fn(round);
  return out === false ? round : putRound(round);
});

async function getUi() {
  const { ui } = await chrome.storage.local.get('ui');
  return { preferred: 'float', sideWindows: [], ...ui };
}
const setUi = (patch) => serial(async () => {
  const ui = { ...(await getUi()), ...patch };
  await chrome.storage.local.set({ ui });
  await applyActionBehavior(ui);
  return ui;
});
// 偏好侧边栏时，点扩展图标直接打开侧边栏；否则点图标开关页面上的浮窗。
async function applyActionBehavior(ui) {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: ui.preferred === 'side' }).catch(() => {});
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return withDefaults(settings);
}
// 后台发出的提示和生成的修改意见都按设置里的语言；工具栏图标的悬停说明也跟着换。
function applyLang(settings) {
  I18N.use(withDefaults(settings).language, chrome.i18n.getUILanguage());
  chrome.action.setTitle({ title: t('actionTitle') }).catch(() => {});
}
const langReady = chrome.storage.local.get('settings').then(({ settings }) => applyLang(settings));
// 时间按 macOS 系统时区（由本地助手读出）。不直接用浏览器的默认时区：浏览器可能继承了别的进程设置的 TZ 环境变量。
async function timeZone() {
  const { host } = await chrome.storage.local.get('host');
  return host?.systemTz || undefined;
}

// ───────────────────────── 自动启用的网站 ─────────────────────────
// 本地页面由 manifest 固定注入；用户在设置里加的网站在这里动态注册。
const SITE_IDS = ['redline-sites-bridge', 'redline-sites-core'];
function sitePatterns(sites) {
  const out = [];
  for (const raw of sites) {
    let h = String(raw).trim().toLowerCase();
    if (!h) continue;
    h = h.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '');
    if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(h)) continue;
    out.push(`*://${h}/*`);
  }
  return [...new Set(out)];
}
async function syncSites() {
  const { sites } = await getSettings();
  await chrome.scripting.unregisterContentScripts({ ids: SITE_IDS }).catch(() => {});
  const matches = sitePatterns(sites);
  if (!matches.length) return;
  await chrome.scripting.registerContentScripts([
    { id: SITE_IDS[0], matches, js: BRIDGE_FILES, runAt: 'document_idle' },
    { id: SITE_IDS[1], matches, js: CORE_FILES, runAt: 'document_idle', world: 'MAIN' },
  ]);
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  applyLang(changes.settings.newValue);
  const a = withDefaults(changes.settings.oldValue).sites.join('\n');
  const b = withDefaults(changes.settings.newValue).sites.join('\n');
  if (a !== b) syncSites();
});

// ───────────────────────── 本地助手 ─────────────────────────
function hostCall(op, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendNativeMessage(config.hostName, { op, ...payload }, (res) => {
      const err = chrome.runtime.lastError;
      if (err) {
        const missing = /not found|forbidden/i.test(err.message);
        const e = new Error(missing ? t('host.missing') : err.message);
        e.missing = missing;
        return reject(e);
      }
      if (!res?.ok) {
        // 0.3.0 起本地助手的错误带代号，按当前语言显示；早先的版本只有中文说明，原样显示
        const e = new Error(res?.code ? t('host.code.' + res.code, {}, res.error) : res?.error || t('host.noReply'));
        e.code = res?.code;
        return reject(e);
      }
      resolve(res);
    });
  });
}
async function checkHost() {
  let host;
  try {
    const r = await hostCall('hello');
    host = { ok: true, version: r.version, outdated: older(r.version, MIN_HOST), root: r.root, systemTz: r.system_tz || null, shotDays: r.shot_days, roundDays: r.round_days };
  } catch (e) {
    host = { ok: false, reason: e.missing ? 'missing' : 'error', message: e.message };
  }
  host.checkedAt = Date.now();
  await chrome.storage.local.set({ host });
  return host;
}
// 调用失败时顺带刷新状态，视图上的提示跟着变。
async function hostTry(op, payload) {
  try {
    const res = await hostCall(op, payload);
    const { host } = await chrome.storage.local.get('host');
    if (!host?.ok) checkHost();
    return res;
  } catch (e) {
    checkHost();
    throw e;
  }
}
const deleteShots = (paths) => (paths.length ? hostTry('delete_shots', { paths }).catch(() => {}) : null);

// ───────────────────────── 注入 ─────────────────────────
// 本地页面由 manifest 自动注入；其他网站在用户点图标或打开侧边栏时才注入当前页。
async function ensureInjected(tabId) {
  const alive = await chrome.tabs.sendMessage(tabId, { type: 'redline:ping' }).catch(() => false);
  if (alive) return true;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: BRIDGE_FILES });
    await chrome.scripting.executeScript({ target: { tabId }, files: CORE_FILES, world: 'MAIN' });
    return true;
  } catch {
    return false; // chrome:// 等页面不允许注入
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  if (await ensureInjected(tab.id)) chrome.tabs.sendMessage(tab.id, { type: 'redline:toggle-panel' }).catch(() => {});
});

// 侧边栏开着时，切到哪个标签页就在哪个页面启用，省得每页再点一次图标。
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  const ui = await getUi();
  if (ui.sideWindows.includes(windowId)) ensureInjected(tabId);
});

// 侧边栏打开时连一个长连接，关闭（含点侧边栏自带的关闭按钮）时断开，据此知道哪些窗口开着侧边栏。
chrome.runtime.onConnect.addListener((port) => {
  const m = /^sidepanel:(\d+)$/.exec(port.name);
  if (!m) return;
  const windowId = +m[1];
  getUi().then((ui) => setUi({ sideWindows: [...new Set([...ui.sideWindows, windowId])] }));
  port.onDisconnect.addListener(() => {
    getUi().then((ui) => setUi({ sideWindows: ui.sideWindows.filter((w) => w !== windowId) }));
  });
});

async function init() {
  const ui = await getUi();
  // 默认面板只在设置里改。早先打开侧边栏会顺带把默认改成侧边栏，没在设置里选过的一律恢复为浮窗。
  const patch = {};
  if (ui.preferred === 'side' && !ui.preferredByUser) patch.preferred = 'float';
  // 浏览器重启后侧边栏都是关的，残留的窗口记录要清掉。
  if (ui.sideWindows.length) patch.sideWindows = [];
  if (Object.keys(patch).length) await setUi(patch);
  else await applyActionBehavior(ui);
  await checkHost();
  await syncSites();
}
chrome.runtime.onStartup.addListener(init);
chrome.runtime.onInstalled.addListener(init);

// ───────────────────────── 跳转 ─────────────────────────
// 切到批注所在的标签页（没有就新开），滚到元素并闪一下。
async function focusItem(id) {
  const round = await getRound();
  const it = round.items.find((x) => x.id === id);
  if (!it) return { found: false, reason: t('itemDeleted') };
  const tabs = await chrome.tabs.query({});
  let tab = tabs.find((t) => t.id === it.page.tabId && t.url === it.page.url) || tabs.find((t) => t.url === it.page.url);
  if (!tab) tab = await chrome.tabs.create({ url: it.page.url, active: true });
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  await waitComplete(tab.id);
  await ensureInjected(tab.id);
  for (let i = 0; i < 20; i++) {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'redline:focus', id }).catch(() => null);
    if (res) return res;
    await sleep(150); // 新开的页面里批注层可能还没就绪
  }
  return { found: false, reason: t('pageNoResponse') };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitComplete(tabId) {
  for (let i = 0; i < 100; i++) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t || t.status === 'complete') return;
    await sleep(100);
  }
}

// ───────────────────────── 导出 ─────────────────────────
async function exportRound() {
  return serial(async () => {
    const round = await getRound();
    if (!round.items.length) throw new Error(t('roundEmpty'));
    const { host } = await chrome.storage.local.get('host');
    const settings = await getSettings();
    applyLang(settings);
    const shotNote = host?.ok ? null : t('shotNoteMissing');
    const text = build(round.items, { shotNote, settings, timeZone: await timeZone() });
    let path = null;
    if (host?.ok) {
      try { path = (await hostTry('save_round', { id: round.id, markdown: text, meta: summary(round.items) })).path; } catch {}
    }
    for (const it of round.items) it.exported = true;
    round.updatedAt = round.exportedAt = Date.now(); // 导出本身不算「导出后又改过」
    await chrome.storage.local.set({ round });
    return { text, path, count: round.items.length };
  });
}

// 浏览器限制每秒最多截屏 2 次，连续标几处时会超限报错，所以排队并保持间隔。
let captureChain = Promise.resolve();
let lastCapture = 0;
function capture(windowId) {
  const run = async () => {
    const wait = lastCapture + 520 - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    } finally {
      lastCapture = Date.now();
    }
  };
  const p = captureChain.then(run, run);
  captureChain = p.catch(() => {});
  return p;
}

// ───────────────────────── 消息 ─────────────────────────
const handlers = {
  'redline:hello': async (_m, sender) => {
    const { round, ui, host } = await chrome.storage.local.get(['round', 'ui', 'host']);
    return { tabId: sender.tab?.id, windowId: sender.tab?.windowId, round: round || emptyRound(), ui: { preferred: 'float', sideWindows: [], ...ui }, host: host || null, settings: await getSettings() };
  },
  'redline:add-item': async (m, sender) => {
    const tz = await timeZone();
    return mutate((round) => {
      if (!round.items.length) {
        Object.assign(round, { id: roundId(new Date(), tz), startedAt: Date.now(), exportedAt: null });
      }
      round.items.push({ ...m.item, page: { ...m.item.page, tabId: sender.tab?.id } });
    });
  },
  'redline:patch-item': (m) => mutate((round) => {
    const it = round.items.find((x) => x.id === m.id);
    if (!it) return false;
    Object.assign(it, m.patch);
  }),
  'redline:remove-item': async (m) => {
    let drop = [];
    const round = await mutate((r) => {
      const it = r.items.find((x) => x.id === m.id);
      if (!it) return false;
      r.items = r.items.filter((x) => x.id !== m.id);
      if (!it.exported && it.shot?.path) drop.push(it.shot.path); // 已进过修改意见的截图留着，历史轮次还要用
    });
    await chrome.storage.local.remove('thumb:' + m.id);
    deleteShots(drop);
    return round;
  },
  'redline:reorder': (m) => mutate((round) => {
    const pos = new Map(m.ids.map((id, i) => [id, i]));
    round.items.sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
  }),
  // 开始新一轮：已复制过的直接归档（修改意见已在 ~/.redline/rounds/）；没复制过的截图一并删掉。
  'redline:new-round': async () => {
    let old;
    const round = await serial(async () => {
      old = await getRound();
      const fresh = emptyRound();
      await chrome.storage.local.set({ round: fresh });
      return fresh;
    });
    await chrome.storage.local.remove(old.items.map((x) => 'thumb:' + x.id));
    deleteShots(old.items.filter((x) => !x.exported && x.shot?.path).map((x) => x.shot.path));
    return round;
  },
  'redline:export': () => exportRound(),
  'redline:capture': (_m, sender) => capture(sender.tab.windowId),
  // 截图一拍下就交给本地助手落盘，浏览器重启、隔几天再复制，路径都还有效。
  'redline:save-shot': async (m) => {
    if (m.thumb) await chrome.storage.local.set({ ['thumb:' + m.id]: m.thumb });
    let shot;
    try {
      const res = await hostTry('save_shot', { id: m.id, data: m.dataUrl, taken_at: Date.now() });
      shot = { path: res.path, width: m.width, height: m.height };
    } catch (e) {
      shot = { error: e.message, width: m.width, height: m.height };
    }
    await handlers['redline:patch-item']({ id: m.id, patch: { shot } });
    return shot;
  },
  'redline:focus-item': (m) => focusItem(m.id),
  'redline:set-preferred': (m) => setUi({ preferred: m.preferred, preferredByUser: true }),
  'redline:set-host-config': async (m) => {
    await hostTry('set_config', { shot_days: m.shotDays, round_days: m.roundDays });
    return checkHost();
  },
  'redline:ensure-injected': async (m) => {
    const [tab] = m.tabId ? [{ id: m.tabId }] : await chrome.tabs.query({ active: true, windowId: m.windowId });
    return tab ? ensureInjected(tab.id) : false;
  },
  'redline:host-status': () => checkHost(),
  'redline:rounds': () => hostTry('list_rounds', { limit: 60 }).then((r) => r.rounds),
  'redline:read-round': (m) => hostTry('read_round', { id: m.id }),
  'redline:clear-history': async () => {
    const { round } = await chrome.storage.local.get('round');
    try {
      return await hostTry('clear_rounds', { keep: [round?.id] });
    } catch (e) {
      // 0.2.0 的本地助手没有这个操作，提示更新而不是抛出看不懂的「未知操作」
      if (e.code === 'unknown_op' || /未知操作/.test(e.message)) throw new Error(t('host.outdated'));
      throw e;
    }
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // 从页面浮窗切到侧边栏：打开侧边栏必须发生在用户点击的那一下里，
  // 任何 await 之后都不再算用户操作，所以在这里同步调用，不走下面的异步处理。
  // 页面浮窗上的齿轮：打开侧边栏并让它直接显示设置；不改变「默认面板」的选择。
  if (msg?.type === 'redline:open-settings') {
    const windowId = sender.tab.windowId;
    chrome.sidePanel.open({ windowId }).then(
      () => chrome.storage.local.set({ panelRequest: { view: 'settings', section: msg.section || null, windowId, at: Date.now() } }).then(() => reply({ ok: true, result: true })),
      (err) => reply({ ok: false, error: String(err?.message || err) }),
    );
    return true;
  }
  if (msg?.type === 'redline:open-side') {
    // 只打开这一次，不改默认面板
    chrome.sidePanel.open({ windowId: sender.tab.windowId }).then(
      () => reply({ ok: true, result: true }),
      (err) => reply({ ok: false, error: String(err?.message || err) }),
    );
    return true;
  }
  const handler = handlers[msg?.type];
  if (!handler) return false;
  // 后台被唤醒后的第一条消息可能早于语言读出，先等它，提示才是对的语言
  langReady
    .then(() => handler(msg, sender))
    .then(
      (result) => reply({ ok: true, result }),
      (err) => reply({ ok: false, error: String(err?.message || err) }),
    );
  return true;
});
