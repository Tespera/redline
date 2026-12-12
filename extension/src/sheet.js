// 修改意见、编号规则和设置默认值的唯一实现（依赖先加载的 i18n.js）。页面层（core.js）、后台、侧边栏、设置页都加载这一份，
// 所以写成普通脚本挂在全局上，不用模块语法（页面环境的内容脚本不支持 import）。
(() => {
  if (globalThis.__redlineSheet) return;
  const pad2 = (n) => String(n).padStart(2, '0');

  const { t, has, LOCALES } = globalThis.__redlineI18n;

  const FIELDS = ['source', 'components', 'selector', 'size', 'styles', 'shot'];
  const DEFAULT_SETTINGS = {
    theme: 'auto',          // auto | light | dark
    language: 'auto',       // auto | en | zh-CN，见 i18n.js
    floatCorner: 'right',   // right | left
    doubleAlt: true,        // 双击 ⌥ 进入或退出批注模式
    sites: [],              // 除本地页面外，也自动启用的网站（主机名，可带 *.）
    preamble: null,         // null = 用当前语言的默认开头；'' = 不加；其他 = 用户自己写的
    fields: Object.fromEntries(FIELDS.map((k) => [k, true])),
    shotPadding: 48,
    shotFormat: 'webp',     // webp | png
  };
  // 早先的版本把默认开头原样存进了设置，和任一语言的默认开头相同就当作没改过，切换语言时跟着变。
  const isDefaultPreamble = (v) => Object.values(LOCALES).some((l) => l['sheet.preamble'] === v);
  function withDefaults(s) {
    s = s || {};
    const out = { ...DEFAULT_SETTINGS, ...s, fields: { ...DEFAULT_SETTINGS.fields, ...s.fields } };
    if (out.preamble == null || isDefaultPreamble(out.preamble)) out.preamble = null;
    return out;
  }
  const preambleOf = (s) => (s.preamble == null ? t('sheet.preamble') : s.preamble);

  const fmtSource = (s) => (s?.file ? `${s.file}${s.line ? ':' + s.line : ''}${s.line && s.column ? ':' + s.column : ''}` : '');

  // 按指定时区取年月日时分秒。浏览器可能继承了与系统不同的 TZ 环境变量，所以时区要显式传入。
  function parts(d, timeZone) {
    let p;
    try {
      p = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    } catch {
      return parts(d, undefined);
    }
    const g = (t) => p.find((x) => x.type === t).value;
    return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour'), mi: g('minute'), s: g('second') };
  }
  const fmtTime = (d, tz) => { const p = parts(d, tz); return `${p.y}-${p.mo}-${p.d} ${p.h}:${p.mi}`; };

  // 轮次编号就是开始时间，也是 ~/.redline/rounds/ 里的文件名。
  function roundId(d = new Date(), tz) {
    const p = parts(d, tz);
    return `${p.y}-${p.mo}-${p.d}-${p.h}${p.mi}${p.s}`;
  }

  // 同一页面的批注排在一起，页面按第一次出现的先后排；编号就是排好后的序号，
  // 页面上的标记、浮窗、侧边栏、修改意见四处一致。
  function groupByPage(items) {
    const order = [];
    const byUrl = new Map();
    for (const it of items) {
      if (!byUrl.has(it.page.url)) { byUrl.set(it.page.url, []); order.push(it.page.url); }
      byUrl.get(it.page.url).push(it);
    }
    return order.flatMap((u) => byUrl.get(u));
  }

  function pages(items) {
    const out = [];
    for (const it of items) {
      let g = out.find((p) => p.url === it.page.url);
      if (!g) out.push((g = { url: it.page.url, title: it.page.title, items: [] }));
      g.items.push(it);
    }
    return out;
  }

  // 每处的小标题只用来指认「是哪个元素」：组件名或标签 + 一小段文字。
  // 修改意见不放进标题：意见可能很长、分多行，放进标题会被截断或拆散，AI 也容易把它当成章节名而不是要求。
  function label(it) {
    const tg = it.target;
    const name = tg.components?.length ? tg.components[tg.components.length - 1] : tg.tag;
    const text = (tg.text || '').length > 24 ? tg.text.slice(0, 24) + '…' : tg.text;
    return text ? t('sheet.label', { name, text }) : name;
  }

  // 源码定位的来源存的是代号（React、Vue、Svelte 原样显示），按当前语言显示；早先存的中文说明原样输出。
  const kindLabel = (kind) => (has('kind.' + kind) ? t('kind.' + kind) : kind);

  // 当前样式存成 [项, 值] 列表，按当前语言拼；早先存的是拼好的中文字符串，原样输出。
  function stylesText(styles) {
    if (!Array.isArray(styles)) return styles || '';
    return styles.map(([k, v, display]) => (k === 'gap' ? t('style.gap', { display, v }) : `${t('style.' + k)} ${v}`)).join(' · ');
  }

  // opts.shotNote：没有截图文件时「截图」一行怎么写（如本地助手未安装）。
  function build(items, opts = {}) {
    const s = withDefaults(opts.settings);
    const f = s.fields;
    const now = opts.now || new Date();
    const c = t('sheet.colon');
    const field = (key, v) => `- ${t('sheet.' + key)}${c}${v}`;
    const lines = [];
    lines.push(t('sheet.title', { n: items.length }), '');
    const preamble = preambleOf(s).trim();
    if (preamble) lines.push(preamble, '');
    const vp = items[0].viewport;
    lines.push(t('sheet.time', { time: fmtTime(now, opts.timeZone) }) + (opts.timeZone ? t('sheet.tz', { tz: opts.timeZone }) : ''));
    lines.push(t('sheet.viewport', { w: vp.width, h: vp.height, dpr: vp.dpr }), '');
    const groups = pages(items);
    groups.forEach((g, gi) => {
      const title = g.title || g.url;
      lines.push(groups.length > 1 ? t('sheet.pageN', { n: gi + 1, title }) : t('sheet.page', { title }), '', g.url, '');
      const ctx = g.items[0].context;
      if (ctx) lines.push(t('sheet.context', { v: Object.entries(ctx).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(t('sheet.ctxSep')) }), '');
      for (const it of g.items) {
        const n = items.indexOf(it) + 1;
        lines.push(`### ${n}. ${label(it)}`, '');
        const note = it.note.trim().split('\n');
        if (note.length === 1) lines.push(t('sheet.note') + note[0], '');
        else lines.push(t('sheet.note').trimEnd(), '', ...note.map((l) => '> ' + l), '');
        const tg = it.target;
        if (f.source && fmtSource(it.source)) lines.push(field('source', `\`${fmtSource(it.source)}\`${t('sheet.paren', { v: kindLabel(it.source.kind) })}`));
        if (f.components && tg.components?.length) lines.push(field('components', tg.components.join(' › ')));
        if (f.selector) lines.push(field('element', `\`${tg.selector}\``));
        if (f.size) lines.push(field('size', t('sheet.sizeValue', { w: it.rect.width, h: it.rect.height, x: it.rect.x, y: it.rect.y })));
        if (f.styles && it.styles?.length) lines.push(field('styles', stylesText(it.styles)));
        if (f.shot) {
          if (it.shot?.path) lines.push(field('shot', it.shot.path));
          else if (opts.shotNote || it.shot?.error) lines.push(field('shot', t('sheet.shotNone', { why: opts.shotNote || it.shot.error })));
        }
        lines.push('');
      }
    });
    return lines.join('\n').trimEnd() + '\n';
  }

  // 交给本地助手的摘要：历史列表直接读它，不用从 Markdown 里按某种语言的字样去认。
  function summary(items) {
    return {
      count: items.length,
      first: (items[0]?.note || '').trim().split('\n')[0],
      pages: [...new Set(items.map((it) => it.page.url))],
      shots: items.map((it) => it.shot?.path).filter(Boolean),
    };
  }

  globalThis.__redlineSheet = { build, summary, fmtSource, fmtTime, roundId, groupByPage, pages, withDefaults, preambleOf, kindLabel, DEFAULT_SETTINGS, FIELDS };
})();
