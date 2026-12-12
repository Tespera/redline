// Redline 核心批注层：运行在页面环境，不依赖任何框架。
// 一轮批注的数据在扩展后台（跨标签页共享），这里只负责选元素、写批注、画标记和浮窗；
// 读写都经隔离环境里的 bridge.js 转发，后台数据一变，bridge 会把最新状态推过来。
//
// 交互：按住 ⌥ 悬停高亮，⌥+点击写批注；⌥↑ / ⌥↓ 在父子层级间调整；
// 每处一句话，可连续标多处（可跨标签页、跨路由），最后「复制给 AI」得到一份 Markdown。
(() => {
  if (window.__redline) return;
  const I18N = window.__redlineI18n;
  const { t } = I18N;
  I18N.use('auto', navigator.language); // 隔离层推来浏览器界面语言和设置之前，先按页面看到的语言显示
  const HINT_KEY = 'redline:hinted';
  const LOGO = '<svg width="16" height="16" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"> <defs><linearGradient id="redline-bg" x1="0" y1="0" x2="1" y2="1"> <stop offset="0" stop-color="#f05a3c"/><stop offset="1" stop-color="#cf2f1b"/></linearGradient></defs> <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#redline-bg)"/> <path d="M77.21 39.28 A33 33 0 1 0 91.01 57.98" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round"/> <circle cx="106.53" cy="42.33" r="11.5" fill="#fff"/> </svg>';
  const SIDE_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/></svg>';

  // ───────────────────────── 承载方通信 ─────────────────────────
  let bridgeReady = false;
  let reqSeq = 0;
  const pending = new Map();
  let readyWaiters = [];
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object') return;
    const d = e.data;
    if (d.__redline === 'res' && pending.has(d.id)) {
      const { resolve, reject } = pending.get(d.id);
      pending.delete(d.id);
      d.ok ? resolve(d.result) : reject(new Error(d.code ? t(d.code) : d.error));
    } else if (d.__redline === 'cmd') {
      if (d.cmd === 'bridge-ready' && !bridgeReady) {
        bridgeReady = true;
        readyWaiters.forEach((f) => f()); readyWaiters = [];
        window.postMessage({ __redline: 'evt', kind: 'core-ready' }, '*');
      }
      if (d.cmd === 'state') applyState(d);
      if (d.cmd === 'toggle-panel') togglePanel();
      if (d.cmd === 'focus') focusItem(d.id).then((r) => window.postMessage({ __redline: 'evt', reqId: d.reqId, ...r }, '*'));
    }
  });
  window.postMessage({ __redline: 'cmd', cmd: 'bridge-ping' }, '*');
  const whenReady = () => (bridgeReady ? Promise.resolve() : new Promise((r) => readyWaiters.push(r)));
  const call = async (type, payload = {}, timeout = 30000) => {
    await whenReady();
    return new Promise((resolve, reject) => {
      const id = ++reqSeq;
      pending.set(id, { resolve, reject });
      window.postMessage({ __redline: 'req', id, type, payload }, '*');
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error(t('timeout'))); }
      }, timeout);
    });
  };

  // ───────────────────────── 状态 ─────────────────────────
  // round 由后台推送，这里不自己改；本地只记界面状态。
  let round = null;
  let items = [];
  let host = null;      // 本地助手状态
  let sideOpen = false; // 本窗口开着侧边栏时，浮窗让位，只留页面上的标记
  let settings = window.__redlineSheet.withDefaults(null);
  const elOf = new Map(); // item.id → Element（刷新或重渲染后按选择器找回）
  let hoverBase = null, hoverDepth = 0, hoverEl = null;
  let pop = null; // { mode: 'new'|'edit', el, item?, trail: Element[] }
  let panelOpen = false;
  let confirmClear = false;
  let exporting = false;

  function applyState(s) {
    round = s.round;
    items = round.items || [];
    host = s.host;
    sideOpen = s.sideOpen;
    settings = window.__redlineSheet.withDefaults(s.settings);
    if (I18N.use(settings.language, s.uiLang)) localizeUi();
    applyTheme();
    for (const id of [...elOf.keys()]) if (!items.some((x) => x.id === id)) elOf.delete(id);
    if (pop?.mode === 'edit' && !items.some((x) => x.id === pop.item.id)) closePop();
    render();
  }
  const pagePath = () => location.pathname + location.search + location.hash;
  const here = (it) => it.page.url === location.href;

  // ───────────────────────── 元素描述 ─────────────────────────
  const NOISY_CLASS = /^(css-|sc-|emotion-|jsx-)|^[a-z]+-[a-z0-9]{5,}$|[_-][a-zA-Z0-9]{6,}$/;
  function cssPath(el) {
    const parts = [];
    for (let e = el, i = 0; e && e.nodeType === 1 && e !== document.body && e !== document.documentElement && i < 5; e = e.parentElement, i++) {
      let s = e.tagName.toLowerCase();
      if (e.id && !/\d{3,}/.test(e.id)) { parts.unshift(s + '#' + CSS.escape(e.id)); break; }
      const cls = [...e.classList].filter((c) => !NOISY_CLASS.test(c)).slice(0, 2);
      if (cls.length) s += '.' + cls.map((c) => CSS.escape(c)).join('.');
      const parent = e.parentElement;
      if (parent) {
        const same = [...parent.children].filter((c) => c.tagName === e.tagName);
        if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`;
      }
      parts.unshift(s);
    }
    return parts.join(' > ') || el.tagName.toLowerCase();
  }
  function textOf(el) {
    const t = (el.innerText || el.getAttribute?.('aria-label') || el.getAttribute?.('placeholder') || el.getAttribute?.('alt') || el.getAttribute?.('title') || '').trim().replace(/\s+/g, ' ');
    return t.length > 60 ? t.slice(0, 60) + '…' : t;
  }
  function shortTag(el) {
    let s = el.tagName.toLowerCase();
    if (el.id) return s + '#' + el.id;
    const c = [...el.classList].find((x) => !NOISY_CLASS.test(x));
    return c ? s + '.' + c : s;
  }
  function styleDigest(el) {
    const cs = getComputedStyle(el);
    // 存成 [项, 值] 列表，复制时再按当前语言拼成一行（见 sheet.js 的 stylesText）
    const out = [];
    out.push(['font', `${cs.fontSize}/${cs.lineHeight} ${cs.fontWeight}`]);
    out.push(['color', cs.color]);
    if (!/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) out.push(['bg', cs.backgroundColor]);
    const box = (p) => [cs[p + 'Top'], cs[p + 'Right'], cs[p + 'Bottom'], cs[p + 'Left']].join(' ');
    if (box('padding') !== '0px 0px 0px 0px') out.push(['padding', box('padding')]);
    if (box('margin') !== '0px 0px 0px 0px') out.push(['margin', box('margin')]);
    if (cs.borderRadius !== '0px') out.push(['radius', cs.borderRadius]);
    if (/flex|grid/.test(cs.display)) out.push(['gap', cs.gap, cs.display]);
    return out;
  }

  // ───────────────────────── 源码定位 ─────────────────────────
  // 按可靠程度依次尝试：显式标记属性 → React → Vue → Svelte → 静态页面本身。
  // kind 存代号，显示时按语言翻译：attr、React、react-unmapped、Vue、Svelte、html、none。
  const LOC_ATTRS = ['data-insp-path', 'data-v-inspector', 'data-source-loc', 'data-source', 'data-loc', 'data-locator'];

  function reactFiber(el) {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const k = Object.keys(e).find((x) => x.startsWith('__reactFiber$') || x.startsWith('__reactInternalInstance$'));
      if (k) return e[k];
    }
    return null;
  }
  function fiberName(f) {
    const t = f?.type;
    if (!t || typeof t === 'string') return null;
    const inner = t.render || t.type;
    const name = t.displayName || t.name || inner?.displayName || inner?.name;
    return name && !/^(Anonymous|_c\d*)$/.test(name) ? name : null;
  }
  function componentChain(el, max = 5) {
    const names = [];
    for (let f = reactFiber(el), i = 0; f && i < 200 && names.length < max; f = f.return, i++) {
      const n = fiberName(f);
      if (n && names[names.length - 1] !== n) names.push(n);
    }
    if (names.length) return names.reverse();
    const vue = vueComponent(el);
    if (vue) {
      for (let c = vue; c && names.length < max; c = c.parent) {
        const n = c.type?.name || c.type?.__name;
        if (n) names.push(n);
      }
      return names.reverse();
    }
    return names;
  }
  function vueComponent(el) {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (e.__vueParentComponent) return e.__vueParentComponent;
    }
    return null;
  }

  const STACK_RE = /((?:https?|file):\/\/[^\s()]+?):(\d+):(\d+)\)?\s*$/;
  const LIB_URL = /\/node_modules\/|\/@vite\/|\/@react-refresh|\/@id\/|\/\.vite\/deps\/|jsx-dev-runtime|react-dom/;
  function userFrames(stack) {
    const frames = [];
    for (const line of String(stack || '').split('\n')) {
      const m = line.match(STACK_RE);
      if (!m) continue;
      if (LIB_URL.test(m[1])) continue;
      if (!m[1].startsWith(location.origin) && !m[1].startsWith('file:')) continue;
      frames.push({ url: m[1], line: +m[2], column: +m[3] });
    }
    return frames;
  }

  async function resolveSource(el) {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      for (const a of LOC_ATTRS) {
        const v = e.getAttribute?.(a);
        if (v) return { kind: 'attr', file: v, exact: e === el };
      }
    }
    const fiber = reactFiber(el);
    if (fiber) {
      for (let f = fiber, i = 0; f && i < 200; f = f.return, i++) {
        const ds = f._debugSource; // React 18 及以前
        if (ds?.fileName && !/node_modules/.test(ds.fileName)) {
          return { kind: 'React', file: ds.fileName, line: ds.lineNumber, column: ds.columnNumber };
        }
        const stack = f._debugStack?.stack; // React 19：JSX 创建处的调用栈，需要经源码映射还原
        if (stack) {
          for (const fr of userFrames(stack)) {
            const pos = await mapPosition(fr.url, fr.line, fr.column).catch(() => null);
            if (pos && !/node_modules/.test(pos.file)) return { kind: 'React', ...pos };
            if (!pos) return { kind: 'react-unmapped', file: projectPath(new URL(fr.url).pathname), line: fr.line, column: fr.column };
          }
        }
      }
    }
    const vue = vueComponent(el);
    if (vue) {
      for (let c = vue; c; c = c.parent) {
        if (c.type?.__file) return { kind: 'Vue', file: c.type.__file };
      }
    }
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const loc = e.__svelte_meta?.loc;
      if (loc?.file) return { kind: 'Svelte', file: loc.file, line: loc.line + 1, column: loc.column + 1 };
    }
    return staticSource(el);
  }

  // 静态 HTML 稿：页面本身就是源文件；能在源码里唯一找到这个元素的开始标签时，补上行号。
  async function staticSource(el) {
    // 以 / 结尾的地址，服务器实际返回的是目录下的 index.html
    let file = location.protocol === 'file:' ? decodeURIComponent(location.pathname) : decodeURIComponent(location.pathname).replace(/^\//, '');
    if (!file || file.endsWith('/')) file += 'index.html';
    const out = { kind: 'html', file };
    try {
      const html = await (await fetch(location.href, { cache: 'no-store' })).text();
      const open = el.outerHTML.slice(0, el.outerHTML.indexOf('>') + 1);
      const first = html.indexOf(open);
      if (open.length > 4 && first >= 0 && html.indexOf(open, first + 1) < 0) {
        out.line = html.slice(0, first).split('\n').length;
      }
    } catch {}
    return out;
  }

  // 源码映射：只实现按「生成位置 → 原始位置」查询所需的最小部分。
  const mapCache = new Map();
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function decodeVLQ(seg) {
    const out = [];
    let value = 0, shift = 0;
    for (const ch of seg) {
      const d = B64.indexOf(ch);
      value += (d & 31) << shift;
      if (d & 32) { shift += 5; continue; }
      out.push(value & 1 ? -(value >>> 1) : value >>> 1);
      value = 0; shift = 0;
    }
    return out;
  }
  function decodeMappings(mappings) {
    const lines = [];
    let src = 0, sLine = 0, sCol = 0;
    for (const lineStr of mappings.split(';')) {
      const segs = [];
      let gCol = 0;
      for (const seg of lineStr ? lineStr.split(',') : []) {
        const v = decodeVLQ(seg);
        if (!v.length) continue;
        gCol += v[0];
        if (v.length >= 4) { src += v[1]; sLine += v[2]; sCol += v[3]; segs.push([gCol, src, sLine, sCol]); }
      }
      lines.push(segs);
    }
    return lines;
  }
  async function loadMap(url) {
    if (!mapCache.has(url)) {
      mapCache.set(url, (async () => {
        const code = await (await fetch(url)).text();
        const m = code.match(/\/\/[#@] sourceMappingURL=(\S+)\s*$/);
        if (!m) return null;
        let json;
        if (m[1].startsWith('data:')) {
          const b64 = m[1].slice(m[1].indexOf(',') + 1);
          json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
        } else {
          json = await (await fetch(new URL(m[1], url))).text();
        }
        const map = JSON.parse(json);
        return { lines: decodeMappings(map.mappings), sources: map.sources, root: map.sourceRoot || '' };
      })());
    }
    return mapCache.get(url);
  }
  async function mapPosition(url, line, column) {
    const map = await loadMap(url);
    if (!map) return null;
    const segs = map.lines[line - 1];
    if (!segs?.length) return null;
    let hit = segs[0];
    for (const s of segs) { if (s[0] <= column - 1) hit = s; else break; }
    const raw = map.root + (map.sources[hit[1]] || '');
    const moduleFile = projectPath(new URL(url).pathname);
    let file;
    if (/^webpack:\/\//.test(raw)) file = raw.replace(/^webpack:\/\/[^/]*\/(\.\/)?/, '');
    else if (raw.startsWith('/') && !raw.startsWith(new URL(url).pathname.split('/').slice(0, 2).join('/') + '/')) file = raw; // 绝对文件系统路径
    else file = projectPath(new URL(raw, url).pathname);
    if (!file || file.endsWith('/')) file = moduleFile;
    return { file, line: hit[2] + 1, column: hit[3] + 1 };
  }
  // 开发服务可能挂在子路径下（如 Vite 的 base 为 /x/project/），模块地址要去掉这一截才是项目内路径；
  // /@fs/ 开头的是项目目录外的文件，还原成绝对路径。
  const devBase = (() => {
    const s = [...document.querySelectorAll('script[src]')].map((x) => x.src).find((x) => /\/@vite\/client(\?|$)/.test(x));
    return s ? new URL(s).pathname.replace(/@vite\/client.*$/, '') : '/';
  })();
  function projectPath(pathname) {
    let p = decodeURIComponent(pathname);
    if (p.startsWith(devBase)) p = p.slice(devBase.length); else p = p.replace(/^\//, '');
    return p.startsWith('@fs/') ? p.slice(3) : p;
  }
  const { fmtSource } = window.__redlineSheet;

  // ───────────────────────── 界面 ─────────────────────────
  const hostEl = document.createElement('redline-root');
  hostEl.setAttribute('data-redline', '');
  hostEl.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  const root = hostEl.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    /* 浅色 / 深色按设置（默认跟随系统）。批注层是浏览器的工具，不跟页面主题走，以免在设计稿上读不清 */
    .theme {
      --accent: #e8402a; --accent-soft: rgba(232,64,42,.10); --accent-ring: rgba(232,64,42,.20);
      --surface: rgba(24,24,26,.97); --fg: #f5f5f4; --fg-2: rgba(245,245,244,.64); --fg-3: rgba(245,245,244,.44);
      --line: rgba(255,255,255,.09); --field: rgba(255,255,255,.06); --field-line: rgba(255,255,255,.16);
      --btn: rgba(255,255,255,.10); --btn-hover: rgba(255,255,255,.17); --danger: #ff8a73;
      --shadow: 0 0 0 1px rgba(255,255,255,.08) inset, 0 12px 32px rgba(0,0,0,.36); --scrim: rgba(0,0,0,.4);
      --marker-ring: #fff;
      --toast-bg: #313136; --toast-fg: #f5f5f4; --toast-ok: #3ecf8e; --toast-error: #ff7a63;
      --toast-shadow: 0 12px 32px -8px rgba(0,0,0,.6), 0 3px 10px -3px rgba(0,0,0,.45);
    }
    .theme.light {
      --surface: rgba(255,255,255,.98); --fg: #1c1b1a; --fg-2: rgba(28,27,26,.62); --fg-3: rgba(28,27,26,.45);
      --line: rgba(28,27,26,.08); --field: #f6f5f3; --field-line: rgba(28,27,26,.14);
      --btn: rgba(28,27,26,.06); --btn-hover: rgba(28,27,26,.11); --danger: #c8341f;
      --shadow: 0 0 0 1px rgba(28,27,26,.08), 0 12px 32px rgba(28,27,26,.16); --scrim: rgba(28,27,26,.18);
      --toast-bg: #1f1e1d; --toast-fg: #fafaf9;
      --toast-shadow: 0 12px 32px -10px rgba(28,27,26,.5), 0 3px 10px -4px rgba(28,27,26,.3);
    }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif; }
    .hl { position: fixed; display: none; border: 2px solid var(--accent); background: var(--accent-soft); border-radius: 2px; pointer-events: none; }
    .hl.sel { background: transparent; box-shadow: 0 0 0 4px var(--accent-ring); }
    .label { position: fixed; display: none; max-width: 520px; padding: 3px 8px; border-radius: 4px; background: var(--accent); color: #fff; font-size: 12px; line-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
    .marker { position: fixed; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 12px; font-weight: 600; line-height: 22px; text-align: center; box-shadow: 0 0 0 2px var(--marker-ring), 0 2px 6px rgba(0,0,0,.28); pointer-events: auto; cursor: pointer; }
    .pop { position: fixed; width: 340px; padding: 12px; border-radius: 8px; background: var(--surface); color: var(--fg); box-shadow: var(--shadow); pointer-events: auto; font-size: 13px; }
    .pop .meta { color: var(--fg-2); font-size: 12px; line-height: 18px; word-break: break-all; }
    .pop .meta b { color: var(--fg); font-weight: 600; }
    .pop .src { margin-top: 2px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; color: var(--fg-3); word-break: break-all; }
    .pop textarea { width: 100%; height: 76px; overscroll-behavior: none; margin: 10px 0 8px; padding: 8px 10px; border: 1px solid var(--field-line); border-radius: 6px; background: var(--field); color: var(--fg); font-size: 13px; line-height: 20px; resize: vertical; outline: none; }
    .pop textarea::placeholder { color: var(--fg-3); }
    .pop textarea:focus { border-color: var(--accent); }
    .row { display: flex; gap: 6px; align-items: center; }
    .grow { flex: 1; }
    button { height: 28px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--btn); color: var(--fg); font-size: 12.5px; cursor: pointer; white-space: nowrap; }
    button:hover { background: var(--btn-hover); }
    button.primary { background: var(--accent); color: #fff; }
    button.primary:hover { background: var(--accent); filter: brightness(1.08); }
    button.danger { color: var(--danger); }
    button:disabled { opacity: .4; cursor: default; }
    .tip { color: var(--fg-3); font-size: 11.5px; }
    .panel.left { left: 16px; right: auto; }
    .panel { position: fixed; right: 16px; bottom: 16px; width: 340px; border-radius: 8px; background: var(--surface); color: var(--fg); box-shadow: var(--shadow); pointer-events: auto; font-size: 13px; display: none; }
    .panel.show { display: block; }
    .panel .head { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; }
    .panel .title { flex: 1; display: flex; align-items: center; gap: 6px; font-weight: 600; cursor: pointer; user-select: none; }
    .panel .title svg { flex: none; }
    .panel .title span { color: var(--fg-2); font-weight: 400; }
    .panel .body { display: none; border-top: 1px solid var(--line); }
    .panel.open .body { display: block; }
    .list { max-height: 320px; overflow: auto; overscroll-behavior: none; padding: 6px; }
    .item { display: flex; gap: 8px; padding: 8px 6px; border-radius: 6px; cursor: pointer; }
    .item:hover { background: var(--btn); }
    .item .no { flex: none; width: 20px; height: 20px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 11px; font-weight: 600; line-height: 20px; text-align: center; }
    .item .no.away { background: var(--fg-3); }
    .item .txt { flex: 1; min-width: 0; }
    .item .note { line-height: 18px; word-break: break-word; }
    .item .where { margin-top: 2px; color: var(--fg-3); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .empty { padding: 14px 12px; color: var(--fg-2); line-height: 20px; }
    .foot { display: flex; gap: 6px; padding: 8px; border-top: 1px solid var(--line); }
    kbd { display: inline-block; min-width: 18px; padding: 0 4px; border-radius: 4px; background: var(--btn-hover); color: var(--fg); font-family: inherit; font-size: 11px; line-height: 16px; text-align: center; }
    .modebar { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 14px; border-radius: 999px; background: var(--surface); color: var(--fg); box-shadow: var(--shadow); pointer-events: auto; font-size: 12.5px; white-space: nowrap; }
    .modebar[hidden] { display: none; }
    .modebar .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); }
    .modebar .tip { color: var(--fg-2); }
    .modebar kbd { margin: 0 1px; }
    .modebar .exit { height: 24px; padding: 0 12px; }
    .flash { position: fixed; display: none; border: 2px solid var(--accent); border-radius: 3px; pointer-events: none; animation: flash .5s ease-in-out 3; }
    @keyframes flash { 0%, 100% { box-shadow: 0 0 0 0 var(--accent-ring); opacity: 1; } 50% { box-shadow: 0 0 0 8px var(--accent-ring); opacity: .55; } }
    .icon { width: 28px; padding: 0; flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--fg-2); }
    .hostTip { padding: 8px 12px; border-top: 1px solid var(--line); color: var(--fg-2); font-size: 11.5px; line-height: 17px; }
    .hostTip a { color: var(--accent); cursor: pointer; text-decoration: none; margin-left: 4px; }
    /* 提示：顶部居中的深色胶囊，和侧边栏同一套样式；靠底色和投影浮起来，不描边。圆角 20px：单行时就是胶囊，长提示折行时是圆角矩形 */
    .toast { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); display: none; align-items: center; gap: 8px; width: max-content; max-width: min(560px, 86vw); padding: 9px 18px; border-radius: 20px; background: var(--toast-bg); color: var(--toast-fg); font-size: 13px; font-weight: 500; line-height: 19px; box-shadow: var(--toast-shadow); word-break: break-word; }
    .toast.show { display: flex; animation: toast-in .18s cubic-bezier(.2, .8, .3, 1); }
    .toast.out { opacity: 0; transform: translate(-50%, -6px); transition: opacity .16s, transform .16s; }
    .toast.has-icon { padding-left: 12px; }
    .toast i { display: contents; }
    .toast svg { flex: none; }
    .toast[data-tone=ok] svg { color: var(--toast-ok); }
    .toast[data-tone=error] svg { color: var(--toast-error); }
    @keyframes toast-in { from { opacity: 0; transform: translate(-50%, -8px) scale(.97); } }
    @media (prefers-reduced-motion: reduce) { .toast.show { animation: none; } .toast.out { transition: none; } }
    .modal { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; background: var(--scrim); pointer-events: auto; }
    .modal.show { display: flex; }
    .modal .box { width: min(720px, 90vw); padding: 14px; border-radius: 8px; background: var(--surface); color: var(--fg); box-shadow: var(--shadow); }
    .modal textarea { width: 100%; height: 50vh; overscroll-behavior: none; margin: 10px 0; padding: 10px; border-radius: 6px; border: 1px solid var(--field-line); background: var(--field); color: var(--fg); font: 12px/18px ui-monospace, Menlo, monospace; }
  </style>
  <div class="theme">
  <div class="hl"></div><div class="label"></div>
  <div class="markers"></div>
  <div class="pop" hidden>
    <div class="meta"></div><div class="src"></div>
    <textarea data-i18n-placeholder="pop.placeholder"></textarea>
    <div class="row">
      <button class="up" data-i18n="pop.up" data-i18n-title="pop.upTitle"></button>
      <button class="down" data-i18n="pop.down" data-i18n-title="pop.downTitle"></button>
      <span class="grow"></span>
      <button class="del danger" data-i18n="delete" hidden></button>
      <button class="cancel" data-i18n="cancel"></button>
      <button class="ok primary" data-i18n="save"></button>
    </div>
    <div class="tip" style="margin-top:8px" data-i18n="pop.keys"></div>
  </div>
  <div class="panel">
    <div class="head"><div class="title">${LOGO}Redline<span></span></div><button class="side icon" data-i18n-title="float.sideTitle">${SIDE_ICON}</button><button class="copy primary"></button></div>
    <div class="body"><div class="list"></div><div class="hostTip" hidden></div>
      <div class="foot"><span class="tip grow" data-i18n-html="float.footHtml"></span><button class="clear danger"></button></div>
    </div>
  </div>
  <div class="modal"><div class="box"><div class="row"><b class="grow" data-i18n="modal.title"></b><button class="mcopy primary" data-i18n="copy"></button><button class="mclose" data-i18n="close"></button></div><textarea readonly></textarea></div></div>
  <div class="flash"></div>
  <div class="modebar" hidden><span class="dot"></span><b data-i18n="mode.title"></b><span class="tip" data-i18n-html="mode.tipHtml"></span><button class="exit" data-i18n="mode.exit"></button></div>
  <div class="toast" role="status"><i></i><span></span></div>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const modeBar = $('.modebar');
  const hl = $('.hl'), label = $('.label'), markersEl = $('.markers'), popEl = $('.pop'), panel = $('.panel'), toastEl = $('.toast');
  const noteInput = popEl.querySelector('textarea');

  function mount() { if (!hostEl.isConnected) document.documentElement.appendChild(hostEl); }
  mount();
  setInterval(mount, 1000); // 有的框架会整体替换 body 之外的节点，掉了就挂回去

  // 批注层自己的按键不要冒泡给页面（页面可能有全局快捷键）。
  for (const t of ['keydown', 'keyup', 'keypress']) hostEl.addEventListener(t, (e) => e.stopPropagation());

  // 与侧边栏 panel.js 的 toast 同一套：tone 为 ok（成功）/ error（失败）时带图标，不传就是普通提示
  const TOAST_ICON = {
    ok: '<svg width="18" height="18" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m8 12.5 2.6 2.5L16 9.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    error: '<svg width="18" height="18" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7.5v5.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="16.6" r="1.3" fill="#fff"/></svg>',
  };
  let toastTimer;
  function toast(msg, { ms = 2600, tone = '' } = {}) {
    toastEl.dataset.tone = tone;
    toastEl.classList.toggle('has-icon', !!TOAST_ICON[tone]);
    toastEl.querySelector('i').innerHTML = TOAST_ICON[tone] || '';
    toastEl.querySelector('span').textContent = msg;
    toastEl.classList.remove('show', 'out');
    void toastEl.offsetWidth; // 连续提示时重新播放进场动画
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('out');
      toastTimer = setTimeout(() => toastEl.classList.remove('show', 'out'), 160);
    }, ms);
  }
  // 静态文字按当前语言填进去；语言切换时（设置里改了、或浏览器界面语言推过来）再填一次并重画
  function localizeUi() {
    I18N.localize(root);
    if (pop) renderPop();
  }

  function drawBox(el, selected) {
    if (!el || !el.isConnected) { hl.style.display = label.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    Object.assign(hl.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    hl.classList.toggle('sel', !!selected);
    if (selected) { label.style.display = 'none'; return; }
    const comp = componentChain(el, 1)[0];
    label.textContent = `${comp ? comp + ' · ' : ''}${shortTag(el)} · ${Math.round(r.width)}×${Math.round(r.height)}${hoverDepth ? ` · ${t('depth', { n: hoverDepth })}` : ''}`;
    label.style.display = 'block';
    const top = r.top >= 24 ? r.top - 24 : Math.min(r.bottom + 4, innerHeight - 24);
    Object.assign(label.style, { left: Math.max(0, Math.min(r.left, innerWidth - label.offsetWidth)) + 'px', top: top + 'px' });
  }
  const hideBox = () => { hl.style.display = label.style.display = 'none'; };


  // ───────────────────────── 选取 ─────────────────────────
  const isOurs = (el) => el === hostEl || hostEl.contains(el);
  function baseAt(x, y) {
    return document.elementsFromPoint(x, y).find((el) => !isOurs(el)) || null;
  }
  function lift(el, depth) {
    let e = el;
    for (let i = 0; i < depth && e.parentElement && e.parentElement !== document.documentElement; i++) e = e.parentElement;
    return e;
  }
  function setHover(base, depth) {
    hoverBase = base; hoverDepth = depth;
    hoverEl = base ? lift(base, depth) : null;
    drawBox(hoverEl, false);
  }

  // 两种选取方式：按住 ⌥ 临时选取；或双击 ⌥ 进入批注模式，不用按键，直到再双击 ⌥ 或按 Esc 退出。
  const picking = (e) => annotating || !!e?.altKey;
  let lastMouse = null;
  window.addEventListener('mousemove', (e) => {
    lastMouse = e;
    if (pop) return;
    if (!picking(e) || isOurs(e.target)) { if (hoverEl) setHover(null, 0); return; }
    const base = baseAt(e.clientX, e.clientY);
    if (base !== hoverBase) setHover(base, 0);
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt' && !pop) {
      firstHint();
      if (lastMouse && !isOurs(lastMouse.target)) setHover(baseAt(lastMouse.clientX, lastMouse.clientY), 0);
    }
    if (picking(e) && hoverEl && !pop && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); e.stopImmediatePropagation();
      const next = e.key === 'ArrowUp' ? hoverDepth + 1 : Math.max(0, hoverDepth - 1);
      if (e.key === 'ArrowUp' && lift(hoverBase, next) === hoverEl) return; // 已到最外层
      setHover(hoverBase, next);
    }
    // Esc 先关批注框（焦点不在输入框里也算），没有批注框时再退出批注模式。
    if (e.key === 'Escape' && pop) {
      e.preventDefault(); e.stopImmediatePropagation();
      closePop();
    } else if (e.key === 'Escape' && annotating && !modal.classList.contains('show')) {
      e.preventDefault(); e.stopImmediatePropagation();
      setAnnotating(false);
    }
  }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Alt' && !pop && !annotating) setHover(null, 0); }, true);
  window.addEventListener('blur', () => { if (!pop && !annotating) setHover(null, 0); });

  // 选取时点击页面不能触发页面自己的行为（跳转、提交、⌥+点击下载链接），按下、抬起、点击都要拦住。
  const swallow = (e) => {
    if (!picking(e) || pop || isOurs(e.target)) return;
    if (!hoverEl && annotating) setHover(baseAt(e.clientX, e.clientY), 0);
    if (!hoverEl) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'click') openPop({ mode: 'new', el: hoverEl });
  };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'contextmenu']) {
    window.addEventListener(t, swallow, true);
  }

  function firstHint() {
    try {
      if (sessionStorage.getItem(HINT_KEY)) return;
      sessionStorage.setItem(HINT_KEY, '1');
    } catch {}
    toast(t('firstHint'), { ms: 5200 });
  }

  // ───────────────────────── 批注模式 ─────────────────────────
  // 每个标签页各自记住，刷新页面后仍在批注模式里。
  const MODE_KEY = 'redline:annotating';
  let annotating = false;
  const cursorStyle = document.createElement('style');
  cursorStyle.textContent = 'html.redline-annotating, html.redline-annotating * { cursor: crosshair !important; }';
  function setAnnotating(on) {
    annotating = on;
    try { on ? sessionStorage.setItem(MODE_KEY, '1') : sessionStorage.removeItem(MODE_KEY); } catch {}
    document.documentElement.classList.toggle('redline-annotating', on);
    if (on && !cursorStyle.isConnected) (document.head || document.documentElement).append(cursorStyle);
    modeBar.hidden = !on;
    if (on) {
      if (lastMouse && !isOurs(lastMouse.target) && !pop) setHover(baseAt(lastMouse.clientX, lastMouse.clientY), 0);
    } else if (!pop) {
      setHover(null, 0);
    }
  }

  // ───────────────────────── 批注弹层 ─────────────────────────
  let popSeq = 0;
  function openPop(p) {
    pop = { trail: [], ...p };
    hideBox();
    popEl.hidden = false;
    noteInput.value = p.item?.note || '';
    popEl.querySelector('.del').hidden = p.mode !== 'edit';
    popEl.querySelector('.up').hidden = popEl.querySelector('.down').hidden = p.mode === 'edit';
    renderPop();
    setTimeout(() => noteInput.focus(), 0);
  }
  function renderPop() {
    const el = pop.el;
    drawBox(el, true);
    const r = el.getBoundingClientRect();
    const comp = componentChain(el, 1)[0];
    const text = textOf(el);
    popEl.querySelector('.meta').innerHTML = '';
    const b = document.createElement('b');
    b.textContent = `${comp ? comp + ' · ' : ''}${shortTag(el)}`;
    popEl.querySelector('.meta').append(b, ` · ${Math.round(r.width)}×${Math.round(r.height)}${text ? ` · “${text.slice(0, 24)}”` : ''}`);
    const srcEl = popEl.querySelector('.src');
    if (pop.mode === 'edit') { srcEl.textContent = fmtSource(pop.item.source) || ''; srcEl.dataset.state = 'done'; }
    else {
      const seq = ++popSeq;
      srcEl.textContent = t('pop.finding');
      srcEl.dataset.state = 'finding';
      resolveSource(el).then((s) => {
        if (seq !== popSeq) return;
        srcEl.textContent = fmtSource(s) || t('pop.noSource');
        srcEl.dataset.state = 'done';
      });
    }
    popEl.querySelector('.down').disabled = !pop.trail.length && !el.firstElementChild;
    // 放在元素下方，放不下就放上方；左右夹在视口内
    const h = popEl.offsetHeight || 190, w = 340;
    let top = r.bottom + 8;
    if (top + h > innerHeight - 8) top = r.top - h - 8;
    if (top < 8) top = Math.min(innerHeight - h - 8, Math.max(8, r.top + 8));
    popEl.style.top = top + 'px';
    popEl.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  }
  function closePop() {
    pop = null;
    popEl.hidden = true;
    hideBox();
  }
  function moveLayer(dir) {
    if (!pop || pop.mode !== 'new') return;
    if (dir === 'up') {
      const p = pop.el.parentElement;
      if (!p || p === document.documentElement) return;
      pop.trail.push(pop.el); pop.el = p;
    } else {
      const c = pop.trail.pop() || pop.el.firstElementChild;
      if (!c) return;
      pop.el = c;
    }
    renderPop();
    noteInput.focus();
  }
  popEl.querySelector('.up').onclick = () => moveLayer('up');
  popEl.querySelector('.down').onclick = () => moveLayer('down');
  popEl.querySelector('.cancel').onclick = closePop;
  popEl.querySelector('.ok').onclick = () => commitPop();
  popEl.querySelector('.del').onclick = () => { const it = pop.item; closePop(); removeItem(it.id); };
  noteInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closePop(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); commitPop(); }
    else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveLayer(e.key === 'ArrowUp' ? 'up' : 'down'); }
  });

  async function commitPop() {
    const note = noteInput.value.trim();
    if (!note) { noteInput.focus(); toast(t('pop.empty')); return; }
    if (pop.mode === 'edit') {
      const id = pop.item.id;
      closePop();
      call('patchItem', { id, patch: { note } }).catch((err) => toast(t('saveFailed', { msg: err.message }), { tone: 'error' }));
      return;
    }
    const el = pop.el;
    closePop();
    const r = el.getBoundingClientRect();
    const item = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      note,
      page: { url: location.href, path: pagePath(), title: document.title },
      target: { selector: cssPath(el), tag: shortTag(el), text: textOf(el), components: componentChain(el) },
      rect: { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), width: Math.round(r.width), height: Math.round(r.height) },
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      styles: styleDigest(el),
      context: pageContext(),
      source: null,
      shot: null,
      createdAt: Date.now(),
    };
    elOf.set(item.id, el);
    try {
      await call('addItem', { item });
    } catch (err) {
      elOf.delete(item.id);
      toast(t('pop.addFailed', { msg: err.message }), { ms: 4000, tone: 'error' });
      return;
    }
    // 没装本地助手时截图进不了修改意见；浮窗收起时看不到里面的提示，所以每个标签页提醒一次。
    if (host && !host.ok) {
      try {
        if (!sessionStorage.getItem('redline:host-warned')) {
          sessionStorage.setItem('redline:host-warned', '1');
          toast(t('host.warnOnce'), { ms: 5000 });
        }
      } catch {}
    }
    // 截图要在元素还在原位时拍，所以和源码定位同时进行；截图结果由后台直接写进这一处。
    await Promise.all([
      resolveSource(el).catch(() => null).then((source) => call('patchItem', { id: item.id, patch: { source: source || { kind: 'none', file: '' } } })),
      takeShot(item.id, el).catch((err) => call('patchItem', { id: item.id, patch: { shot: { error: err.message } } })),
    ]).catch(() => {});
  }

  // 项目可以在页面上挂一个函数补充上下文（如当前角色、租户），修改意见原样带上。
  function pageContext() {
    try {
      const fn = window.__REDLINE_CONTEXT__;
      const v = typeof fn === 'function' ? fn() : fn;
      return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : null;
    } catch { return null; }
  }

  async function takeShot(id, el) {
    hostEl.style.visibility = 'hidden'; // 截图里不要出现批注层自己
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      const r = el.getBoundingClientRect();
      return await call('shot', { id, rect: { x: r.left, y: r.top, width: r.width, height: r.height } });
    } finally {
      hostEl.style.visibility = '';
    }
  }

  // ───────────────────────── 标记与面板 ─────────────────────────
  function elementFor(item) {
    const known = elOf.get(item.id);
    if (known?.isConnected) return known;
    if (!here(item)) return null;
    let found = null;
    try {
      const all = [...document.querySelectorAll(item.target.selector)];
      found = all.find((e) => textOf(e) === item.target.text) || (all.length === 1 ? all[0] : null);
    } catch {}
    if (found) elOf.set(item.id, found);
    return found;
  }

  function render() {
    markersEl.textContent = '';
    items.forEach((it, i) => {
      const el = elementFor(it);
      if (!el) return;
      const m = document.createElement('div');
      m.className = 'marker';
      m.textContent = i + 1;
      m.title = it.note;
      m.dataset.id = it.id;
      m.onclick = () => openPop({ mode: 'edit', el, item: it });
      markersEl.append(m);
    });
    placeMarkers();
    const count = items.length;
    panel.classList.toggle('show', !sideOpen && (count > 0 || panelOpen));
    panel.classList.toggle('open', panelOpen);
    panel.querySelector('.title span').textContent = count ? t('count', { n: count }) : '';
    const copyBtn = panel.querySelector('.copy');
    copyBtn.disabled = !count || exporting;
    if (!exporting) copyBtn.textContent = t('copyForAI');
    panel.classList.toggle('left', settings.floatCorner === 'left');
    const clearBtn = panel.querySelector('.clear');
    clearBtn.textContent = confirmClear ? t('clearConfirm') : archived() ? t('newRound') : t('clear');
    clearBtn.hidden = !count;
    const tip = panel.querySelector('.hostTip');
    tip.hidden = !host || (host.ok && !host.outdated);
    if (!tip.hidden) {
      tip.textContent = host.ok ? t('host.tipOutdated') : host.reason === 'missing' ? t('host.tipMissing') : t('host.tipError', { msg: host.message || '' });
      const a = document.createElement('a');
      a.textContent = t('host.howTo');
      a.onclick = () => call('openSettings', { section: 'helper' }).catch(() => toast(t('openSideFailed'), { ms: 4000, tone: 'error' }));
      tip.append(a);
    }
    const list = panel.querySelector('.list');
    list.textContent = '';
    if (!count) {
      list.innerHTML = `<div class="empty">${t('float.emptyHtml')}</div>`;
    }
    items.forEach((it, i) => {
      const row = document.createElement('div');
      row.className = 'item';
      const atHere = here(it);
      row.innerHTML = `<div class="no${atHere ? '' : ' away'}"></div><div class="txt"><div class="note"></div><div class="where"></div></div>`;
      row.querySelector('.no').textContent = i + 1;
      row.querySelector('.note').textContent = it.note;
      row.querySelector('.where').textContent = (atHere ? '' : `[${it.page.title || it.page.path}] `) + (fmtSource(it.source) || it.target.tag);
      row.onclick = async () => {
        if (!atHere) {
          const r = await call('focusItem', { id: it.id }).catch((err) => ({ found: false, reason: err.message }));
          if (!r.found) toast(r.reason || t('itemNotFound'), { ms: 3200, tone: 'error' });
          return;
        }
        const el = elementFor(it);
        if (!el) { toast(t('elementMissingHint'), { ms: 3200, tone: 'error' }); return; }
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(() => openPop({ mode: 'edit', el, item: it }), 350);
      };
      list.append(row);
    });
  }
  // 这一轮已经复制过、之后也没再改，可以直接开始新一轮（修改意见已存档，不用确认）。
  const archived = () => !!round?.exportedAt && round.updatedAt <= round.exportedAt;

  function placeMarkers() {
    for (const m of markersEl.children) {
      const it = items.find((x) => x.id === m.dataset.id);
      const el = it && elementFor(it);
      if (!el) { m.style.display = 'none'; continue; }
      const r = el.getBoundingClientRect();
      const visible = r.bottom > 0 && r.top < innerHeight && r.width + r.height > 0;
      m.style.display = visible ? 'block' : 'none';
      m.style.left = Math.max(11, r.left) + 'px';
      m.style.top = Math.max(11, r.top) + 'px';
    }
    if (pop) {
      const r = pop.el.getBoundingClientRect();
      Object.assign(hl.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    }
    if (flashEl) {
      const r = flashEl.getBoundingClientRect();
      Object.assign(flash.style, { left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: r.height + 6 + 'px' });
    }
  }
  let rafPending = false;
  const schedule = () => {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; placeMarkers(); });
  };
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule);
  setInterval(schedule, 500); // 布局变化（展开、异步加载）不触发滚动事件

  // 单页应用切路由：标记只画当前页面的，列表里其他页面的置灰。
  let lastHref = location.href;
  setInterval(() => { if (location.href !== lastHref) { lastHref = location.href; closePop(); render(); } }, 400);

  // 从侧边栏或其他标签页跳过来：滚到元素并闪几下。页面可能还在渲染，找不到时等一会儿再找。
  const flash = $('.flash');
  let flashEl = null, flashTimer;
  async function focusItem(id) {
    const it = items.find((x) => x.id === id);
    if (!it) return { found: false, reason: t('itemDeleted') };
    let el = null;
    for (let i = 0; i < 15 && !(el = elementFor(it)); i++) await new Promise((r) => setTimeout(r, 200));
    if (!el) {
      toast(t('elementMissingN', { n: items.indexOf(it) + 1 }), { ms: 4000, tone: 'error' });
      return { found: false, reason: t('elementMissing') };
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    await new Promise((r) => setTimeout(r, 400));
    flashEl = el;
    flash.style.display = 'block';
    flash.style.animation = 'none'; void flash.offsetWidth; flash.style.animation = '';
    placeMarkers();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashEl = null; flash.style.display = 'none'; }, 1600);
    return { found: true };
  }

  function togglePanel() { panelOpen = !panelOpen; render(); }

  // 外观：跟随系统时监听系统切换。
  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const t = settings.theme === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : settings.theme;
    $('.theme').classList.toggle('light', t === 'light');
  }
  darkQuery.addEventListener('change', applyTheme);

  // 双击 ⌥（两次单独的轻按，中间没按别的键、没点鼠标）：进入或退出批注模式。
  let altDownAt = 0, altClean = false, lastTapAt = 0;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') { if (!e.repeat) { altDownAt = Date.now(); altClean = true; } }
    else altClean = false;
  }, true);
  window.addEventListener('mousedown', () => { altClean = false; }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Alt' || !altClean || Date.now() - altDownAt > 300) return;
    const now = Date.now();
    if (now - lastTapAt > 400) { lastTapAt = now; return; }
    lastTapAt = 0;
    if (!settings.doubleAlt || pop) return;
    setAnnotating(!annotating);
  }, true);
  modeBar.querySelector('.exit').onclick = () => setAnnotating(false);
  panel.querySelector('.title').onclick = togglePanel;
  panel.querySelector('.side').onclick = () => {
    call('openSide').catch(() => toast(t('openSideFailed'), { ms: 4000, tone: 'error' }));
  };

  function removeItem(id) {
    call('removeItem', { id }).catch((err) => toast(t('deleteFailed', { msg: err.message }), { tone: 'error' }));
  }
  panel.querySelector('.clear').onclick = (e) => {
    if (!archived() && !confirmClear) {
      confirmClear = true;
      render();
      setTimeout(() => { confirmClear = false; render(); }, 2500);
      return;
    }
    confirmClear = false;
    call('newRound').catch((err) => toast(t('opFailed', { msg: err.message }), { tone: 'error' }));
  };

  // ───────────────────────── 导出 ─────────────────────────
  async function exportSheet() {
    if (!items.length) return;
    const btn = panel.querySelector('.copy');
    exporting = true;
    btn.disabled = true; btn.textContent = t('generating');
    try {
      const { text, count } = await call('export');
      window.__redlineLastSheet = text;
      const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
      if (copied) toast(t('copied', { n: count }), { tone: 'ok' });
      else showModal(text);
    } catch (err) {
      toast(t('exportFailed', { msg: err.message }), { ms: 4000, tone: 'error' });
    } finally {
      exporting = false;
      render();
    }
  }
  panel.querySelector('.copy').onclick = exportSheet;

  const modal = $('.modal');
  function showModal(text) {
    modal.classList.add('show');
    const ta = modal.querySelector('textarea');
    ta.value = text;
    setTimeout(() => { ta.focus(); ta.select(); }, 0);
  }
  modal.querySelector('.mclose').onclick = () => modal.classList.remove('show');
  modal.querySelector('.mcopy').onclick = async () => {
    const ta = modal.querySelector('textarea');
    ta.select();
    const ok = await navigator.clipboard.writeText(ta.value).then(() => true, () => document.execCommand('copy'));
    if (ok) { modal.classList.remove('show'); toast(t('copiedPlain'), { tone: 'ok' }); }
  };

  // 给自动化测试用的最小接口
  window.__redline = {
    version: '0.3.0',
    items: () => JSON.parse(JSON.stringify(items)),
    round: () => JSON.parse(JSON.stringify(round)),
    resolveSource,
    exportSheet,
    togglePanel,
    annotating: () => annotating,
  };
  localizeUi();
  applyTheme();
  render();
  try { if (sessionStorage.getItem(MODE_KEY)) setAnnotating(true); } catch {}
})();
