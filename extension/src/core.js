// 圈点（UI 批注）核心层：运行在页面环境，不依赖任何框架，也不依赖扩展接口。
// 截图、落盘这类能力由「承载方」（目前是浏览器扩展的 bridge.js）通过 postMessage 提供；
// 没有承载方时照样能选元素、写批注、复制反馈单，只是没有截图。
//
// 交互：按住 ⌥ 悬停高亮，⌥+点击写批注；⌥↑ / ⌥↓ 在父子层级间调整；
// 每处一句话，可连续标多处（可跨路由），最后「复制反馈单」得到一份 Markdown。
(() => {
  if (window.__uiFeedback) return;
  const STORE_KEY = 'uifb:items:v1';
  const HINT_KEY = 'uifb:hinted';
  const LOGO = '<svg width="16" height="16" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"> <defs><linearGradient id="uifb-bg" x1="0" y1="0" x2="1" y2="1"> <stop offset="0" stop-color="#f05a3c"/><stop offset="1" stop-color="#cf2f1b"/></linearGradient></defs> <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#uifb-bg)"/> <path d="M77.21 39.28 A33 33 0 1 0 91.01 57.98" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round"/> <circle cx="106.53" cy="42.33" r="11.5" fill="#fff"/> </svg>';

  // ───────────────────────── 承载方通信 ─────────────────────────
  let bridgeReady = false;
  let reqSeq = 0;
  const pending = new Map();
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object') return;
    const d = e.data;
    if (d.__uifb === 'res' && pending.has(d.id)) {
      const { resolve, reject } = pending.get(d.id);
      pending.delete(d.id);
      d.ok ? resolve(d.result) : reject(new Error(d.error));
    } else if (d.__uifb === 'cmd') {
      if (d.cmd === 'bridge-ready') bridgeReady = true;
      if (d.cmd === 'toggle-panel') togglePanel();
    }
  });
  window.postMessage({ __uifb: 'cmd', cmd: 'bridge-ping' }, '*');
  const call = (type, payload = {}, timeout = 20000) => new Promise((resolve, reject) => {
    if (!bridgeReady) return reject(new Error('当前页面没有截图能力'));
    const id = ++reqSeq;
    pending.set(id, { resolve, reject });
    window.postMessage({ __uifb: 'req', id, type, ...payload }, '*');
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('超时：' + type)); }
    }, timeout);
  });

  // ───────────────────────── 状态 ─────────────────────────
  let items = load();
  const elOf = new Map(); // item.id → Element（刷新或重渲染后按选择器找回）
  let hoverBase = null, hoverDepth = 0, hoverEl = null;
  let pop = null; // { mode: 'new'|'edit', el, item?, trail: Element[] }
  let panelOpen = false;
  let confirmClear = false;

  function load() {
    try { return JSON.parse(sessionStorage.getItem(STORE_KEY)) || []; } catch { return []; }
  }
  function save() {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(items)); } catch {}
  }
  const pagePath = () => location.pathname + location.search + location.hash;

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
    const out = [];
    out.push(`字体 ${cs.fontSize}/${cs.lineHeight} ${cs.fontWeight}`);
    out.push(`文字色 ${cs.color}`);
    if (!/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) out.push(`背景 ${cs.backgroundColor}`);
    const box = (p) => [cs[p + 'Top'], cs[p + 'Right'], cs[p + 'Bottom'], cs[p + 'Left']].join(' ');
    if (box('padding') !== '0px 0px 0px 0px') out.push(`内边距 ${box('padding')}`);
    if (box('margin') !== '0px 0px 0px 0px') out.push(`外边距 ${box('margin')}`);
    if (cs.borderRadius !== '0px') out.push(`圆角 ${cs.borderRadius}`);
    if (/flex|grid/.test(cs.display)) out.push(`${cs.display} 间距 ${cs.gap}`);
    return out.join(' · ');
  }

  // ───────────────────────── 源码定位 ─────────────────────────
  // 按可靠程度依次尝试：显式标记属性 → React → Vue → Svelte → 静态页面本身。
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
        if (v) return { kind: '标记属性', file: v, exact: e === el };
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
            if (!pos) return { kind: 'React（未还原）', file: projectPath(new URL(fr.url).pathname), line: fr.line, column: fr.column };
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
    const file = location.protocol === 'file:' ? decodeURIComponent(location.pathname) : location.pathname.replace(/^\//, '') || 'index.html';
    const out = { kind: '静态页面', file };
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
  const fmtSource = (s) => s ? `${s.file}${s.line ? ':' + s.line : ''}${s.line && s.column ? ':' + s.column : ''}` : '';

  // ───────────────────────── 界面 ─────────────────────────
  const host = document.createElement('ui-feedback-root');
  host.setAttribute('data-uifb', '');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    /* 跟随系统浅色 / 深色。批注层是浏览器的「工具」，不跟页面主题走，以免在设计稿上读不清 */
    .theme {
      --accent: #e8402a; --accent-soft: rgba(232,64,42,.10); --accent-ring: rgba(232,64,42,.20);
      --surface: rgba(24,24,26,.97); --fg: #f5f5f4; --fg-2: rgba(245,245,244,.64); --fg-3: rgba(245,245,244,.44);
      --line: rgba(255,255,255,.09); --field: rgba(255,255,255,.06); --field-line: rgba(255,255,255,.16);
      --btn: rgba(255,255,255,.10); --btn-hover: rgba(255,255,255,.17); --danger: #ff8a73;
      --shadow: 0 0 0 1px rgba(255,255,255,.08) inset, 0 12px 32px rgba(0,0,0,.36); --scrim: rgba(0,0,0,.4);
      --marker-ring: #fff;
    }
    @media (prefers-color-scheme: light) {
      .theme {
        --surface: rgba(255,255,255,.98); --fg: #1c1b1a; --fg-2: rgba(28,27,26,.62); --fg-3: rgba(28,27,26,.45);
        --line: rgba(28,27,26,.08); --field: #f6f5f3; --field-line: rgba(28,27,26,.14);
        --btn: rgba(28,27,26,.06); --btn-hover: rgba(28,27,26,.11); --danger: #c8341f;
        --shadow: 0 0 0 1px rgba(28,27,26,.08), 0 12px 32px rgba(28,27,26,.16); --scrim: rgba(28,27,26,.18);
      }
    }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif; }
    .hl { position: fixed; display: none; border: 2px solid var(--accent); background: var(--accent-soft); border-radius: 2px; pointer-events: none; }
    .hl.sel { background: transparent; box-shadow: 0 0 0 4px var(--accent-ring); }
    .label { position: fixed; display: none; max-width: 520px; padding: 3px 8px; border-radius: 4px; background: var(--accent); color: #fff; font-size: 12px; line-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
    .marker { position: fixed; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 12px; font-weight: 600; line-height: 22px; text-align: center; box-shadow: 0 0 0 2px var(--marker-ring), 0 2px 6px rgba(0,0,0,.28); pointer-events: auto; cursor: pointer; }
    .pop { position: fixed; width: 340px; padding: 12px; border-radius: 10px; background: var(--surface); color: var(--fg); box-shadow: var(--shadow); pointer-events: auto; font-size: 13px; }
    .pop .meta { color: var(--fg-2); font-size: 12px; line-height: 18px; word-break: break-all; }
    .pop .meta b { color: var(--fg); font-weight: 600; }
    .pop .src { margin-top: 2px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; color: var(--fg-3); word-break: break-all; }
    .pop textarea { width: 100%; height: 76px; margin: 10px 0 8px; padding: 8px 10px; border: 1px solid var(--field-line); border-radius: 6px; background: var(--field); color: var(--fg); font-size: 13px; line-height: 20px; resize: vertical; outline: none; }
    .pop textarea::placeholder { color: var(--fg-3); }
    .pop textarea:focus { border-color: var(--accent); }
    .row { display: flex; gap: 6px; align-items: center; }
    .grow { flex: 1; }
    button { height: 28px; padding: 0 10px; border: 0; border-radius: 6px; background: var(--btn); color: var(--fg); font-size: 12.5px; cursor: pointer; white-space: nowrap; }
    button:hover { background: var(--btn-hover); }
    button.primary { background: var(--accent); color: #fff; }
    button.primary:hover { background: var(--accent); filter: brightness(1.08); }
    button.danger { color: var(--danger); }
    button:disabled { opacity: .4; cursor: default; }
    .tip { color: var(--fg-3); font-size: 11.5px; }
    .panel { position: fixed; right: 16px; bottom: 16px; width: 340px; border-radius: 12px; background: var(--surface); color: var(--fg); box-shadow: var(--shadow); pointer-events: auto; font-size: 13px; display: none; }
    .panel.show { display: block; }
    .panel .head { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; }
    .panel .title { flex: 1; display: flex; align-items: center; gap: 6px; font-weight: 600; cursor: pointer; user-select: none; }
    .panel .title svg { flex: none; }
    .panel .title span { color: var(--fg-2); font-weight: 400; }
    .panel .body { display: none; border-top: 1px solid var(--line); }
    .panel.open .body { display: block; }
    .list { max-height: 320px; overflow: auto; padding: 6px; }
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
    .toast { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); max-width: 80vw; padding: 9px 14px; border-radius: 8px; background: var(--surface); color: var(--fg); font-size: 13px; line-height: 19px; box-shadow: var(--shadow); display: none; word-break: break-all; white-space: pre-line; }
    .modal { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; background: var(--scrim); pointer-events: auto; }
    .modal.show { display: flex; }
    .modal .box { width: min(720px, 90vw); padding: 14px; border-radius: 12px; background: var(--surface); color: var(--fg); box-shadow: var(--shadow); }
    .modal textarea { width: 100%; height: 50vh; margin: 10px 0; padding: 10px; border-radius: 6px; border: 1px solid var(--field-line); background: var(--field); color: var(--fg); font: 12px/18px ui-monospace, Menlo, monospace; }
  </style>
  <div class="theme">
  <div class="hl"></div><div class="label"></div>
  <div class="markers"></div>
  <div class="pop" hidden>
    <div class="meta"></div><div class="src"></div>
    <textarea placeholder="这里要怎么改？"></textarea>
    <div class="row">
      <button class="up" title="选中外面一层（⌥↑）">↑ 外层</button>
      <button class="down" title="回到里面一层（⌥↓）">↓ 内层</button>
      <span class="grow"></span>
      <button class="del danger" hidden>删除</button>
      <button class="cancel">取消</button>
      <button class="ok primary">保存</button>
    </div>
    <div class="tip" style="margin-top:8px">Enter 保存 · Shift+Enter 换行 · Esc 取消</div>
  </div>
  <div class="panel">
    <div class="head"><div class="title">${LOGO}圈点<span></span></div><button class="copy primary">复制反馈单</button></div>
    <div class="body"><div class="list"></div>
      <div class="foot"><span class="tip grow">按住 <kbd>⌥</kbd> 选元素，<kbd>⌥</kbd>+点击批注</span><button class="clear danger">清空</button></div>
    </div>
  </div>
  <div class="modal"><div class="box"><div class="row"><b class="grow">没能自动复制，请手动复制下面的反馈单</b><button class="mcopy primary">复制</button><button class="mclose">关闭</button></div><textarea readonly></textarea></div></div>
  <div class="toast"></div>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const hl = $('.hl'), label = $('.label'), markersEl = $('.markers'), popEl = $('.pop'), panel = $('.panel'), toastEl = $('.toast');
  const noteInput = popEl.querySelector('textarea');

  function mount() { if (!host.isConnected) document.documentElement.appendChild(host); }
  mount();
  setInterval(mount, 1000); // 有的框架会整体替换 body 之外的节点，掉了就挂回去

  // 批注层自己的按键不要冒泡给页面（页面可能有全局快捷键）。
  for (const t of ['keydown', 'keyup', 'keypress']) host.addEventListener(t, (e) => e.stopPropagation());

  let toastTimer;
  function toast(msg, ms = 2600) {
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.display = 'none'; }, ms);
  }

  function drawBox(el, selected) {
    if (!el || !el.isConnected) { hl.style.display = label.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    Object.assign(hl.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    hl.classList.toggle('sel', !!selected);
    if (selected) { label.style.display = 'none'; return; }
    const comp = componentChain(el, 1)[0];
    label.textContent = `${comp ? comp + ' · ' : ''}${shortTag(el)} · ${Math.round(r.width)}×${Math.round(r.height)}${hoverDepth ? ` · 外 ${hoverDepth} 层` : ''}`;
    label.style.display = 'block';
    const top = r.top >= 24 ? r.top - 24 : Math.min(r.bottom + 4, innerHeight - 24);
    Object.assign(label.style, { left: Math.max(0, Math.min(r.left, innerWidth - label.offsetWidth)) + 'px', top: top + 'px' });
  }
  const hideBox = () => { hl.style.display = label.style.display = 'none'; };

  // ───────────────────────── 选取 ─────────────────────────
  const isOurs = (el) => el === host || host.contains(el);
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

  let lastMouse = null;
  window.addEventListener('mousemove', (e) => {
    lastMouse = e;
    if (pop) return;
    if (!e.altKey) { if (hoverEl) { setHover(null, 0); } return; }
    const base = baseAt(e.clientX, e.clientY);
    if (base !== hoverBase) setHover(base, 0);
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt' && !pop) {
      firstHint();
      if (lastMouse) setHover(baseAt(lastMouse.clientX, lastMouse.clientY), 0);
    }
    if (e.altKey && hoverEl && !pop && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); e.stopImmediatePropagation();
      const next = e.key === 'ArrowUp' ? hoverDepth + 1 : Math.max(0, hoverDepth - 1);
      if (e.key === 'ArrowUp' && lift(hoverBase, next) === hoverEl) return; // 已到最外层
      setHover(hoverBase, next);
    }
  }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Alt' && !pop) setHover(null, 0); }, true);
  window.addEventListener('blur', () => { if (!pop) setHover(null, 0); });

  // ⌥+点击 在页面上有默认行为（mac 上会下载链接），按下、抬起、点击都要拦住。
  const swallow = (e) => {
    if (!e.altKey || !hoverEl || pop || isOurs(e.target)) return;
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
    toast('圈点：按住 ⌥ 移动鼠标选元素，⌥+点击写批注；⌥↑ / ⌥↓ 换层级', 4200);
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
    if (pop.mode === 'edit') srcEl.textContent = fmtSource(pop.item.source) || '';
    else {
      const seq = ++popSeq;
      srcEl.textContent = '正在定位源码…';
      resolveSource(el).then((s) => { if (seq === popSeq) srcEl.textContent = fmtSource(s) || '未找到源码位置'; });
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
    if (!note) { noteInput.focus(); toast('先写一句这里要怎么改'); return; }
    if (pop.mode === 'edit') {
      pop.item.note = note;
      save(); closePop(); render();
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
    items.push(item);
    elOf.set(item.id, el);
    save(); render();
    const [source, shot] = await Promise.all([
      resolveSource(el).catch(() => null),
      takeShot(item.id, el).catch((err) => ({ error: err.message })),
    ]);
    item.source = source;
    item.shot = shot;
    save(); render();
  }

  // 项目可以在页面上挂一个函数补充上下文（如当前角色、租户），反馈单原样带上。
  function pageContext() {
    try {
      const fn = window.__UI_FEEDBACK_CONTEXT__;
      const v = typeof fn === 'function' ? fn() : fn;
      return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : null;
    } catch { return null; }
  }

  async function takeShot(id, el) {
    if (!bridgeReady) return { error: '当前页面没有截图能力' };
    host.style.visibility = 'hidden'; // 截图里不要出现批注层自己
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      const r = el.getBoundingClientRect();
      const res = await call('shot', { key: id, rect: { x: r.left, y: r.top, width: r.width, height: r.height } });
      return { key: id, ...res };
    } finally {
      host.style.visibility = '';
    }
  }

  // ───────────────────────── 标记与面板 ─────────────────────────
  function elementFor(item) {
    const known = elOf.get(item.id);
    if (known?.isConnected) return known;
    if (item.page.path !== pagePath()) return null;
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
    panel.classList.toggle('show', count > 0 || panelOpen);
    panel.classList.toggle('open', panelOpen);
    panel.querySelector('.title span').textContent = count ? `${count} 处` : '';
    panel.querySelector('.copy').disabled = !count;
    const list = panel.querySelector('.list');
    list.textContent = '';
    if (!count) {
      list.innerHTML = '<div class="empty">按住 <kbd>⌥</kbd> 移动鼠标选中元素，<kbd>⌥</kbd>+点击写一句批注。<br>选中后 <kbd>⌥↑</kbd> <kbd>⌥↓</kbd> 换到外层或内层。可以连续标多处、跨页面标，最后复制反馈单发给 AI。</div>';
    }
    items.forEach((it, i) => {
      const row = document.createElement('div');
      row.className = 'item';
      const here = it.page.path === pagePath();
      row.innerHTML = `<div class="no${here ? '' : ' away'}"></div><div class="txt"><div class="note"></div><div class="where"></div></div>`;
      row.querySelector('.no').textContent = i + 1;
      row.querySelector('.note').textContent = it.note;
      row.querySelector('.where').textContent = (here ? '' : `[${it.page.title || it.page.path}] `) + (fmtSource(it.source) || it.target.tag);
      row.onclick = () => {
        const el = elementFor(it);
        if (!el) { toast(here ? '页面上找不到这个元素了（可能已重新渲染或删除）' : '这一处在另一个页面：' + it.page.url, 3200); return; }
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(() => openPop({ mode: 'edit', el, item: it }), 350);
      };
      list.append(row);
    });
  }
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
  let lastPath = pagePath();
  setInterval(() => { if (pagePath() !== lastPath) { lastPath = pagePath(); closePop(); render(); } }, 400);

  function togglePanel() { panelOpen = !panelOpen; render(); }
  panel.querySelector('.title').onclick = () => { panelOpen = !panelOpen; render(); };

  function removeItem(id) {
    const it = items.find((x) => x.id === id);
    items = items.filter((x) => x.id !== id);
    elOf.delete(id);
    if (it?.shot?.key) call('dropShots', { keys: [it.shot.key] }).catch(() => {});
    save(); render();
  }
  panel.querySelector('.clear').onclick = (e) => {
    if (!confirmClear) {
      confirmClear = true;
      e.target.textContent = '再点一次清空';
      setTimeout(() => { confirmClear = false; e.target.textContent = '清空'; }, 2500);
      return;
    }
    confirmClear = false;
    e.target.textContent = '清空';
    const keys = items.map((x) => x.shot?.key).filter(Boolean);
    if (keys.length) call('dropShots', { keys }).catch(() => {});
    items = []; elOf.clear();
    save(); render();
  };

  // ───────────────────────── 导出 ─────────────────────────
  const pad2 = (n) => String(n).padStart(2, '0');
  function stamp(d = new Date()) {
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  }
  function buildSheet() {
    const d = new Date();
    const lines = [];
    lines.push(`# UI 批注反馈（${items.length} 处）`, '');
    lines.push(`- 时间：${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
    const vp = items[0].viewport;
    lines.push(`- 视口：${vp.width}×${vp.height}（像素比 ${vp.dpr}）`);
    lines.push('- 说明：每处的「源码」是选中元素在代码里的位置；截图里红框是选中的元素。', '');
    const pages = [];
    for (const it of items) {
      let g = pages.find((p) => p.url === it.page.url);
      if (!g) pages.push(g = { url: it.page.url, title: it.page.title, items: [] });
      g.items.push(it);
    }
    for (const g of pages) {
      lines.push(`## 页面：${g.title ? g.title + ' — ' : ''}${g.url}`, '');
      const ctx = g.items[0].context;
      if (ctx) lines.push(`页面上下文：${Object.entries(ctx).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join('，')}`, '');
      for (const it of g.items) {
        const n = items.indexOf(it) + 1;
        lines.push(`### ${n}. ${it.note.split('\n')[0]}`);
        if (it.note.includes('\n')) lines.push('', it.note.split('\n').slice(1).map((l) => '> ' + l).join('\n'), '');
        const t = it.target;
        lines.push(`- 元素：\`${t.selector}\`${t.text ? ` · 文本「${t.text}」` : ''}`);
        if (it.source) lines.push(`- 源码：\`${fmtSource(it.source)}\`（${it.source.kind}）`);
        if (t.components?.length) lines.push(`- 组件层级：${t.components.join(' › ')}`);
        lines.push(`- 尺寸：${it.rect.width}×${it.rect.height}，页面坐标 (${it.rect.x}, ${it.rect.y})`);
        if (it.styles) lines.push(`- 当前样式：${it.styles}`);
        if (it.shot?.path) lines.push(`- 截图：${it.shot.path}`);
        else if (it.shot?.error) lines.push(`- 截图：无（${it.shot.error}）`);
        lines.push('');
      }
    }
    return lines.join('\n').trimEnd() + '\n';
  }
  // 截图存进「下载/圈点截图/」，每张只存一次：同一轮反复复制时复用已存的路径。
  // 扩展会删掉 7 天前的截图，所以超过 6 天的重新存一份，免得反馈单里的路径已经失效。
  const SHOT_REUSE_MS = 6 * 86400000;
  async function exportSheet() {
    if (!items.length) return;
    const btn = panel.querySelector('.copy');
    btn.disabled = true; btn.textContent = '生成中…';
    try {
      const round = stamp();
      const todo = items.filter((it) => it.shot?.key && !(it.shot.path && Date.now() - it.shot.savedAt < SHOT_REUSE_MS));
      if (bridgeReady && todo.length) {
        try {
          const shots = todo.map((it) => ({ key: it.shot.key, name: `${round}-${pad2(items.indexOf(it) + 1)}.png` }));
          const byKey = await call('exportShots', { shots }, 60000);
          for (const it of todo) {
            if (byKey[it.shot.key]) Object.assign(it.shot, { path: byKey[it.shot.key], savedAt: Date.now() });
          }
          save();
        } catch (err) { toast('截图保存失败：' + err.message, 4000); }
      }
      const text = buildSheet();
      window.__uiFeedbackLastSheet = text;
      const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
      if (copied) toast(`已复制 ${items.length} 处批注，粘贴给 AI 即可`);
      else showModal(text);
    } finally {
      btn.disabled = !items.length; btn.textContent = '复制反馈单';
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
    if (ok) { modal.classList.remove('show'); toast('已复制'); }
  };

  // 给自动化测试和其他承载方用的最小接口
  window.__uiFeedback = {
    version: '0.1.0',
    items: () => JSON.parse(JSON.stringify(items)),
    resolveSource,
    buildSheet,
    exportSheet,
    togglePanel,
  };
  render();
})();
