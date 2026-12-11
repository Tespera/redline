// 设置（侧边栏里的一个视图；扩展菜单里的「选项」也打开这里）。改动即时保存到 chrome.storage.local 的 settings，
// 所有页面和侧边栏随之生效。两类设置不在 settings 里：默认面板（ui.preferred，后台据此决定点图标的行为）、
// 截图和修改意见的保留天数（属于本地助手，写进 ~/.redline/config.json）。
// 依赖 panel.js 先加载（用它的 send、toast）；整体包在函数里，免得和 panel.js 的全局变量重名。
(() => {
const { withDefaults, DEFAULT_PREAMBLE, FIELDS } = globalThis.__redlineSheet;
const root = document.querySelector('.settings');
const $ = (s, el = root) => el.querySelector(s);
const $$ = (s, el = root) => [...el.querySelectorAll(s)];

let settings = withDefaults(null);
let ui = { preferred: 'float' };
let host = null;

async function save(patch) {
  const { settings: cur } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...cur, ...patch } });
  toast('已保存', { ms: 1400, tone: 'ok' });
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
        toast('已保存', { ms: 1400, tone: 'ok' });
      } else if (key === 'shotDays' || key === 'roundDays') {
        try {
          host = await send({ type: 'redline:set-host-config', [key]: v });
          toast('已保存，过期的文件已清理', { ms: 1800, tone: 'ok' });
        } catch (err) {
          toast('没能保存：' + err.message, { tone: 'error' });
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

const preamble = $('[data-key=preamble]');
preamble.onchange = () => save({ preamble: preamble.value });
$('.reset-preamble').onclick = () => { preamble.value = DEFAULT_PREAMBLE; save({ preamble: DEFAULT_PREAMBLE }); };

const chips = $('.chips');
for (const [k, name] of FIELDS) {
  const b = document.createElement('button');
  b.dataset.k = k;
  b.textContent = name;
  b.onclick = () => save({ fields: { ...settings.fields, [k]: !settings.fields[k] } });
  chips.append(b);
}

// ───────────────────────── 本地助手 ─────────────────────────
// 装好以后没什么要用户操作的，只在「截图与存储」里显示保存位置；没装或连不上时才在最上面提示怎么装。
function renderHelper() {
  const box = $('.helper');
  const ok = !!host?.ok;
  box.hidden = ok;
  $('.saved').hidden = !ok;
  $('.saved .path').textContent = ok ? host.root : '';
  for (const s of $$('.host-seg')) s.classList.toggle('disabled', !ok);
  if (ok) return;
  box.innerHTML = `<div class="hhead"><span class="dot"></span><b></b></div>
    <p>本地助手是一个随 Redline 附带的小程序，负责把截图存到你的电脑上，让 AI 能看到截图。不装也能标注和复制，只是不附截图。</p>
    <ol class="steps"><li>打开「终端」，进入 Redline 的安装目录</li><li>运行 <code>./install.sh</code>，装一次即可，之后不用管它</li><li>回到这里，这条提示会自动消失</li></ol>`;
  $('b', box).textContent = host?.reason === 'error' ? '连不上本地助手' : '还没安装本地助手';
}

function render() {
  for (const seg of $$('.seg')) {
    const v = String(valueOf(seg.dataset.key));
    for (const b of $$('button', seg)) b.classList.toggle('on', b.dataset.v === v);
  }
  doubleAlt.checked = settings.doubleAlt;
  if (document.activeElement !== sites) sites.value = settings.sites.join('\n');
  if (document.activeElement !== preamble) preamble.value = settings.preamble;
  for (const b of $$('button', chips)) b.classList.toggle('on', !!settings.fields[b.dataset.k]);
  renderHelper();
  const ver = '版本 ' + chrome.runtime.getManifest().version;
  $('.ver').textContent = ver;
  $('.ver2').textContent = ver;
  $('.hver').textContent = host?.ok ? '版本 ' + host.version : '未安装';
}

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
