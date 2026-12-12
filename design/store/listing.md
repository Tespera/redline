# Chrome 应用商店上架信息

商店后台的「商品详情」「隐私权」两页照这里填写。改了这里要同步改后台，反之亦然。
后台地址：https://chrome.google.com/webstore/devconsole （发布者账号是仓库所有者的个人 Google 账号），商品 ID `jhckmdhngcnndhnppleeeopfidepjgge`。

- 类别：Developer Tools（开发者工具）
- 首页网址：https://github.com/Tespera/redline
- 支持信息页面网址：https://github.com/Tespera/redline/issues
- 隐私权政策网址：https://github.com/Tespera/redline/blob/main/PRIVACY.md
- 图片：`python3 design/store/render.py` 生成到 design/store/out/

## 说明 · en

Redline turns UI review into one feedback sheet your AI coding agent can act on.

Hold ⌥ (Alt) and click any element on the page you are building, write what should change, and repeat for every spot. When you are done, click "Copy for AI" and paste the sheet into Claude Code, Codex, Cursor or any chat. Each note tells the agent exactly where to look:

• Source location: the file and line that renders the element (React, Vue, Svelte; plain HTML falls back to a precise selector)
• Component chain, size and current computed styles
• A cropped screenshot with the element outlined

HOW IT WORKS
• Hold ⌥ to highlight elements, ⌥ + click to write a note. Use ↑ / ↓ to move to the parent or child element.
• Double-tap ⌥ to enter annotation mode, so you don't have to hold the key.
• Batch mode: keep picking and writing; every note joins the current round.
• Review all notes in a floating panel or in Chrome's side panel. Past rounds stay in History.

PRIVATE BY DESIGN
• No account, no server, no analytics. Nothing leaves your computer.
• Runs automatically only on local development addresses (localhost, 127.0.0.1, *.local, *.test). On any other site it stays off until you click the toolbar button.

SCREENSHOTS AND HISTORY (OPTIONAL, macOS)
Screenshots are saved to ~/.redline/ by a small local helper so your AI agent can open them by path. Install it once: clone https://github.com/Tespera/redline and run ./install.sh. Without it you can still annotate and copy, just without screenshots.

Interface in English and Simplified Chinese, following your browser language. Open source under the MIT license.

## 说明 · zh-CN

Redline 把界面走查变成一份 AI 能直接照着改的修改意见。

在正在开发的页面上按住 ⌥（Alt）点选任意元素，写下要怎么改，每处一条。写完点「复制给 AI」，粘贴到 Claude Code、Codex、Cursor 或任意对话里。每条意见都告诉 AI 该去哪里改：

• 源码位置：渲染这个元素的文件和行号（支持 React、Vue、Svelte；纯 HTML 给出精确的选择器）
• 组件层级、尺寸和当前样式
• 局部截图，红框标出选中的元素

怎么用
• 按住 ⌥ 高亮元素，⌥ + 点击写修改意见；↑ / ↓ 切换到父元素或子元素。
• 双击 ⌥ 进入批注模式，不用一直按着。
• 批量模式：连续点选、连续写，所有意见归入本轮。
• 在浮动面板或 Chrome 侧边栏里查看全部意见，往期记录保存在「历史」里。

数据只留在本机
• 无需账号，没有服务器，不做统计。任何数据都不会离开你的电脑。
• 只在本地开发地址（localhost、127.0.0.1、*.local、*.test）自动启用；其他网站默认不启用，点工具栏图标才启用。

截图和历史记录（可选，macOS）
截图由一个小小的本地助手保存到 ~/.redline/，AI 按路径就能打开。只需安装一次：克隆 https://github.com/Tespera/redline 后运行 ./install.sh。不装也能批注和复制，只是没有截图。

界面支持简体中文和英文，跟随浏览器语言。MIT 协议开源。

## 隐私权

单一用途（Single purpose）：
Annotate elements on web pages you are building and copy the notes, with each element's source location, styles and a screenshot, as one feedback sheet for an AI coding agent.

权限理由：
- activeTab：Lets the user turn Redline on for the current tab by clicking the toolbar button, on sites outside the local development addresses where it runs automatically.
- scripting：Injects the element picker and note editor into the page the user is reviewing, after the user enables Redline on that site.
- tabs：Captures the visible tab to crop a screenshot of the selected element, and reads the tab's URL and title to label which page each note belongs to.
- storage：Keeps the current notes, thumbnails and settings in local extension storage on the user's device.
- sidePanel：Shows the list of notes in Chrome's side panel as an alternative to the floating panel.
- nativeMessaging：Talks to the optional local helper (installed by the user with install.sh) that saves screenshots and past feedback sheets to ~/.redline/ on the user's computer.
- 主机权限（<all_urls>）：Content scripts run automatically only on local development addresses (localhost, 127.0.0.1, *.local, *.test, file://). Broad host access is needed so the user can enable Redline on any other site they are reviewing, such as a staging or preview deployment, and so the extension can capture screenshots there. Nothing is collected or sent anywhere.
- 远程代码：否。All code ships in the package.

数据使用：只勾「网站内容」。Google 的用户数据政策规定，读取页面内容、截图即使只在本机处理也要申报（User Data FAQ 第 3、4 条）；其余各项都不涉及。三项承诺全勾：不出售或转让给第三方、不用于与单一用途无关的目的、不用于信用评估或贷款。

## 测试说明（只给审核团队看，上限 500 字符）

No login needed. 1) Open any page (e.g. https://example.com) and click the Redline toolbar icon to enable it there; localhost is enabled automatically. 2) Hold Option/Alt and hover to highlight elements; Option/Alt+click one, type a note, press Enter. 3) Add a few notes, then click "Copy for AI" in the floating panel: the clipboard now holds a Markdown feedback sheet. Screenshots need the optional macOS helper (./install.sh in the GitHub repo); everything else works without it.
