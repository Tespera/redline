<p align="center">
  <img src="docs/assets/zh-CN/banner.png" alt="Redline：在网页上点选元素、写修改意见，一键复制带源码位置、组件层级、样式和截图的修改意见给 AI" width="100%">
</p>

<h1 align="center">Redline</h1>

<p align="center">
  <b>给 AI 编程助手用的网页 UI 批注工具。</b><br>
  在页面上点选元素、写一句修改意见，一键复制给 Claude Code、Codex、Cursor，AI 直接改对那一行。
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-e8402a"></a>
  <img alt="Chrome Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white">
  <img alt="Version 0.3.0" src="https://img.shields.io/badge/version-0.3.0-222">
  <img alt="React, Vue, Svelte, HTML" src="https://img.shields.io/badge/works%20with-React%20·%20Vue%20·%20Svelte%20·%20HTML-222">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b>
</p>

---

**Redline 是一个免费开源的 Chrome 浏览器扩展，用来给 AI 写出来的网页界面提修改意见。** 不用再截图配一句「按钮小一点」让 AI 去猜是哪个按钮：按住 <kbd>⌥</kbd> 点一下元素、写一句意见，Redline 把每一处整理成一条 Markdown，带上**源码位置（如 `src/Recipe.jsx:47:42`）**、**组件层级**、**当前样式**和**局部截图**，整轮一起复制到剪贴板。粘贴给 AI，它第一次就能改到对的文件、对的行。

名字取自设计行业的「redlines」：设计师交给工程师、用红笔标满尺寸和修改意见的设计稿。图标是朱砂底上一笔画成的圈，收笔后落一点，源文件和生成脚本在 `design/`。

适用：AI 生成的静态 HTML 稿和原型、任何项目的开发服务（React / Vue / Svelte / 纯 HTML）。不适用：原生 App、图片和 PDF 稿。

## 三步用法

1. **选元素**：按住 <kbd>⌥</kbd> 移动鼠标，鼠标下的元素会高亮，并标出组件名、标签和尺寸；<kbd>⌥</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> 选外层卡片或回到里层。
2. **写意见**：<kbd>⌥</kbd> + 点击打开批注框，写完按 <kbd>Enter</kbd>，页面上留下编号标记。
3. **复制给 AI**：点浮窗里的「复制给 AI」，这一轮所有页面、所有标签页的意见合成一份，粘贴给 Claude Code、Codex、Cursor 或任何对话框即可。

<p align="center">
  <img src="docs/assets/zh-CN/annotate.png" alt="Redline 在 React 菜谱页上的效果：编号标记、选中按钮上的批注框，以及列出每处意见和源码位置的浮窗" width="100%">
</p>

AI 拿到的内容（上图这一轮的真实输出，节选前两处，省去时间和视口两行，截图路径已缩短）：

```markdown
# UI 修改意见（4 处）

请按下面逐条修改。每处附有元素在代码里的位置和截图（红框是选中的元素），改完告诉我每处改了哪个文件。

## 页面：柠檬乳酪松饼 — Pantry

http://localhost:5173/

### 1. RecipeHeader「柠檬乳酪松饼」

**修改意见**：标题太重了，字号降到 40px

- 源码：`src/Recipe.jsx:48:7`（React）
- 组件层级：RecipePage › RecipeHeader
- 元素：`div#root > main.recipe > section.body > div.head > h1.headline`
- 尺寸：372×55，位于页面 (672, 152)
- 当前样式：字体 52px/55.12px 800 · 文字色 rgb(29, 27, 24) · 外边距 14px 0px 12px 0px
- 截图：/Users/you/.redline/shots/2026-12-12/163220-mxk5pj75410f.webp

### 2. RecipeHeader「编辑精选」

**修改意见**：黄色徽标和绿色按钮抢眼，改成浅色描边样式

- 源码：`src/Recipe.jsx:47:42`（React）
- 组件层级：RecipePage › RecipeHeader
- 元素：`main.recipe > section.body > div.head > div.crumb:nth-of-type(1) > span.badge`
- 尺寸：68×25，位于页面 (749, 114)
- 当前样式：字体 12px/18.6px 700 · 文字色 rgb(29, 27, 24) · 背景 rgb(255, 210, 63) · 内边距 3px 10px 3px 10px · 圆角 999px
- 截图：/Users/you/.redline/shots/2026-12-12/163220-mxk5pjeuc1op.webp
```

所有数据只在本机：没有账号、没有服务器、不做统计。一轮批注存在扩展的本地存储里，截图和历史轮次由只用 Python 标准库的本地助手写进 `~/.redline/`。

## 安装（Chrome、Edge、Brave、ego lite 一样）

还没上架 Chrome 应用商店，以「加载已解压的扩展程序」方式安装：

```bash
git clone https://github.com/Tespera/redline.git
cd redline
```

1. 地址栏打开 `chrome://extensions`，右上角打开「开发者模式」。
2. 点「加载已解压的扩展程序」，选本仓库的 `extension/` 目录。
3. 在仓库根目录运行 `./install.sh`，安装本地助手（截图和历史轮次要靠它存到 `~/.redline/`）。可重复运行；`./install.sh --uninstall` 取消注册。从 0.2 升级上来要重新运行一次（设置页会提示）。
4. 要在本地 `file://` 打开的 HTML 稿上用：在扩展详情里打开「允许访问文件网址」。

