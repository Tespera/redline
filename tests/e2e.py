"""端到端测试：在 Chromium 里加载扩展，走完「⌥ 选元素 → 写批注 → 跨标签页 → 侧边栏整理 → 复制反馈单 → 历史轮次」，
最后切到英文再验一遍界面、修改意见和历史列表。前面的断言按中文写，所以开头把语言固定为简体中文（不受本机系统语言影响）。

前提：
- React 示例页在 5199 端口、静态稿在 5198 端口已启动（见 README「测试」）；
- 本地助手直接用仓库里的 host/redline-host.py（测试自己写启动脚本和注册文件），不依赖 ./install.sh。
  未品牌化的 Chromium 在「当前用户数据目录/NativeMessagingHosts/」里找本地组件，所以测试把注册文件写进临时配置目录；
  再用 REDLINE_HOME 把落盘目录换成临时目录，不碰 ~/.redline 里的真实数据。
用法：python3 tests/e2e.py [产物目录]
      REDLINE_BROWSER=<浏览器可执行文件> python3 tests/e2e.py   换成别的 Chromium 系浏览器跑（如 ego lite）
"""
import base64
import datetime
import hashlib
import json
import re
import os
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp(prefix="redline-e2e-"))
OUT.mkdir(parents=True, exist_ok=True)
HOME = Path(tempfile.mkdtemp(prefix="redline-home-"))

key = json.loads((EXT / "manifest.json").read_text())["key"]
EXT_ID = "".join(chr(ord("a") + int(c, 16)) for c in hashlib.sha256(base64.b64decode(key)).hexdigest()[:32])
PANEL = f"chrome-extension://{EXT_ID}/src/panel.html"
OPTIONS = f"chrome-extension://{EXT_ID}/src/panel.html?page=settings"
# 系统时区（/etc/localtime）。测试故意让浏览器带上 TZ=America/Los_Angeles，验证 Redline 不受它影响。
from zoneinfo import ZoneInfo
SYS_TZ = os.readlink("/etc/localtime").split("zoneinfo/", 1)[1]
SR = "document.querySelector('redline-root').shadowRoot"

failures = []


