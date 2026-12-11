// 隔离环境里的中转：核心批注层跑在页面环境（要读 React/Vue 的开发期信息），
// 拿不到扩展接口；截图、暂存、导出都经这里转给后台。
// 协议：页面 → 这里 { __uifb: 'req', id, type, ...payload }；回 { __uifb: 'res', id, ok, result|error }。
(() => {
  if (window.__uifbBridge) return;
  window.__uifbBridge = true;

  const post = (data) => window.postMessage({ __uifb: 'res', ...data }, '*');
  const send = (msg) => new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (!res?.ok) return reject(new Error(res?.error || '扩展无响应'));
      resolve(res.result);
    });
  });

  const handlers = {
    // 截当前可视区域，按元素位置裁出带边距的局部图，并在元素外描一圈框。
    async shot({ key, rect, pad = 48 }) {
      const full = await send({ type: 'uifb:capture' });
      const bitmap = await createImageBitmap(await (await fetch(full)).blob());
      const scale = bitmap.width / window.innerWidth;
      const x0 = Math.max(0, rect.x - pad), y0 = Math.max(0, rect.y - pad);
      const x1 = Math.min(window.innerWidth, rect.x + rect.width + pad);
      const y1 = Math.min(window.innerHeight, rect.y + rect.height + pad);
      if (x1 <= x0 || y1 <= y0) throw new Error('元素不在可视区域内');
      const w = Math.round((x1 - x0) * scale), h = Math.round((y1 - y0) * scale);
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, Math.round(x0 * scale), Math.round(y0 * scale), w, h, 0, 0, w, h);
      ctx.strokeStyle = '#ff4b26';
      ctx.lineWidth = 2 * scale;
      ctx.strokeRect((rect.x - x0) * scale, (rect.y - y0) * scale, rect.width * scale, rect.height * scale);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const dataUrl = await new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.readAsDataURL(blob);
      });
      await send({ type: 'uifb:put-shot', key, dataUrl });
      return { width: w, height: h };
    },
    exportShots: (p) => send({ type: 'uifb:export-shots', shots: p.shots }),
    dropShots: (p) => send({ type: 'uifb:drop-shots', keys: p.keys }),
  };

  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.data?.__uifb !== 'req') return;
    const { id, type, ...payload } = e.data;
    const handler = handlers[type];
    if (!handler) return post({ id, ok: false, error: '未知请求：' + type });
    try {
      post({ id, ok: true, result: await handler(payload) });
    } catch (err) {
      post({ id, ok: false, error: String(err?.message || err) });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'uifb:toggle-panel') window.postMessage({ __uifb: 'cmd', cmd: 'toggle-panel' }, '*');
  });

  // 告诉核心层：截图等能力可用。核心层可能比这里晚加载，所以它启动时也会来问一次。
  const announce = () => window.postMessage({ __uifb: 'cmd', cmd: 'bridge-ready' }, '*');
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data?.__uifb === 'cmd' && e.data.cmd === 'bridge-ping') announce();
  });
  announce();
})();
