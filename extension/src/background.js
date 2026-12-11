// 扩展后台：截图、暂存截图、导出截图、非本地网站按需注入。
// 截图暂存在 storage.session（浏览器关闭即清空，页面刷新后还在），复制反馈单时才落盘。
// 落盘是因为 AI 只能按路径读图：剪贴板一次只能放文字或一张图，放不下「文字 + 多张图」。
// 为了不留零碎文件：全部存进「下载/圈点截图/」一个文件夹，超过 SHOT_TTL_DAYS 天自动删除。

const SHOT_PREFIX = 'shot:';
const SHOT_DIR = '圈点截图';
const SHOT_TTL_DAYS = 7;
const EXPORTED_KEY = 'exportedShots'; // [{ id, at }]：已落盘截图的下载记录，过期时据此删文件

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'uifb:toggle-panel' });
  } catch {
    // 非本地网站没有自动注入，点图标时才注入本页。
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/bridge.js'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/core.js'], world: 'MAIN' });
    await chrome.tabs.sendMessage(tab.id, { type: 'uifb:toggle-panel' }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  handler(msg, sender).then(
    (result) => reply({ ok: true, result }),
    (err) => reply({ ok: false, error: String(err?.message || err) }),
  );
  return true;
});

const handlers = {
  'uifb:capture': async (_msg, sender) => {
    return chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' });
  },
  'uifb:put-shot': async (msg) => {
    await chrome.storage.session.set({ [SHOT_PREFIX + msg.key]: msg.dataUrl });
    return true;
  },
  'uifb:drop-shots': async (msg) => {
    await chrome.storage.session.remove(msg.keys.map((k) => SHOT_PREFIX + k));
    return true;
  },
  'uifb:export-shots': async (msg) => {
    // msg.shots: [{ key, name }]，name 是文件名（不含目录）
    await pruneExpired();
    const keys = msg.shots.map((s) => SHOT_PREFIX + s.key);
    const stored = await chrome.storage.session.get(keys);
    const paths = {};
    const saved = [];
    await quietly(async () => {
      for (const s of msg.shots) {
        const dataUrl = stored[SHOT_PREFIX + s.key];
        if (!dataUrl) continue;
        const { id, filename } = await download(dataUrl, `${SHOT_DIR}/${s.name}`);
        paths[s.key] = filename;
        saved.push({ id, at: Date.now() });
      }
    });
    const { [EXPORTED_KEY]: list = [] } = await chrome.storage.local.get(EXPORTED_KEY);
    await chrome.storage.local.set({ [EXPORTED_KEY]: list.concat(saved) });
    return paths;
  },
};

// 保存期间临时关掉浏览器的下载提示，存完立刻恢复。
// 这个开关对整个浏览器生效，一直关着会让用户自己的下载也没有提示。
async function quietly(fn) {
  await chrome.downloads.setUiOptions({ enabled: false }).catch(() => {});
  try { return await fn(); } finally {
    await chrome.downloads.setUiOptions({ enabled: true }).catch(() => {});
  }
}

// 删掉超过保留期的截图文件，并清掉对应的下载记录。
async function pruneExpired() {
  const { [EXPORTED_KEY]: list = [] } = await chrome.storage.local.get(EXPORTED_KEY);
  const cutoff = Date.now() - SHOT_TTL_DAYS * 86400000;
  const keep = [];
  for (const it of list) {
    if (it.at >= cutoff) { keep.push(it); continue; }
    await chrome.downloads.removeFile(it.id).catch(() => {}); // 用户已手动删掉时会报错，忽略
    await chrome.downloads.erase({ id: it.id }).catch(() => {});
  }
  if (keep.length !== list.length) await chrome.storage.local.set({ [EXPORTED_KEY]: keep });
}
chrome.runtime.onStartup.addListener(() => { pruneExpired(); });

// 下载并等到完成，返回下载记录编号和落盘后的绝对路径（「下载」目录因人而异，只能事后查）。
async function download(url, filename) {
  const id = await chrome.downloads.download({ url, filename, saveAs: false, conflictAction: 'uniquify' });
  const done = await new Promise((resolve) => {
    const check = async () => {
      const [item] = await chrome.downloads.search({ id });
      if (!item || item.state === 'complete' || item.state === 'interrupted') {
        chrome.downloads.onChanged.removeListener(onChanged);
        resolve(item);
        return true;
      }
      return false;
    };
    const onChanged = (delta) => { if (delta.id === id && delta.state) check(); };
    chrome.downloads.onChanged.addListener(onChanged);
    check();
  });
  if (!done || done.state !== 'complete') throw new Error('保存失败：' + filename);
  return { id, filename: done.filename };
}