改了扩展代码后，在 `chrome://extensions` 里点扩展卡片上的刷新按钮，再刷新页面。升级了 Python 后重新运行一次 `./install.sh`（本地助手记的是安装时的 Python 路径）。

## 用法

| 操作 | 作用 |
|---|---|
| 按住 `⌥` 移动鼠标 | 高亮鼠标下的元素，标签显示组件名、元素、尺寸 |
| `⌥` + `↑` / `↓` | 选中外面一层 / 回到里面一层（点到文字但想选整张卡片时用） |
| `⌥` + 点击 | 选中并写批注：Enter 保存，Shift+Enter 换行，Esc 取消；弹层里也能用「外层 / 内层」调整 |
| 点页面上的编号 | 修改或删除这一处 |
| 右下角浮窗「复制给 AI」 | 生成 Markdown 修改意见复制到剪贴板，粘贴给 AI 即可 |
| 双击 `⌥` | 进入批注模式：不用按着 ⌥，鼠标移到哪高亮哪，点击写修改意见，`↑` `↓` 切换层级，可连续标多处；再双击 `⌥` 或按 `Esc` 退出。刷新页面后仍保持。可在设置里关掉 |
| 浮窗上的侧边栏按钮 | 这一次改在侧边栏里看（见下） |
| 侧边栏右上角的齿轮 | 打开设置（浮窗上不放设置入口；没装本地助手时，浮窗提示里的「查看安装方法」会打开侧边栏的设置） |

- 本地页面（localhost、127.0.0.1、`*.local`、`*.test`、`file://`）自动启用；其他网站点一下工具栏里的扩展图标启用。
- **一轮反馈可以跨页面、跨标签页**：在哪个标签页标的都汇总到同一轮，修改意见按页面分组，编号在页面标记、浮窗、侧边栏、修改意见四处一致。浏览器重启后这一轮还在。
- 复制过、之后没再改时，浮窗和侧边栏里的「清空」变成「开始新一轮」；上一轮的修改意见已经存档，可在侧边栏「历史」里找回。
- ⌥+点击会被拦下，不会触发页面上的按钮、链接或下载。

### 浮窗与侧边栏

默认用页面右下角的浮窗。侧边栏是备选：点浮窗上的侧边栏按钮临时切过去，在侧边栏底部点「改用页面浮窗」切回来，都不改默认面板；想让工具栏图标直接打开侧边栏，在设置的「默认面板」里选。侧边栏开着时浮窗自动让位，页面上的编号标记照常显示。浮窗做默认，是因为侧边栏会挤占页面宽度，可能让设计稿换成窄屏布局。

侧边栏比浮窗多的：

<p align="center">
  <img src="docs/assets/zh-CN/side-panel.png" alt="Redline 侧边栏：本轮各处意见带截图缩略图和源码位置，底部有预览和复制给 AI" width="300">
</p>

| 功能 | 说明 |
|---|---|
| 缩略图 | 每处带局部截图缩略图 |
| 跳回原处 | 点一条，切到它所在的标签页（关了就新开），滚到元素并闪几下 |
| 整理 | 悬停时在代码位置那一行出现「修改 / 删除」图标；拖动调整同一页面内的顺序 |
| 预览 | 复制前先看完整的修改意见 |
| 历史 | 以往每轮复制过的修改意见，能查看、再复制；截图过期的会注明。底部「清空历史」（连点两次）删掉以往各轮的记录和它们的截图，本轮不动 |

## 设置

设置在侧边栏里（齿轮进入，「‹ 返回」回到批注列表）；浏览器扩展菜单里的「选项」打开的也是同一份。没装本地助手（或版本太旧）时最上面提示安装步骤；下面分六类：面板与外观（默认面板、浮窗位置、浅色 / 深色、语言）、快捷键（双击 ⌥ 进入批注模式的开关，全部快捷键直接列出）、自动启用的网站（本地页面始终启用，另可加网站）、修改意见格式（开头的话、每处附带哪些信息；实际效果用批注列表底部的「预览」看）、截图与存储（保存位置、WebP / PNG、截图留白、截图和修改意见各保留多久）、关于。

