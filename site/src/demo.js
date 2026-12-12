// 首屏演示：在真实页面截图上叠可点的区域，点一处就像产品里一样加一条修改意见，「复制给 AI」复制的是按产品格式生成的修改意见。
(function () {
  const D = window.REDLINE_DEMO;
  const stage = document.getElementById('stage');
  const layer = document.getElementById('layer');
  const list = document.getElementById('notes');
  const empty = document.getElementById('empty');
  const count = document.getElementById('count');
  const copyBtn = document.getElementById('copy');
  const clearBtn = document.getElementById('clear');
  const toastEl = document.getElementById('toast');
  const T = D.t;
  const picked = []; // 按点选顺序记下目标的 key
  const hits = {};

  for (const [key, [x, y, w, h]] of Object.entries(D.rects)) {
    const it = D.items[key];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hit' + (y < 80 ? ' below' : '');
    Object.assign(b.style, { left: pct(x, D.w), top: pct(y, D.h), width: pct(w, D.w), height: pct(h, D.h) });
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `${it.label}: ${it.note}`);
    b.innerHTML = `<span class="tag">${esc(it.label.split(/[ 「"]/)[0])} · ${esc(it.tag)}<code>${esc(it.src)}</code></span>`;
    b.addEventListener('click', () => toggle(key));
    layer.appendChild(b);
    hits[key] = b;
  }
  // 页面加载后把可点的区域闪一次虚线框，告诉人这里能点；之后只在悬停时出现
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { stage.classList.add('intro'); io.disconnect(); }
    }, { threshold: 0.5 });
    io.observe(stage);
  }

  function toggle(key) {
    const i = picked.indexOf(key);
    if (i >= 0) picked.splice(i, 1); else picked.push(key);
    render();
  }

  function render() {
    for (const [key, b] of Object.entries(hits)) {
      const n = picked.indexOf(key) + 1;
      b.classList.toggle('on', n > 0);
      b.setAttribute('aria-pressed', String(n > 0));
      b.querySelector('.mark')?.remove();
      if (n) b.insertAdjacentHTML('beforeend', `<span class="mark">${n}</span>`);
    }
    list.innerHTML = picked.map((key, i) => {
      const it = D.items[key];
      return `<li><b>${i + 1}</b><div>${esc(it.note)}<small>${esc(it.src)}</small></div></li>`;
    }).join('');
    const n = picked.length;
    empty.hidden = n > 0;
    clearBtn.hidden = n === 0;
    copyBtn.disabled = n === 0;
    count.textContent = n ? `${n} ${n === 1 ? T.panelNote : T.panelNotes}` : '';
  }

  function sheet() {
    const out = [T.sheetTitle.replace('{n}', picked.length), '', T.sheetIntro, '', T.sheetPage, '', 'http://localhost:5173/', ''];
    picked.forEach((key, i) => {
      const it = D.items[key];
      out.push(`### ${i + 1}. ${it.label}`, '', `**${T.fFeedback}**: ${it.note}`, '', `- ${T.fSource}: \`${it.src}\` (React)`, `- ${T.fComponents}: ${it.comps}`, '');
    });
    return out.join('\n');
  }

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(sheet());
      toast(T.copied);
    } catch {
      toast(T.copyFailed);
    }
  });
  clearBtn.addEventListener('click', () => { picked.length = 0; render(); });

  let timer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  // 记住用户手动切换的语言，之后不再按浏览器语言自动跳转
  document.querySelectorAll('a.lang').forEach((a) => a.addEventListener('click', () => {
    try { localStorage.setItem('redline:lang', a.dataset.lang); } catch {}
  }));

  function pct(v, total) { return (v / total * 100).toFixed(3) + '%'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  render();
})();
