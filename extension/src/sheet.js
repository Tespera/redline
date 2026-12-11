// 修改意见、编号规则和设置默认值的唯一实现。页面层（core.js）、后台、侧边栏、设置页都加载这一份，
// 所以写成普通脚本挂在全局上，不用模块语法（页面环境的内容脚本不支持 import）。
(() => {
  if (globalThis.__redlineSheet) return;
  const pad2 = (n) => String(n).padStart(2, '0');

  const DEFAULT_PREAMBLE = '请按下面逐条修改。每处附有元素在代码里的位置和截图（红框是选中的元素），改完告诉我每处改了哪个文件。';
  const FIELDS = [
    ['source', '源码位置'],
    ['components', '组件层级'],
    ['selector', '元素选择器'],
    ['size', '尺寸与位置'],
    ['styles', '当前样式'],
    ['shot', '截图'],
  ];
  const DEFAULT_SETTINGS = {
    theme: 'auto',          // auto | light | dark
    floatCorner: 'right',   // right | left
    doubleAlt: true,        // 双击 ⌥ 打开或收起面板
    sites: [],              // 除本地页面外，也自动启用的网站（主机名，可带 *.）
    preamble: DEFAULT_PREAMBLE,
    fields: Object.fromEntries(FIELDS.map(([k]) => [k, true])),
    shotPadding: 48,
    shotFormat: 'webp',     // webp | png
  };
  function withDefaults(s) {
    s = s || {};
    return { ...DEFAULT_SETTINGS, ...s, fields: { ...DEFAULT_SETTINGS.fields, ...s.fields } };
  }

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
    const t = it.target;
    const name = t.components?.length ? t.components[t.components.length - 1] : t.tag;
    const text = (t.text || '').length > 24 ? t.text.slice(0, 24) + '…' : t.text;
    return `${name}${text ? `「${text}」` : ''}`;
  }

  // opts.shotNote：没有截图文件时「截图」一行怎么写（如本地助手未安装）。
  function build(items, opts = {}) {
    const s = withDefaults(opts.settings);
    const f = s.fields;
    const now = opts.now || new Date();
    const lines = [];
    lines.push(`# UI 修改意见（${items.length} 处）`, '');
    if (s.preamble.trim()) lines.push(s.preamble.trim(), '');
    const vp = items[0].viewport;
    const tzName = opts.timeZone ? `，${opts.timeZone}` : '';
    lines.push(`- 时间：${fmtTime(now, opts.timeZone)}${tzName ? `（${opts.timeZone}）` : ''}`);
    lines.push(`- 视口：${vp.width}×${vp.height}，像素比 ${vp.dpr}`, '');
    const groups = pages(items);
    groups.forEach((g, gi) => {
      lines.push(`## ${groups.length > 1 ? `页面 ${gi + 1}：` : '页面：'}${g.title || g.url}`, '', g.url, '');
      const ctx = g.items[0].context;
      if (ctx) lines.push(`页面上下文：${Object.entries(ctx).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join('，')}`, '');
      for (const it of g.items) {
        const n = items.indexOf(it) + 1;
        lines.push(`### ${n}. ${label(it)}`, '');
        const note = it.note.trim().split('\n');
        if (note.length === 1) lines.push(`**修改意见**：${note[0]}`, '');
        else lines.push('**修改意见**：', '', ...note.map((l) => '> ' + l), '');
        const t = it.target;
        if (f.source && fmtSource(it.source)) lines.push(`- 源码：\`${fmtSource(it.source)}\`（${it.source.kind}）`);
        if (f.components && t.components?.length) lines.push(`- 组件层级：${t.components.join(' › ')}`);
        if (f.selector) lines.push(`- 元素：\`${t.selector}\``);
        if (f.size) lines.push(`- 尺寸：${it.rect.width}×${it.rect.height}，位于页面 (${it.rect.x}, ${it.rect.y})`);
        if (f.styles && it.styles) lines.push(`- 当前样式：${it.styles}`);
        if (f.shot) {
          if (it.shot?.path) lines.push(`- 截图：${it.shot.path}`);
          else if (opts.shotNote || it.shot?.error) lines.push(`- 截图：无（${opts.shotNote || it.shot.error}）`);
        }
        lines.push('');
      }
    });
    return lines.join('\n').trimEnd() + '\n';
  }

  globalThis.__redlineSheet = { build, fmtSource, fmtTime, roundId, groupByPage, pages, withDefaults, DEFAULT_SETTINGS, DEFAULT_PREAMBLE, FIELDS };
})();