## 界面语言

支持简体中文和英文。默认「跟随系统」：浏览器界面语言是中文（含繁体、港澳台）时显示简体中文，其他语言一律显示英文；浏览器界面语言在 macOS 上默认跟随系统，在浏览器里单独改过时以浏览器为准。也可以在设置的「语言」里固定为某一种。

- 页面上的批注层、侧边栏、设置、提示，以及复制给 AI 的修改意见，都用同一个语言；切换后立即生效，不用刷新页面。
- 「开头的话」没改过时跟着语言换；自己改过的原样保留。
- 安装脚本 `install.sh` 的输出也按系统首选语言显示中文或英文。
- 加一种语言：在 `extension/src/locales/` 里照 `en.js` 写一份文案，在 `i18n.js` 的 `SUPPORTED` 和各处脚本清单里加上它（e2e 会检查各语言的文案键是否一致）。

## 修改意见的格式

每处的小标题只用来指认「是哪个元素」（组件名或标签 + 一小段文字），修改意见单独一行、以「**修改意见**：」（英文为「**Feedback**:」）开头，多行意见用引用块。不把意见直接当标题：意见可能很长、分多行，做标题会被截断或拆散，AI 也容易把标题当成章节名，而不是要执行的要求。

时间按 macOS 系统设置里的时区（由本地助手读取），不按浏览器进程的 TZ 环境变量：从设置了别的 TZ 的进程（如 Claude 会话）里启动的浏览器会继承那个时区。不提供手动设置时区。

## 截图和历史轮次存在哪

浏览器扩展只能往「下载」目录写文件，所以由本地助手（`./install.sh` 安装）写到 `~/.redline/`：

```
~/.redline/
├── shots/2026-12-11/143012-<编号>.webp  截图，拍下即存，默认保留 7 天（格式可改 PNG）
├── rounds/2026-12-11-143012.md          每轮修改意见（按这一轮开始的时间命名），每次复制都更新，默认保留 90 天
├── rounds/2026-12-11-143012.json        这一轮的摘要（条数、第一条、页面、截图），历史列表和清理截图读它，与修改意见的语言无关
├── host/                                本地助手本体（install.sh 复制过来，不要手改）
└── config.json                          保留期，设置页里改，也可手改：{"shot_days": 7, "round_days": 90}
```

- 选 `~/.redline/` 是因为修改意见里每张截图的路径都要给 AI 读，短路径、无空格最稳，也和 `~/.claude`、`~/.codex` 的惯例一致。
- 过期文件由本地助手在被调用时顺带清理（每小时最多一次）。
- 没复制进修改意见就删掉的一处、或清空的一轮，截图当场删除；进过修改意见的截图留到过期，历史轮次还要用；在「历史」里清空时，以往各轮引用的截图一并删除。
- **没装本地助手时**：照常标注和复制，修改意见里截图一行写「无（未安装本地助手……）」，浮窗和侧边栏会提示安装；不会退回到「下载」目录。

## 源码定位的来源

按可靠程度依次尝试，找到即停：

1. 元素或祖先上的定位属性：`data-insp-path`（code-inspector-plugin）、`data-v-inspector`、`data-source-loc`、`data-source`、`data-loc`、`data-locator`。
2. React 开发模式：React 18 及以前读 `_debugSource`；React 19 读 JSX 创建处的调用栈，再经源码映射还原到原始文件行号。组件库（`node_modules`）内部的元素会一路往上找，停在业务代码里调用它的那一行。
3. Vue 开发模式：组件的 `__file`（只有文件，没有行号）。
4. Svelte 开发模式：`__svelte_meta`。
5. 静态页面：页面文件本身；开始标签在源码里唯一时补上行号。

## 页面上下文（可选）

项目想让修改意见带上「当前角色」这类信息，在页面上挂一个函数即可，只在开发模式挂：

```js
if (import.meta.env.DEV) {
  window.__REDLINE_CONTEXT__ = () => ({ 角色: currentRole(), 租户: tenantName() });
}
```

## 结构