def check(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond:
        failures.append(msg)


def center(page, selector):
    box = page.locator(selector).first.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def pop_src(page):
    page.wait_for_function(f"() => {SR}.querySelector('.pop .src').dataset.state === 'done'", timeout=8000)
    return page.evaluate(f"{SR}.querySelector('.pop .src').textContent")


def annotate(page, selector, note, ups=0):
    x, y = center(page, selector)
    page.mouse.move(x - 1, y - 1)
    page.keyboard.down("Alt")
    page.mouse.move(x, y)
    for _ in range(ups):
        page.keyboard.press("ArrowUp")  # ⌥ 仍按着
    label = page.evaluate(f"{SR}.querySelector('.label').textContent")
    page.mouse.down()
    page.mouse.up()
    page.keyboard.up("Alt")
    page.wait_for_selector("redline-root >> .pop:not([hidden])", timeout=3000)
    src = pop_src(page)
    before = page.evaluate("window.__redline.items().length")
    page.locator("redline-root >> .pop textarea").fill(note)
    page.locator("redline-root >> .pop textarea").press("Enter")
    page.wait_for_function(
        f"() => {{ const xs = window.__redline.items(); const it = xs.find(x => x.note === {json.dumps(note)}); return xs.length > {before} && it && it.source && it.shot }}",
        timeout=10000,
    )
    item = page.evaluate(f"window.__redline.items().find(x => x.note === {json.dumps(note)})")
    return label, src, item


def export(page):
    page.evaluate("window.__redlineLastSheet = null")
    page.locator("redline-root >> .copy").click()
    page.wait_for_function("() => window.__redlineLastSheet", timeout=30000)
    return page.evaluate("window.__redlineLastSheet"), page.evaluate("navigator.clipboard.readText()")


def shot_paths(sheet):
    return [l.split("截图：", 1)[1] for l in sheet.splitlines() if l.startswith("- 截图：/")]


def flashing(page):
    return page.evaluate(f"{SR}.querySelector('.flash').style.display === 'block'")


with sync_playwright() as p:
    profile = tempfile.mkdtemp(prefix="redline-profile-")
    # 用仓库里的本地助手，而不是 ~/.redline/host 下已安装的副本：测的是这次改的代码。
    launcher = Path(profile) / "redline-host"
    launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" -I "{Path(__file__).resolve().parent.parent / "host" / "redline-host.py"}" "$@"\n')
    launcher.chmod(0o755)
    (Path(profile) / "NativeMessagingHosts").mkdir()
    (Path(profile) / "NativeMessagingHosts" / "com.redline.host.json").write_text(json.dumps({
        "name": "com.redline.host", "description": "test", "path": str(launcher), "type": "stdio",
        "allowed_origins": [f"chrome-extension://{EXT_ID}/"],
    }))
    ctx = p.chromium.launch_persistent_context(
        profile,
        **({"executable_path": os.environ["REDLINE_BROWSER"]} if os.environ.get("REDLINE_BROWSER") else {"channel": "chromium"}),
        headless=True,
        viewport={"width": 1280, "height": 800},
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}", "--host-resolver-rules=MAP design.redline-e2e.example 127.0.0.1"],
        env={**os.environ, "REDLINE_HOME": str(HOME), "TZ": "America/Los_Angeles"},
    )
    for origin in ("http://localhost:5199", "http://127.0.0.1:5198"):
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=origin)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")

    print("扩展与本地组件")
    check(sw.url.startswith(f"chrome-extension://{EXT_ID}/"), f"固定 key 生效，扩展 ID 为 {EXT_ID}")
    host = sw.evaluate("checkHost()")
    check(host.get("ok") and host.get("root") == str(HOME), f"本地助手可用，落盘目录是测试目录：{host}")
    check(host.get("systemTz") == SYS_TZ, f"读到的是系统时区而不是继承来的 TZ：{host.get('systemTz')}")
    check(host.get("outdated") is False, f"仓库里的本地助手版本够新，不提示更新：{host.get('version')}")
    sw.evaluate("chrome.storage.local.set({ settings: { language: 'zh-CN' } })")

    # ── React 19 + Vite 开发页 ──
    print("React 19 开发页")
    page = ctx.new_page()
    page.goto("http://localhost:5199/")
    page.wait_for_function("() => window.__redline && document.querySelector('.footer')")
    page.wait_for_timeout(500)

    label, src, item = annotate(page, "h1.page-title", "标题字号太大，改成 20px")
    check("App" in label and "h1" in label, f"悬停标签含组件名和标签：{label}")
    check(src.startswith("src/App.jsx:16"), f"标题定位到 App.jsx 第 16 行：{src}")
    shot = item["shot"].get("path", "")
    check(shot.startswith(str(HOME / "shots")) and Path(shot).exists(), f"截图一拍下就存进 shots/<日期>/：{shot}")
    check(shot.endswith(".webp") and Path(shot).read_bytes()[8:12] == b"WEBP", "截图默认存为 WebP")
    now_sys = datetime.datetime.now(ZoneInfo(SYS_TZ))
    check(Path(shot).parent.name == now_sys.strftime("%Y-%m-%d") and abs(int(Path(shot).name[:2]) - now_sys.hour) in (0, 1, 23),
          f"截图文件名按系统时区（{SYS_TZ}）：{Path(shot).name}")

    label, src, item = annotate(page, ".btn-primary .btn-inner", "保存按钮和取消按钮间距太小", ups=1)
    check("button" in label and "外 1 层" in label, f"⌥↑ 后选中外层 button：{label}")
    check(src.startswith("src/Button.jsx:8"), f"button 定位到 Button.jsx 第 8 行：{src}")
    check(item["target"]["components"][-2:] == ["Footer", "Button"], f"组件层级：{item['target']['components']}")

    label, src, item = annotate(page, ".footer", "底部操作区要右对齐")
    check(src.startswith("src/App.jsx:6"), f"footer 定位到 App.jsx 第 6 行：{src}")

    label, src, item = annotate(page, ".fake-label", "组件库按钮：文案改成「提交」")
    check(src.startswith("src/App.jsx:20"), f"组件库内部元素定位到业务代码 App.jsx 第 20 行：{src}")

    page.screenshot(path=str(OUT / "react-markers.png"))
    sheet, clip = export(page)
    check(clip == sheet, "反馈单已写进剪贴板")
    check(sheet.count("### ") == 4 and "src/Button.jsx:8" in sheet, "修改意见包含 4 处和源码位置")
    check("### 1. App「项目详情」\n\n**修改意见**：标题字号太大，改成 20px" in sheet, "小标题指认元素，修改意见单独一行")
    check(f"（{SYS_TZ}）" in sheet and now_sys.strftime("%Y-%m-%d %H:") in sheet, "时间按系统时区并注明时区")
    check(sheet.splitlines()[2].startswith("请按下面逐条修改"), "开头带默认的「开头的话」")
    shots = shot_paths(sheet)
    check(len(shots) == 4 and all(Path(s).exists() for s in shots), f"4 张截图路径都有效：{shots[:1]}")
    rid = page.evaluate("window.__redline.round().id")
    check((HOME / "rounds" / f"{rid}.md").read_text() == sheet, f"反馈单存档到 rounds/{rid}.md")
    meta = json.loads((HOME / "rounds" / f"{rid}.json").read_text())
    check(meta.get("count") == 4 and meta.get("first") == "标题字号太大，改成 20px" and sorted(meta.get("shots")) == sorted(shots),
          f"同时存下这一轮的摘要（条数、第一条、截图）：{ {k: meta.get(k) for k in ('count', 'first')} }")
    sheet_again, _ = export(page)
    check(shot_paths(sheet_again) == shots, "再复制一次路径不变，不重复保存")
    (OUT / "react-sheet.md").write_text(sheet)

    page.reload()
    page.wait_for_function("() => window.__redline && document.querySelector('.footer')")
    page.wait_for_timeout(800)
    markers = page.evaluate(f"[...{SR}.querySelectorAll('.marker')].filter(m => m.style.display !== 'none').length")
    check(markers == 4, f"刷新后 4 个标记都找回：{markers}")

    # ── 静态 HTML 稿，另一个标签页 ──
    print("跨标签页")
    page2 = ctx.new_page()
    downloads = []
    page2.on("download", lambda d: downloads.append(d))
    page2.goto("http://127.0.0.1:5198/index.html")
    page2.wait_for_function("() => window.__redline && window.__redline.items().length === 4")
    check(True, "新标签页里能看到上一个标签页的 4 处批注")
    label, src, item = annotate(page2, ".btn.primary", "主按钮颜色太跳，换成品牌色")
    check(src == "index.html:22", f"静态稿定位到 index.html 第 22 行：{src}")
    annotate(page2, "a.download", "这个链接不需要")
    page2.wait_for_timeout(300)
    check(not downloads, "⌥+点击下载链接没有触发下载")
    page2.evaluate("window.__redline.togglePanel()")
    rows = page2.evaluate(f"[...{SR}.querySelectorAll('.item')].map(r => [r.querySelector('.no').textContent, r.querySelector('.no').classList.contains('away')])")
    check(len(rows) == 6 and [r[1] for r in rows] == [True] * 4 + [False] * 2, f"浮窗列出 6 处，其他页面的 4 处置灰：{rows}")
    page.wait_for_function(f"() => {SR}.querySelectorAll('.marker').length === 4")
    check(page.evaluate("window.__redline.items().length") == 6, "第一个标签页也同步到 6 处")
    page2.locator(f"redline-root >> .item >> nth=0").click()
    page.wait_for_function(f"() => {SR}.querySelector('.flash').style.display === 'block'", timeout=8000)
    check(True, "在浮窗里点其他页面的一处，跳到那个标签页并闪烁元素")
    page2.bring_to_front()
    sheet2, clip2 = export(page2)
    check(sheet2.count("## 页面 ") == 2 and sheet2.count("### ") == 6 and "index.html:22" in sheet2, "修改意见按页面分两组、共 6 处")
    (OUT / "cross-tab-sheet.md").write_text(sheet2)
    page2.screenshot(path=str(OUT / "static-float.png"))

    # ── 侧边栏（作为普通标签页打开同一个页面来测；真实侧边栏是同一份代码） ──
    print("侧边栏")
    panel = ctx.new_page()
    panel.set_viewport_size({"width": 380, "height": 800})
    panel.goto(PANEL)
    panel.wait_for_function("() => document.querySelectorAll('.item').length === 6")
    thumbs = panel.evaluate("[...document.querySelectorAll('.item .thumb')].filter(t => !t.hidden && t.style.backgroundImage.startsWith('url(\"data:image/jpeg')).length")
    check(thumbs == 6, f"每处都有缩略图：{thumbs}")
    check(panel.evaluate("document.querySelector('.hostTip').hidden"), "本地组件已装，不显示安装提示")
    page2.wait_for_function(f"() => !{SR}.querySelector('.panel').classList.contains('show')")
    check(page2.evaluate(f"{SR}.querySelectorAll('.marker').length") == 2, "侧边栏打开时页面浮窗让位，标记仍在")
    panel.screenshot(path=str(OUT / "panel-round.png"))

    first = panel.locator(".item").nth(0)
    first.hover()
    first.locator(".edit").click()
    panel.locator(".item textarea").fill("标题字号改成 20px，字重 600")
    panel.locator(".item textarea").press("Enter")
    page.wait_for_function("() => window.__redline.items()[0].note === '标题字号改成 20px，字重 600'")
    check(True, "在侧边栏改措辞，页面里同步更新")

    ids = panel.evaluate("[...document.querySelectorAll('.item')].map(x => x.dataset.id)")
    panel.locator(".item").nth(1).drag_to(panel.locator(".item").nth(0), target_position={"x": 20, "y": 4})
    panel.wait_for_function(f"() => document.querySelector('.item').dataset.id === {json.dumps(ids[1])}", timeout=3000)
    order = panel.evaluate("[...document.querySelectorAll('.item')].map(x => x.dataset.id)")
    check(order[:2] == [ids[1], ids[0]] and order[2:] == ids[2:], "拖动把第 2 处排到第 1 位，编号随之变化")
    panel.locator(".item").nth(0).drag_to(panel.locator(".item").nth(5), target_position={"x": 20, "y": 30})
    panel.wait_for_timeout(500)
    check(panel.evaluate("[...document.querySelectorAll('.item')].map(x => x.dataset.id)") == order, "不能拖到别的页面的分组里")

    page2.evaluate(f"{SR}.querySelector('.flash').style.display = 'none'")
    panel.locator(".item").nth(5).locator(".note").click()
    page2.wait_for_function(f"() => {SR}.querySelector('.flash').style.display === 'block'", timeout=8000)
    check(True, "点侧边栏里的一处，切到所在标签页并闪烁元素")
    panel.bring_to_front()
    row = panel.locator(".item").nth(0)
    row.hover()
    nb, ab = row.locator(".note").bounding_box(), row.locator(".acts").bounding_box()
    check(ab["y"] >= nb["y"] + nb["height"] - 1, f"「修改 / 删除」在代码位置那一行，不压在意见文字上：意见 {nb}，按钮 {ab}")

    panel.bring_to_front()
    panel.locator(".preview").click()
    md = panel.locator("[data-view=preview] .md").text_content()
    check(md.startswith("# UI 修改意见（6 处）") and "### 1. Button「保存」\n\n**修改意见**：保存按钮和取消按钮间距太小" in md, "预览里是按新顺序生成的修改意见")
    panel.locator("footer .row[data-for=preview] .copy").click()
    panel.wait_for_function("() => window.__redlineLastSheet")
    check(page.evaluate("navigator.clipboard.readText()") == panel.evaluate("window.__redlineLastSheet"), "侧边栏复制反馈单写进剪贴板")

    panel.locator(".tab[data-tab=history]").click()
    panel.wait_for_function("() => document.querySelectorAll('.round-row').length >= 1")
    panel.locator(".round-row").first.click()
    panel.wait_for_selector("[data-view=round-detail]:not([hidden])")
    hist = panel.locator("[data-view=round-detail] .md").text_content()
    check(hist.startswith("# UI 修改意见（6 处）"), "历史能打开，内容是最近一次复制的修改意见")
    panel.screenshot(path=str(OUT / "panel-history.png"))

    panel.locator(".tab[data-tab=round]").click()
    check(panel.locator(".clear").text_content() == "开始新一轮", "复制过且没再改时，按钮是「开始新一轮」")
    panel.locator(".clear").click()
    panel.wait_for_function("() => document.querySelectorAll('.item').length === 0")
    check(all(Path(s).exists() for s in shots), "开始新一轮后，已进过反馈单的截图保留")
    left = sw.evaluate("chrome.storage.local.get(null).then(all => Object.keys(all).filter(k => k.startsWith('thumb:')).length)")
    check(left == 0, "开始新一轮后缩略图清空")

    # 没复制过就删掉的一处，截图文件一并删掉
    _, _, item = annotate(page2, ".card h2", "临时一条")
    tmp_shot = item["shot"]["path"]
    panel.wait_for_function("() => document.querySelectorAll('.item').length === 1")
    panel.locator(".item").hover()
    panel.locator(".item .del").click()
    panel.wait_for_function("() => document.querySelectorAll('.item').length === 0")
    time.sleep(0.5)
    check(not Path(tmp_shot).exists(), "没复制过就删掉的一处，截图文件一并删除")
    panel.close()
    page2.wait_for_timeout(300)

    # ── 保留期清理 ──
    print("本地组件")
    old_shot = HOME / "shots" / "2000-01-01" / "000000-old.png"
    old_shot.parent.mkdir(parents=True, exist_ok=True)
    old_shot.write_bytes(b"\x89PNG")
    old_round = HOME / "rounds" / "2000-01-01-000000.md"
    old_round.write_text("# UI 批注反馈（1 处）\n")
    ten_days, hundred_days = time.time() - 10 * 86400, time.time() - 100 * 86400
    os.utime(old_shot, (ten_days, ten_days))
    os.utime(old_round, (hundred_days, hundred_days))
    (HOME / ".pruned").unlink(missing_ok=True)
    sw.evaluate("checkHost()")
    check(not old_shot.exists() and not old_shot.parent.exists(), "超过 7 天的截图和空的日期文件夹被清理")
    check(not old_round.exists() and (HOME / "rounds" / f"{rid}.md").exists(), "超过 90 天的反馈单被清理，新的保留")

    # ── 清空历史 ──
    print("清空历史")
    past_shots = [Path(s) for s in re.findall(r"^- 截图：(/.+\.(?:png|webp))$", (HOME / "rounds" / f"{rid}.md").read_text(), re.M)]
    stray = HOME / "shots" / "2099-01-01" / "000000-stray.webp"  # 不属于任何一轮的截图不该被动到
    stray.parent.mkdir(parents=True, exist_ok=True)
    stray.write_bytes(b"RIFF")
    hp = ctx.new_page()
    hp.set_viewport_size({"width": 360, "height": 760})
    hp.goto(PANEL)
    hp.locator(".tab[data-tab=history]").click()
    hp.wait_for_function("() => document.querySelectorAll('.round-row').length >= 1")
    btn = hp.locator(".clear-history")
    btn.click()
    check(btn.text_content() == "再点一次清空" and (HOME / "rounds" / f"{rid}.md").exists(), "清空历史要点两次，点一次不删")
    btn.click()
    hp.wait_for_function("() => !document.querySelector('[data-view=history] .empty').hidden")
    check(not list((HOME / "rounds").glob("*.md")), "以往各轮的记录都删掉了")
    check(past_shots and not any(p.exists() for p in past_shots) and stray.exists(),
          f"只删这些轮次引用的 {len(past_shots)} 张截图，别的截图不动")
    check(btn.is_hidden(), "清空后按钮隐藏")
    hp.close()
    stray.unlink()

    # ── 没装本地组件时的降级 ──
    print("未装本地组件")
    sw.evaluate("globalThis.redline.hostName = 'com.redline.not_installed'; checkHost()")
    page2.reload()
    page2.wait_for_function("() => window.__redline")
    _, _, item = annotate(page2, ".btn.primary", "没有组件时也能复制")
    check("未安装 Redline 本地助手" in item["shot"].get("error", ""), f"截图标记为未保存：{item['shot']}")
    tip = page2.evaluate(f"(() => {{ const t = {SR}.querySelector('.hostTip'); return t.hidden ? '' : t.textContent }})()")
    check("查看安装方法" in tip, f"浮窗提示安装本地助手：{tip}")
    sheet3, clip3 = export(page2)
    check(clip3 == sheet3 and "- 截图：无（未安装 Redline 本地助手" in sheet3, "照常复制，截图一行写明原因")
    check(not downloads, "没有退回到「下载」目录")
    page2.screenshot(path=str(OUT / "no-host.png"))
    if not page2.evaluate(f"{SR}.querySelector('.panel').classList.contains('open')"):
        page2.evaluate("window.__redline.togglePanel()")
    page2.locator("redline-root >> .hostTip a").click()
    page2.wait_for_timeout(1200)
    st = sw.evaluate("chrome.storage.local.get(['ui', 'panelRequest'])")
    check(len(st["ui"]["sideWindows"]) == 1 and st["ui"]["preferred"] == "float",
          f"浮窗里点「查看安装方法」打开侧边栏，默认面板仍是浮窗：{st['ui']}")
    check("panelRequest" not in st, "侧边栏收到「显示设置」的请求并已处理")
    sw.evaluate("""(async () => {
      for (const w of (await chrome.storage.local.get('ui')).ui.sideWindows) await chrome.sidePanel.close({ windowId: w }).catch(() => {});
    })()""")
    page2.wait_for_timeout(600)
    sw.evaluate("globalThis.redline.hostName = 'com.redline.host'; checkHost()")

    # ── 从浮窗切到侧边栏 ──
    print("浮窗 → 侧边栏")
    page2.evaluate("window.__redline.togglePanel()") if not page2.evaluate(f"{SR}.querySelector('.panel').classList.contains('open')") else None
    page2.locator("redline-root >> .side").click()
    page2.wait_for_timeout(800)
    ui = sw.evaluate("chrome.storage.local.get('ui').then(x => x.ui)")
    check(ui.get("preferred") == "float", f"从浮窗打开侧边栏只是这一次，默认面板仍是浮窗：{ui}")
    check(len(ui.get("sideWindows", [])) == 1, f"侧边栏已在当前窗口打开：{ui.get('sideWindows')}")
    page2.wait_for_function(f"() => !{SR}.querySelector('.panel').classList.contains('show')")
    check(True, "侧边栏打开后页面浮窗让位")

    # ── 批注模式（双击 ⌥） ──
    print("批注模式")
    sw.evaluate("""(async () => {
      const ui = (await chrome.storage.local.get('ui')).ui;
      for (const w of ui.sideWindows) await chrome.sidePanel.close({ windowId: w }).catch(() => {});
      await setUi({ preferred: 'float' });
    })()""")
    page2.wait_for_timeout(600)
    check(sw.evaluate("chrome.storage.local.get('ui').then(x => x.ui.sideWindows.length)") == 0, "（准备）关掉侧边栏、默认面板改回浮窗")

    def double_alt(pg):
        for _ in range(2):
            pg.keyboard.down("Alt"); pg.wait_for_timeout(40); pg.keyboard.up("Alt"); pg.wait_for_timeout(80)
    page2.bring_to_front()
    page2.mouse.move(5, 790)
    n0 = page2.evaluate("window.__redline.items().length")
    double_alt(page2)
    page2.wait_for_timeout(200)
    check(page2.evaluate("window.__redline.annotating()") and page2.evaluate(f"!{SR}.querySelector('.modebar').hidden"),
          "双击 ⌥ 进入批注模式，底部显示提示条")
    x, y = center(page2, ".card h2")
    page2.mouse.move(x - 2, y - 2); page2.mouse.move(x, y)
    lbl = page2.evaluate(f"{SR}.querySelector('.label').textContent")
    check("h2" in lbl, f"不按 ⌥，鼠标移到元素上就高亮：{lbl}")
    page2.keyboard.press("ArrowUp")
    lbl = page2.evaluate(f"{SR}.querySelector('.label').textContent")
    check("向外 1 层" in lbl, f"批注模式里直接按 ↑ 切换到外层：{lbl}")
    page2.keyboard.press("ArrowDown")
    page2.mouse.click(x, y)
    page2.wait_for_selector("redline-root >> .pop:not([hidden])", timeout=3000)
    page2.locator("redline-root >> .pop textarea").fill("批注模式下写的一条")
    page2.locator("redline-root >> .pop textarea").press("Enter")
    page2.wait_for_function(f"() => window.__redline.items().length === {n0 + 1}")
    check(page2.evaluate("window.__redline.annotating()"), "写完一条仍在批注模式里，可以接着标")
    x, y = center(page2, "a.download")
    page2.mouse.move(x - 2, y - 2); page2.mouse.move(x, y)
    page2.mouse.click(x, y)
    page2.wait_for_selector("redline-root >> .pop:not([hidden])", timeout=3000)
    page2.wait_for_timeout(300)
    check(not downloads and page2.url.endswith("/index.html"), "批注模式里点链接不会跳转或下载，而是打开批注框")
    page2.keyboard.press("Escape")
    page2.wait_for_timeout(100)
    check(page2.evaluate("window.__redline.annotating()"), "第一次 Esc 只关闭批注框")
    page2.keyboard.press("Escape")
    page2.wait_for_timeout(100)
    check(not page2.evaluate("window.__redline.annotating()") and page2.evaluate(f"{SR}.querySelector('.modebar').hidden"), "再按 Esc 退出批注模式")
    double_alt(page2)
    page2.reload()
    page2.wait_for_function("() => window.__redline")
    page2.wait_for_timeout(300)
    check(page2.evaluate("window.__redline.annotating()"), "刷新页面后仍在批注模式里")
    double_alt(page2)
    page2.wait_for_timeout(200)
    check(not page2.evaluate("window.__redline.annotating()"), "再双击 ⌥ 退出批注模式")

    # ── 设置 ──
    print("设置")
    page2.bring_to_front()
    if not page2.evaluate(f"{SR}.querySelector('.panel').classList.contains('show')"):
        page2.evaluate("window.__redline.togglePanel()")
    check(page2.evaluate(f"!{SR}.querySelector('.gear')"), "浮窗上不放设置按钮")

    side = ctx.new_page()
    side.set_viewport_size({"width": 360, "height": 760})
    side.goto(PANEL)
    side.wait_for_selector(".tab.on")
    side.locator(".gear").click()
    side.wait_for_selector("[data-view=settings]:not([hidden])")
    check(side.locator(".sgroup").count() == 6, "侧边栏里点齿轮进入设置，分 6 类")
    side.screenshot(path=str(OUT / "panel-settings.png"))
    side.locator(".settings .back").click()
    check(side.locator("[data-view=round]").is_visible(), "设置里点返回回到本轮")
    side.close()
    page2.wait_for_timeout(800)  # 关掉后长连接断开、记录更新是异步的，等它稳定再比较

    side_before = sw.evaluate("chrome.storage.local.get('ui').then(x => x.ui.sideWindows.length)")
    with ctx.expect_page() as info:
        sw.evaluate("chrome.runtime.openOptionsPage()")
    opt = info.value
    opt.wait_for_load_state()
    check("page=settings" in opt.url, f"扩展菜单的「选项」打开同一份设置：{opt.url}")
    opt.wait_for_selector(".seg[data-key=theme] button.on")
    check(opt.evaluate("getComputedStyle(document.querySelector('header')).display") == "none", "单独打开时只显示设置")
    opt.locator(".seg[data-key=theme] button[data-v=light]").click()
    opt.locator(".seg[data-key=floatCorner] button[data-v=left]").click()
    opt.locator(".chips button[data-k=styles]").click()
    opt.locator(".seg[data-key=shotDays] button[data-v='14']").click()
    opt.wait_for_timeout(500)
    fields = sw.evaluate("chrome.storage.local.get('settings').then(x => x.settings.fields)")
    check(fields.get("styles") is False and fields.get("source") is True, f"关掉「当前样式」写进设置：{fields}")
    check(opt.locator(".settings .saved .path").text_content() == str(HOME) and opt.locator(".settings .helper").is_hidden(),
          "本地助手已装时只在「截图与存储」里显示保存位置")
    check(json.loads((HOME / "config.json").read_text()).get("shot_days") == 14, "截图保留期写进本地助手的配置")
    opt.locator("[data-key=sites]").fill("design.redline-e2e.example")
    opt.locator("[data-key=sites]").blur()
    opt.wait_for_timeout(600)
    opt.screenshot(path=str(OUT / "options.png"), full_page=True)
    opt.wait_for_timeout(800)
    check(sw.evaluate("chrome.storage.local.get('ui').then(x => x.ui.sideWindows.length)") == side_before, "单独打开的设置页不算「开着侧边栏」")
    page2.wait_for_function(f"() => {SR}.querySelector('.theme').classList.contains('light') && {SR}.querySelector('.panel').classList.contains('left')")
    check(True, "外观和浮窗位置立即在页面上生效")
    sheet4, _ = export(page2)
    check("当前样式" not in sheet4, "复制出去的内容也不带「当前样式」")
    site = ctx.new_page()
    site.goto("http://design.redline-e2e.example:5198/index.html")
    site.wait_for_function("() => window.__redline", timeout=8000)
    check(True, "设置里加的网站自动启用")
    opt.locator(".seg[data-key=theme] button[data-v=auto]").click()
    opt.locator(".seg[data-key=floatCorner] button[data-v=right]").click()

    # ── 语言 ──
    print("语言")
    keys = opt.evaluate("(() => { const L = globalThis.__redlineLocales; return [Object.keys(L.en).sort(), Object.keys(L['zh-CN']).sort()] })()")
    check(keys[0] == keys[1], f"中英文案的键一一对应：只在英文里 {sorted(set(keys[0]) - set(keys[1]))}，只在中文里 {sorted(set(keys[1]) - set(keys[0]))}")
    res = opt.evaluate("['zh-CN', 'zh-TW', 'zh_HK', 'zh', 'en-US', 'ja', 'fr-FR'].map(l => __redlineI18n.resolve('auto', l))")
    check(res == ["zh-CN"] * 4 + ["en"] * 3, f"跟随系统：中文（含繁体）用简体中文，其余用英文：{res}")
    opt.locator(".seg[data-key=language] button[data-v=en]").click()
    opt.wait_for_function("() => document.documentElement.lang === 'en' && document.querySelector('.seg[data-key=theme] button[data-v=auto]').textContent === 'System'")
    check(opt.locator(".seg[data-key=shotDays] button[data-v='14']").text_content() == "14 days" and opt.title() == "Redline Settings",
          "设置里选 English，设置页立即换成英文（含天数、标题）")
    check(opt.locator("[data-key=preamble]").input_value().startswith("Please make the changes"), "没改过的「开头的话」跟着换成英文")
    opt.screenshot(path=str(OUT / "options-en.png"), full_page=True)
    page2.bring_to_front()
    page2.wait_for_function(f"() => {SR}.querySelector('.panel .copy').textContent === 'Copy for AI'")
    check(page2.evaluate(f"{SR}.querySelector('.modebar b').textContent") == "Annotation mode", "页面上的浮窗和批注模式提示条也换成英文")
    _, src_en, item_en = annotate(page2, ".card h2", "Make this heading bolder")
    check(page2.evaluate(f"{SR}.querySelector('.pop textarea').placeholder") == "What should change here?", "批注框的提示文字是英文")
    sheet_en, _ = export(page2)
    lines_en = sheet_en.splitlines()
    check(re.match(r"^# UI feedback \(\d+ notes\)$", lines_en[0]) and lines_en[2].startswith("Please make the changes"), f"复制出去的修改意见是英文：{lines_en[0]}")
    check("**Feedback**: Make this heading bolder" in sheet_en and "- Source: `index.html:" in sheet_en and "- Screenshot: /" in sheet_en,
          "每处的字段标签都是英文")
    check("**修改意见**" not in sheet_en and "源码" not in sheet_en, "英文修改意见里没有残留中文标签")
    (OUT / "sheet-en.md").write_text(sheet_en)
    rid_en = page2.evaluate("window.__redline.round().id")
    hl = ctx.new_page()
    hl.set_viewport_size({"width": 360, "height": 760})
    hl.goto(PANEL)
    hl.locator(".tab[data-tab=history]").click()
    hl.wait_for_function("() => document.querySelectorAll('.round-row').length >= 1")
    row_en = hl.evaluate("(() => { const r = document.querySelector('.round-row'); return [r.querySelector('.when').textContent, r.querySelector('.n').textContent, r.querySelector('.first').textContent] })()")
    check(row_en[1].endswith(" notes") and "This round" in row_en[0] and row_en[2], f"历史列表能读出英文那一轮的条数和第一条：{row_en}")
    hl.screenshot(path=str(OUT / "panel-history-en.png"))
    # 早先没有摘要的记录：中英文两种格式都能认出条数和第一条
    (HOME / "rounds" / "2001-01-01-000000.md").write_text("# UI feedback (2 notes)\n\n## Page: X\n\nhttp://a.test/\n\n### 1. h1\n\n**Feedback**: legacy en\n\n- Screenshot: /nowhere/a.webp\n")
    (HOME / "rounds" / "2001-01-02-000000.md").write_text("# UI 修改意见（3 处）\n\n## 页面：X\n\nhttp://b.test/\n\n### 1. h1\n\n**修改意见**：旧的中文\n")
    legacy = {r["id"]: r for r in sw.evaluate("hostTry('list_rounds', { limit: 60 }).then(r => r.rounds)")}
    check(legacy["2001-01-01-000000"]["count"] == 2 and legacy["2001-01-01-000000"]["first"] == "legacy en"
          and legacy["2001-01-02-000000"]["count"] == 3 and legacy["2001-01-02-000000"]["first"] == "旧的中文",
          "没有摘要的旧记录按中文、英文格式都能认出")
    err = sw.evaluate("hostCall('read_round', { id: 'nope' }).then(() => '', e => e.message)")
    check(err == "Invalid ID", f"本地助手的错误按界面语言显示：{err}")
    # 提示条样式：浅色 / 深色各截一张，供人工看效果
    for scheme in ("light", "dark"):
        hl.emulate_media(color_scheme=scheme)
        hl.evaluate("toast('Copied 4 notes. Paste it into your AI agent.', { tone: 'ok', ms: 60000 })")
        hl.wait_for_timeout(300)
        hl.screenshot(path=str(OUT / f"toast-{scheme}.png"), clip={"x": 0, "y": 0, "width": 360, "height": 140})
    hl.close()
    opt.locator(".seg[data-key=language] button[data-v=auto]").click()
    opt.wait_for_timeout(400)
    want = opt.evaluate("__redlineI18n.resolve('auto', chrome.i18n.getUILanguage())")
    check(opt.evaluate("document.documentElement.lang") == want, f"改回「跟随系统」后按浏览器界面语言显示：{want}")

    dark = ctx.new_page()
    dark.set_viewport_size({"width": 380, "height": 520})
    dark.emulate_media(color_scheme="dark")
    dark.goto(PANEL)
    dark.wait_for_function("() => document.querySelectorAll('.item').length >= 1")
    dark.screenshot(path=str(OUT / "panel-dark.png"))

    ctx.close()

print(f"\n产物：{OUT}\n落盘目录：{HOME}")
print("全部通过" if not failures else f"{len(failures)} 项失败")
sys.exit(1 if failures else 0)
