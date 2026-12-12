"""落地页首屏演示用的素材：在示例设计稿 demo-app 上截一张干净的页面图（不装扩展、没有任何批注），
同时记下几个可点选元素在图上的位置，落地页据此画高亮框、放编号。

用法：python3 site/capture.py      （仓库根目录 pnpm install 过，用仓库自带的 vite）
产物（进仓库）：site/src/assets/stage-<语言>.webp、site/src/stage.json
demo-app 的布局或文案改了才需要重跑。
"""
import json
import socket
import subprocess
import time
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "src"
PORT = 5174
URL = f"http://localhost:{PORT}/"
W, H = 1440, 860
# 落地页演示里能点的元素：选择器 → 在 demo-app 源码里的位置（和 Redline 实际给出的一致）
TARGETS = {
    "title": "h1.headline",
    "badge": "span.badge",
    "start": ".btn.start",
    "save": ".btn.save",
    "ings": "aside.ings",
}
LANGS = {"en": "en-US", "zh-CN": "zh-CN"}

vite = subprocess.Popen([str(ROOT / "node_modules/.bin/vite"), str(ROOT / "design/promo/demo-app"), "--port", str(PORT), "--strictPort"],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(100):
        try:
            socket.create_connection(("localhost", PORT), 0.2).close()
            break
        except OSError:
            time.sleep(0.2)
    data = {"width": W, "height": H, "targets": {}}
    with sync_playwright() as p:
        b = p.chromium.launch()
        for lang, locale in LANGS.items():
            ctx = b.new_context(viewport={"width": W, "height": H}, device_scale_factor=2, locale=locale)
            page = ctx.new_page()
            page.goto(URL)
            page.wait_for_selector(".btn.start")
            page.wait_for_timeout(400)
            png = OUT / "assets" / f"stage-{lang}.png"
            page.screenshot(path=str(png))
            img = Image.open(png).convert("RGB")
            img.resize((W * 3 // 2, H * 3 // 2), Image.LANCZOS).save(OUT / "assets" / f"stage-{lang}.webp", quality=88, method=6)
            png.unlink()
            rects = {}
            for key, sel in TARGETS.items():
                r = page.eval_on_selector(sel, "e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }")
                rects[key] = [round(v, 1) for v in r]
            data["targets"][lang] = rects
            ctx.close()
        b.close()
    (OUT / "stage.json").write_text(json.dumps(data, indent=2) + "\n")
    print(json.dumps(data["targets"], indent=1))
finally:
    vite.kill()