| 文件 | 作用 |
|---|---|
| `extension/src/background.js` | 一轮批注的唯一持有者（`chrome.storage.local`），所有改动在这里串行写入；截图排队（浏览器限每秒 2 次）、调用本地助手、侧边栏开关、跨标签页跳转、非本地网站按需注入 |
| `extension/src/core.js` | 页面里的批注层（页面环境，要读 React/Vue 开发期信息）：选元素、写批注、标记、浮窗 |
| `extension/src/bridge.js` | 页面里的中转（隔离环境）：转发核心层的请求、裁剪截图和缩略图、把后台的最新数据推给核心层 |
| `extension/src/panel.*` | 侧边栏 |
| `extension/src/settings.js` | 侧边栏里的设置视图（标记在 `panel.html`，样式在 `panel.css`） |
| `extension/src/sheet.js` | 修改意见的生成、编号规则和设置默认值，后台、页面、侧边栏、设置页共用这一份 |
| `extension/src/i18n.js`、`locales/` | 界面语言：按设置和浏览器界面语言选语言、取文案、填静态界面；每种语言一份文案文件。只注入页面层，不给隔离层（浏览器在同一页面里对扩展的同一个文件只注入一次） |
| `host/redline-host.py` | 本地助手：写截图和修改意见、列出和读取历史轮次、清空历史、按保留期清理。只用 Python 标准库 |
| `install.sh` | 安装本地助手并在已装的 Chrome、Chromium、ego lite、Edge、Brave 里注册 |

`manifest.json` 里有固定的 `key`，扩展 ID 因此固定为 `djffbiddibiioianofchgcodbpilgooh`，不随目录和浏览器变化；本地助手的注册文件按这个 ID 放行。不要删掉或改动这个 `key`。

## 测试

```bash
pnpm install                                              # 测试直接用仓库里的本地助手，不需要先 ./install.sh
pnpm fixture:react                                        # 另开一个终端：React 19 示例页，5199 端口
python3 -m http.server 5198 --bind 127.0.0.1 -d tests/fixtures/static   # 再开一个：静态稿，5198 端口
python3 tests/e2e.py /tmp/redline-e2e                     # 在 Chromium 里加载扩展跑完整流程
REDLINE_BROWSER="/Applications/ego lite.app/Contents/MacOS/ego lite" python3 tests/e2e.py /tmp/redline-e2e-ego   # 在 ego lite 里跑
```

测试用临时的浏览器配置和临时的落盘目录（`REDLINE_HOME`），不碰 `~/.redline` 里的真实数据。覆盖：源码定位（React 19、组件库内部元素、静态稿）、⌥↑ 换层级、截图即存、复制与存档、刷新后找回标记、跨标签页汇总与跳转、侧边栏（缩略图、改措辞、拖动排序及跨页面拦截、预览、复制、历史、开始新一轮）、删除未复制的一处时清掉截图、保留期清理、清空历史、没装本地助手时的降级、从浮窗打开侧边栏、切换到英文（界面、修改意见、历史列表、本地助手报错）、中英文案键一致、旧记录的兼容。

## 外观

批注界面跟随系统的浅色 / 深色设置，不跟页面主题走（它是浏览器工具，不属于设计稿本身）。按钮统一为全圆角胶囊形；浮窗和批注框是 8px 小圆角。图标统一用线性图标（Lucide 风格）。

改图标：`python3 design/make_icon.py && python3 design/render_icons.py`。16、32 像素用笔画等宽的简化版（`icon-small.svg`），48、128 像素用毛笔版（`icon.svg`）。

宣传图和 README 截图都来自真实运行：`python3 design/promo/capture.py && python3 design/promo/render.py`。

## 常见问题

**怎么把界面修改意见准确地告诉 Claude Code（或 Codex、Cursor）？**
本地跑起项目，用 Redline 在页面上逐处点选、写意见，点「复制给 AI」后粘贴给 AI。每一处都已带上文件和行号，AI 直接改，不用再搜。

**支持哪些框架？**
任何网页都能批注。React、Vue、Svelte 的开发模式（如 Vite 开发服务）和静态 HTML 能定位到源码；没有源码信息的生产构建，仍然带元素路径、当前样式和截图。

**会把代码或截图传到网上吗？**
不会。扩展只读取你正在批注的页面（和它的源码映射），通过 Chrome 原生消息与本机的本地助手通信。

**有英文界面吗？**
有。默认跟随浏览器界面语言（macOS 上即系统语言）：中文环境显示简体中文，其他显示英文，复制给 AI 的修改意见也用同一个语言。可在设置的「语言」里手动切换。

**Windows 和 Linux 能用吗？**
扩展本身在任何 Chromium 系浏览器里都能用；本地助手的安装脚本目前只支持 macOS，其他系统上照常批注和复制，只是不保存截图。

**和截图标注工具有什么区别？**
截图标注只给 AI 一张图；Redline 给的是元素的「身份」：文件、行号、组件层级、当前样式，再加上截图。AI 要改代码，需要的是前者。

## 许可

[MIT](LICENSE)
