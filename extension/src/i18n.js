// 界面语言：页面层、隔离层、后台、侧边栏都加载这一份（先加载 locales/ 下的文案）。普通脚本挂在全局上，理由同 sheet.js。
//
// 语言由设置里的 language 决定：'auto'（默认）按浏览器界面语言，中文（含繁体、港澳台）显示简体中文，其余显示英文；
// 也可以固定为某个语言。浏览器界面语言在 macOS 上默认跟随系统，用户在浏览器里单独改过时以浏览器为准。
// 页面环境拿不到 chrome.i18n，由隔离层把浏览器界面语言随状态一起推过来。
//
// 不用 chrome.i18n.getMessage：它只认浏览器界面语言、不能按设置切换，页面环境也用不了。
// _locales/ 里只放清单需要的扩展名称和描述。
(() => {
  if (globalThis.__redlineI18n) return;
  const LOCALES = globalThis.__redlineLocales || {};
  const SUPPORTED = ['en', 'zh-CN'];
  let lang = 'en';

  function resolve(pref, uiLang) {
    if (SUPPORTED.includes(pref)) return pref;
    return /^zh(-|_|$)/i.test(uiLang || '') ? 'zh-CN' : 'en';
  }
  // 返回 true 表示语言变了，调用方据此重画界面。
  function use(pref, uiLang) {
    const next = resolve(pref, uiLang);
    if (next === lang) return false;
    lang = next;
    return true;
  }
  const has = (key) => LOCALES[lang]?.[key] != null || LOCALES.en?.[key] != null;
  // 缺键时退回英文；英文也没有就返回 fallback（不传则返回键名，便于发现漏写）。
  function t(key, vars = {}, fallback) {
    const v = LOCALES[lang]?.[key] ?? LOCALES.en?.[key];
    if (v == null) return fallback ?? key;
    if (typeof v === 'function') return v(vars);
    return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }
  // 静态界面：data-i18n → 文字，data-i18n-html → HTML，data-i18n-title / data-i18n-placeholder → 对应属性。
  function localize(root) {
    for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
    for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
    for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
    for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  }

  globalThis.__redlineI18n = { t, has, use, resolve, localize, lang: () => lang, SUPPORTED, LOCALES };
})();
