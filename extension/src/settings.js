// 设置（侧边栏里的一个视图；扩展菜单里的「选项」也打开这里）。改动即时保存到 chrome.storage.local 的 settings，
// 所有页面和侧边栏随之生效。两类设置不在 settings 里：默认面板（ui.preferred，后台据此决定点图标的行为）、
// 截图和修改意见的保留天数（属于本地助手，写进 ~/.redline/config.json）。
// 依赖 panel.js 先加载（用它的 send、toast）；整体包在函数里，免得和 panel.js 的全局变量重名。
(() => {
const { withDefaults, preambleOf, FIELDS } = globalThis.__redlineSheet;
const { t } = globalThis.__redlineI18n;
const root = document.querySelector('.settings');
const $ = (s, el = root) => el.querySelector(s);
const $$ = (s, el = root) => [...el.querySelectorAll(s)];

let settings = withDefaults(null);
let ui = { preferred: 'float' };
let host = null;

async function save(patch) {
  const { settings: cur } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...cur, ...patch } });
  toast(t('set.saved'), { ms: 1400, tone: 'ok' });
}

// ───────────────────────── 控件 ─────────────────────────
function valueOf(key) {
  if (key === 'preferred') return ui.preferred;
  if (key === 'shotDays') return host?.shotDays;
  if (key === 'roundDays') return host?.roundDays;
  return settings[key];
}

for (const seg of $$('.seg')) {
  const key = seg.dataset.key;
  for (const b of $$('button', seg)) {
    b.onclick = async () => {
      const v = typeof settings[key] === 'number' || /Days$/.test(key) ? Number(b.dataset.v) : b.dataset.v;
      if (key === 'preferred') {
        await send({ type: 'redline:set-preferred', preferred: v });
        toast(t('set.saved'), { ms: 1400, tone: 'ok' });
      } else if (key === 'shotDays' || key === 'roundDays') {
        try {
          host = await send({ type: 'redline:set-host-config', [key]: v });
          toast(t('set.savedPruned'), { ms: 1800, tone: 'ok' });
        } catch (err) {
          toast(t('set.saveFailed', { msg: err.message }), { tone: 'error' });
        }
        render();
      } else {
        await save({ [key]: v });
      }
    };
  }
}

const doubleAlt = $('[data-key=doubleAlt]');
doubleAlt.onchange = () => save({ doubleAlt: doubleAlt.checked });

const sites = $('[data-key=sites]');
sites.onchange = () => save({ sites: sites.value.split('\n').map((x) => x.trim()).filter(Boolean) });

// 没改过（与当前语言的默认开头相同）存 null，切换语言时开头跟着换；清空存 ''，表示不要开头。
const preamble = $('[data-key=preamble]');
preamble.onchange = () => save({ preamble: preamble.value === t('sheet.preamble') ? null : preamble.value });
$('.reset-preamble').onclick = () => { preamble.value = t('sheet.preamble'); save({ preamble: null }); };

const chips = $('.chips');
for (const k of FIELDS) {
  const b = document.createElement('button');
  b.dataset.k = k;
  b.dataset.i18n = 'field.' + k;
  b.textContent = t('field.' + k);
  b.onclick = () => save({ fields: { ...settings.fields, [k]: !settings.fields[k] } });
  chips.append(b);
}

// ───────────────────────── 本地助手 ─────────────────────────
// 装好以后没什么要用户操作的，只在「截图与存储」里显示保存位置；没装或连不上时才在最上面提示怎么装。
function renderHelper() {
  const box = $('.helper');
  const ok = !!host?.ok;
  box.hidden = ok && !host.outdated;
  $('.saved').hidden = !ok;
  $('.saved .path').textContent = ok ? host.root : '';
  for (const s of $$('.host-seg')) s.classList.toggle('disabled', !ok);
  if (box.hidden) return;
  // 装了但版本旧：能用，只是要重新运行一次安装脚本
  box.innerHTML = ok
    ? `<div class="hhead"><span class="dot"></span><b></b></div><p>${t('helper.updateHtml')}</p>`
    : `<div class="hhead"><span class="dot"></span><b></b></div><p></p><ol class="steps">${t('helper.stepsHtml')}</ol>`;
  $('b', box).textContent = ok ? t('helper.outdated') : host?.reason === 'error' ? t('helper.error') : t('helper.missing');
  if (!ok) $('p', box).textContent = t('helper.about');
}

function render() {
  for (const seg of $$('.seg')) {
    const v = String(valueOf(seg.dataset.key));
    for (const b of $$('button', seg)) b.classList.toggle('on', b.dataset.v === v);
  }
  doubleAlt.checked = settings.doubleAlt;
  if (document.activeElement !== sites) sites.value = settings.sites.join('\n');
  if (document.activeElement !== preamble) preamble.value = preambleOf(settings);
  for (const b of $$('button', chips)) b.classList.toggle('on', !!settings.fields[b.dataset.k]);
  for (const b of $$('.days button:not([data-i18n])')) b.textContent = t('days', { n: +b.dataset.v });
  renderHelper();
  const ver = t('set.version', { v: chrome.runtime.getManifest().version });
  $('.ver').textContent = ver;
  $('.ver2').textContent = ver;
  $('.hver').textContent = host?.ok ? t('set.version', { v: host.version }) : t('set.notInstalled');
}
// 语言切换后 panel.js 已把带 data-i18n 的文字换好，这里重画由脚本填的部分（天数、助手状态、开头的话）
window.addEventListener('redline:lang', render);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.settings) settings = withDefaults(changes.settings.newValue);
  if (changes.ui) ui = { preferred: 'float', ...changes.ui.newValue };
  if (changes.host) host = changes.host.newValue || null;
  if (changes.settings || changes.ui || changes.host) render();
});

(async () => {
  const all = await chrome.storage.local.get(['settings', 'ui', 'host']);
  settings = withDefaults(all.settings);
  ui = { preferred: 'float', ...all.ui };
  host = all.host || null;
  render();
})();
})();
