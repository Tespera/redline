// 隔离环境里的中转：核心批注层跑在页面环境（要读 React/Vue 的开发期信息），拿不到扩展接口；
// 数据读写、截图、导出都经这里转给后台，后台数据一变就把最新状态推给核心层。
// 协议（都走 window.postMessage，带 __redline 标记）：
//   核心层 → 这里 { __redline: 'req', id, type, payload }；回 { __redline: 'res', id, ok, result|error }
//   这里 → 核心层 { __redline: 'cmd', cmd, ... }（state / toggle-panel / focus / bridge-ready）
//   核心层 → 这里 { __redline: 'evt', reqId, ... }（对 focus 的回复）
(() => {
  if (window.__redlineBridge) return;
  window.__redlineBridge = true;
  const uiLang = chrome.i18n.getUILanguage();
  // 这里不加载文案：浏览器在同一页面里对扩展的同一个文件只注入一次，隔离层先用了，页面层就拿不到。
  // 自己产生的错误带代号（文案的键）交给核心层翻译；后台转来的错误已经是界面语言。
  const coded = (code) => Object.assign(new Error(code), { code });

  const toCore = (data) => window.postMessage({ __redline: 'cmd', ...data }, '*');
  const send = (msg) => new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (!res?.ok) return reject(res?.error ? new Error(res.error) : coded('noResponse'));
      resolve(res.result);
    });
  });

  // ── 状态同步 ──
  let windowId = null;
  const state = { round: null, ui: null, host: null, settings: null };
  const push = () => {
    if (!state.round) return;
    const sideOpen = !!state.ui?.sideWindows?.includes(windowId);
    // 页面环境拿不到 chrome.i18n，浏览器界面语言随状态一起带过去
    toCore({ cmd: 'state', round: state.round, sideOpen, host: state.host, settings: state.settings, uiLang });
  };
  send({ type: 'redline:hello' }).then((h) => {
    windowId = h.windowId;
    Object.assign(state, { round: h.round, ui: h.ui, host: h.host, settings: h.settings });
    push();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let hit = false;
    for (const k of ['round', 'ui', 'host', 'settings']) {
      if (changes[k]) { state[k] = changes[k].newValue || null; hit = true; }
    }
    if (hit) push();
  });

  // ── 截图：截可视区域，按元素位置裁出带边距的局部图并描框；另出一张缩略图给侧边栏 ──
  async function shot({ id, rect }) {
    const pad = state.settings?.shotPadding ?? 48;
    const type = state.settings?.shotFormat === 'png' ? 'image/png' : 'image/webp';
    const full = await send({ type: 'redline:capture' });
    const bitmap = await createImageBitmap(await (await fetch(full)).blob());
    const scale = bitmap.width / window.innerWidth;
    const x0 = Math.max(0, rect.x - pad), y0 = Math.max(0, rect.y - pad);
    const x1 = Math.min(window.innerWidth, rect.x + rect.width + pad);
    const y1 = Math.min(window.innerHeight, rect.y + rect.height + pad);
    if (x1 <= x0 || y1 <= y0) throw coded('shotOffscreen');
    const w = Math.round((x1 - x0) * scale), h = Math.round((y1 - y0) * scale);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, Math.round(x0 * scale), Math.round(y0 * scale), w, h, 0, 0, w, h);
    ctx.strokeStyle = '#ff4b26';
    ctx.lineWidth = 2 * scale;
    ctx.strokeRect((rect.x - x0) * scale, (rect.y - y0) * scale, rect.width * scale, rect.height * scale);
    const tw = Math.min(w, 560), th = Math.round((h * tw) / w);
    const small = new OffscreenCanvas(tw, th);
    small.getContext('2d').drawImage(canvas, 0, 0, tw, th);
    const [dataUrl, thumb] = await Promise.all([
      // WebP 质量 0.9：界面截图里的小字与 PNG 肉眼无差别，体积约为 PNG 的 1/3 到 1/5。
      toDataUrl(await canvas.convertToBlob({ type, quality: 0.9 })),
      toDataUrl(await small.convertToBlob({ type: 'image/jpeg', quality: 0.82 })),
    ]);
    // 拍完就返回，让页面把批注层显示回来；落盘由后台完成，结果直接写进这一处。
    send({ type: 'redline:save-shot', id, dataUrl, thumb, width: w, height: h }).catch(() => {});
    return { width: w, height: h };
  }
  const toDataUrl = (blob) => new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.readAsDataURL(blob);
  });

  const handlers = {
    shot,
    addItem: (p) => send({ type: 'redline:add-item', item: p.item }),
    patchItem: (p) => send({ type: 'redline:patch-item', id: p.id, patch: p.patch }),
    removeItem: (p) => send({ type: 'redline:remove-item', id: p.id }),
    newRound: () => send({ type: 'redline:new-round' }),
    export: () => send({ type: 'redline:export' }),
    focusItem: (p) => send({ type: 'redline:focus-item', id: p.id }),
    openSide: () => send({ type: 'redline:open-side' }),
    openSettings: (p) => send({ type: 'redline:open-settings', section: p.section }),
  };

  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object') return;
    const d = e.data;
    if (d.__redline === 'cmd' && d.cmd === 'bridge-ping') { toCore({ cmd: 'bridge-ready' }); push(); return; }
    if (d.__redline === 'evt' && waiting.has(d.reqId)) { waiting.get(d.reqId)(d); waiting.delete(d.reqId); return; }
    if (d.__redline !== 'req') return;
    const { id, type, payload = {} } = d;
    const reply = (data) => window.postMessage({ __redline: 'res', id, ...data }, '*');
    const handler = handlers[type];
    if (!handler) return reply({ ok: false, error: 'Unknown request: ' + type });
    try {
      reply({ ok: true, result: await handler(payload) });
    } catch (err) {
      reply({ ok: false, error: String(err?.message || err), code: err?.code });
    }
  });

  // ── 后台 → 页面 ──
  const waiting = new Map();
  let evtSeq = 0;
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type === 'redline:ping') { reply(!!window.__redlineCoreReady); return false; }
    if (msg?.type === 'redline:toggle-panel') { toCore({ cmd: 'toggle-panel' }); return false; }
    if (msg?.type === 'redline:focus') {
      if (!window.__redlineCoreReady) return false; // 核心层还没就绪，后台会重试
      const reqId = ++evtSeq;
      waiting.set(reqId, (d) => reply({ found: d.found, reason: d.reason }));
      toCore({ cmd: 'focus', id: msg.id, reqId });
      return true;
    }
    return false;
  });

  // 核心层就绪后会在页面里设这个标记；隔离环境看不到页面的全局变量，所以由核心层用消息告诉这里。
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data?.__redline === 'evt' && e.data.kind === 'core-ready') window.__redlineCoreReady = true;
  });
  toCore({ cmd: 'bridge-ready' });
})();
