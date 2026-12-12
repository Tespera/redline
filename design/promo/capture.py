"""宣传素材第一步：在 Chromium 里加载扩展，在示例设计稿 demo-app（React + Vite 开发服务）上真实走一遍批注流程并截图。

英文、简体中文各跑一遍：Redline 的语言设置固定为对应语言，示例页按浏览器语言（Playwright 的 locale）显示对应文案，
批注内容也用对应语言写。产物写到 design/promo/.shots/<语言>/（不进仓库），供 banner.html 合成；
同时导出真实生成的修改意见 sheet.md。
前提：仓库根目录 pnpm install 过（用仓库自带的 vite 和 React）。
用法：python3 design/promo/capture.py      然后 python3 design/promo/render.py
"""
import base64
import hashlib
import json
import os
import sys
import tempfile
import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
EXT = ROOT / "extension"
SHOTS = HERE / ".shots"

# 每种语言的批注内容。前三处先标好，第四处在截图时写到一半（批注框打开的样子）。
LANGS = {
    "en": {
        "locale": "en-US",
        "notes": [
            ("h1.headline", "Title is too heavy. Drop to 40px so it sits on two lines."),
            (".badge", "Yellow badge clashes with the green button. Use a soft outline badge."),
            (".btn.save", "Make “Save” a quiet text button so “Start cooking” stands out."),
        ],
        "draft": (".btn.start", "Needs more contrast: try #1f7a4d and a 700 weight"),
    },
    "zh-CN": {
        "locale": "zh-CN",
        "notes": [
            ("h1.headline", "标题太重了，字号降到 40px"),
            (".badge", "黄色徽标和绿色按钮抢眼，改成浅色描边样式"),
            (".btn.save", "「收藏」改成文字按钮，让「开始做」更突出"),
        ],
        "draft": (".btn.start", "按钮对比度不够，试试 #1f7a4d，字重 700"),
    },
}

key = json.loads((EXT / "manifest.json").read_text())["key"]
EXT_ID = "".join(chr(ord("a") + int(c, 16)) for c in hashlib.sha256(base64.b64decode(key)).hexdigest()[:32])
SR = "document.querySelector('redline-root').shadowRoot"

# localhost 属于自动启用的本地页面，不用点工具栏图标。端口固定，宣传图里的地址栏写的就是它。
PORT = 5173
URL = f"http://localhost:{PORT}/"
vite = subprocess.Popen(
    [str(ROOT / "node_modules" / ".bin" / "vite"), str(HERE / "demo-app"), "--port", str(PORT), "--strictPort"],
    cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT,
)
for _ in range(100):
    try:
        urllib.request.urlopen(URL, timeout=1)
        break
    except OSError:
        time.sleep(0.2)
else:
    vite.kill()
    sys.exit(f"Vite 没在 {PORT} 端口起来（端口被占用？）")


def center(page, selector):
    box = page.locator(selector).first.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def hover_pick(page, selector, ups=0):
    x, y = center(page, selector)
    page.mouse.move(x - 1, y - 1)
    page.keyboard.down("Alt")
    page.mouse.move(x, y)
    for _ in range(ups):
        page.keyboard.press("ArrowUp")


def annotate(page, selector, note, ups=0, save=True):
    hover_pick(page, selector, ups)
    page.mouse.down()
    page.mouse.up()
    page.keyboard.up("Alt")
    page.wait_for_selector("redline-root >> .pop:not([hidden])", timeout=3000)
    page.wait_for_function(f"() => {SR}.querySelector('.pop .src').dataset.state === 'done'", timeout=8000)
    before = page.evaluate("window.__redline.items().length")
    page.locator("redline-root >> .pop textarea").fill(note)
    if save:
        page.locator("redline-root >> .pop textarea").press("Enter")
        page.wait_for_function(f"() => {{ const xs = window.__redline.items(); return xs.length > {before} && xs.every(x => x.shot) }}", timeout=10000)


def run(p, lang, cfg):
    out = SHOTS / lang
    out.mkdir(parents=True, exist_ok=True)
    home = Path(tempfile.mkdtemp(prefix="redline-promo-home-"))
    profile = tempfile.mkdtemp(prefix="redline-promo-profile-")
    launcher = Path(profile) / "redline-host"
    launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" -I "{ROOT / "host" / "redline-host.py"}" "$@"\n')
    launcher.chmod(0o755)
    (Path(profile) / "NativeMessagingHosts").mkdir()
    (Path(profile) / "NativeMessagingHosts" / "com.redline.host.json").write_text(json.dumps({
        "name": "com.redline.host", "description": "promo", "path": str(launcher), "type": "stdio",
        "allowed_origins": [f"chrome-extension://{EXT_ID}/"],
    }))
    ctx = p.chromium.launch_persistent_context(
        profile, channel="chromium", headless=True, locale=cfg["locale"],
        viewport={"width": 1440, "height": 860}, device_scale_factor=2, color_scheme="dark",
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"],
        env={**os.environ, "REDLINE_HOME": str(home)},
    )
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=URL.rstrip("/"))
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    sw.evaluate(f"chrome.storage.local.set({{ settings: {{ language: {json.dumps(lang)} }} }})")

    page = ctx.new_page()
    page.goto(URL)
    page.wait_for_function("() => window.__redline && document.querySelector('.btn.start')")
    # 首次按 ⌥ 会弹出操作提示，宣传图里不要它
    page.evaluate("sessionStorage.setItem('redline:hinted', '1')")
    page.wait_for_timeout(600)

    for selector, note in cfg["notes"]:
        annotate(page, selector, note)
    page.evaluate("window.__redline.togglePanel()")
    page.wait_for_timeout(300)

    # 1. 悬停高亮：⌥ 按住时的元素框和标签
    hover_pick(page, ".btn.start")
    page.wait_for_timeout(200)
    page.screenshot(path=str(out / "hover.png"))
    page.keyboard.up("Alt")

    # 2. 写批注：批注框打开、意见写了一半
    annotate(page, *cfg["draft"], save=False)
    page.wait_for_timeout(200)
    page.screenshot(path=str(out / "popover.png"))
    page.locator("redline-root >> .pop textarea").press("Enter")
    page.wait_for_function("() => window.__redline.items().length === 4 && window.__redline.items().every(x => x.shot)", timeout=10000)
    page.mouse.move(5, 5)
    page.wait_for_timeout(300)

    # 3. 四处标好、浮窗打开
    page.screenshot(path=str(out / "markers.png"))

    # 4. 真实生成的修改意见
    page.evaluate("window.__redlineLastSheet = null")
    page.locator("redline-root >> .copy").click()
    page.wait_for_function("() => window.__redlineLastSheet", timeout=30000)
    (out / "sheet.md").write_text(page.evaluate("window.__redlineLastSheet"))

    # 5. 侧边栏：把 panel.html 开成窄标签页
    side = ctx.new_page()
    side.set_viewport_size({"width": 380, "height": 860})
    side.goto(f"chrome-extension://{EXT_ID}/src/panel.html")
    side.wait_for_timeout(1500)
    side.screenshot(path=str(out / "side-panel.png"))

    ctx.close()
    print(lang, "截图已写到", out)


try:
    with sync_playwright() as p:
        for lang, cfg in LANGS.items():
            run(p, lang, cfg)
finally:
    vite.kill()
