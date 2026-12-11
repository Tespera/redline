"""端到端测试：在 Chromium 里加载扩展，走一遍「⌥ 悬停 → ⌥+点击 → 写批注 → 复制反馈单」。

前提：React 示例页在 5199 端口、静态稿在 5198 端口已启动（见 README「测试」）。
用法：python3 tests/e2e.py [截图输出目录]
"""
import json
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp(prefix="uifb-e2e-"))
OUT.mkdir(parents=True, exist_ok=True)

failures = []


def check(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond:
        failures.append(msg)


def center(page, selector):
    box = page.locator(selector).first.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def label_text(page):
    return page.evaluate("document.querySelector('ui-feedback-root').shadowRoot.querySelector('.label').textContent")


def pop_src(page):
    page.wait_for_function(
        "() => { const t = document.querySelector('ui-feedback-root').shadowRoot.querySelector('.pop .src').textContent; return t && !t.startsWith('正在') }",
        timeout=8000,
    )
    return page.evaluate("document.querySelector('ui-feedback-root').shadowRoot.querySelector('.pop .src').textContent")


def annotate(page, selector, note, ups=0):
    x, y = center(page, selector)
    page.mouse.move(x - 1, y - 1)
    page.keyboard.down("Alt")
    page.mouse.move(x, y)
    for _ in range(ups):
        page.keyboard.press("ArrowUp")  # ⌥ 仍按着
    label = label_text(page)
    page.mouse.down()
    page.mouse.up()
    page.keyboard.up("Alt")
    page.wait_for_selector("ui-feedback-root >> .pop:not([hidden])", timeout=3000)
    src = pop_src(page)
    page.locator("ui-feedback-root >> .pop textarea").fill(note)
    page.locator("ui-feedback-root >> .pop textarea").press("Enter")
    n = page.evaluate("window.__uiFeedback.items().length")
    page.wait_for_function(
        f"() => {{ const it = window.__uiFeedback.items()[{n - 1}]; return it && it.source && it.shot }}", timeout=10000
    )
    item = page.evaluate(f"window.__uiFeedback.items()[{n - 1}]")
    return label, src, item


def export(page):
    page.locator("ui-feedback-root >> .copy").click()
    page.wait_for_function("() => window.__uiFeedbackLastSheet", timeout=30000)
    sheet = page.evaluate("window.__uiFeedbackLastSheet")
    clip = page.evaluate("navigator.clipboard.readText()")
    return sheet, clip


with sync_playwright() as p:
    profile = tempfile.mkdtemp(prefix="uifb-profile-")
    ctx = p.chromium.launch_persistent_context(
        profile,
        channel="chromium",
        headless=True,
        viewport={"width": 1280, "height": 800},
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"],
    )
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin="http://localhost:5199")
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin="http://127.0.0.1:5198")

    # ── React 19 + Vite 开发页 ──
    print("React 19 开发页")
    page = ctx.new_page()
    page.goto("http://localhost:5199/")
    page.wait_for_function("() => window.__uiFeedback && document.querySelector('.footer')")
    page.wait_for_timeout(500)

    label, src, item = annotate(page, "h1.page-title", "标题字号太大，改成 20px")
    check("App" in label and "h1" in label, f"悬停标签含组件名和标签：{label}")
    check(src.startswith("src/App.jsx:16"), f"标题定位到 App.jsx 第 16 行：{src}")

    label, src, item = annotate(page, ".btn-primary .btn-inner", "保存按钮和取消按钮间距太小", ups=1)
    check("button" in label and "外 1 层" in label, f"⌥↑ 后选中外层 button：{label}")
    check(src.startswith("src/Button.jsx:8"), f"button 定位到 Button.jsx 第 8 行：{src}")
    check(item["target"]["components"][-2:] == ["Footer", "Button"], f"组件层级：{item['target']['components']}")
    check(bool(item["shot"].get("key")), f"已截图：{item['shot']}")

    label, src, item = annotate(page, ".footer", "底部操作区要右对齐")
    check(src.startswith("src/App.jsx:6"), f"footer 定位到 App.jsx 第 6 行：{src}")

    label, src, item = annotate(page, ".fake-label", "组件库按钮：文案改成「提交」")
    check(src.startswith("src/App.jsx:20"), f"组件库内部元素定位到业务代码 App.jsx 第 20 行：{src}")

    page.screenshot(path=str(OUT / "react-markers.png"))
    sheet, clip = export(page)
    check(clip == sheet, "反馈单已写进剪贴板")
    check(sheet.count("### ") == 4 and "src/Button.jsx:8" in sheet, "反馈单包含 4 处和源码位置")
    shots = [l.split("截图：", 1)[1] for l in sheet.splitlines() if l.startswith("- 截图：/")]
    check(len(shots) == 4 and all(Path(s).exists() for s in shots), f"4 张截图已落盘：{shots[:1]}")
    sheet_again, _ = export(page)
    shots_again = [l.split("截图：", 1)[1] for l in sheet_again.splitlines() if l.startswith("- 截图：/")]
    check(shots_again == shots, "再复制一次复用已存的截图，不重复保存")

    # 过期清理：把第一张截图的保存时间改成 8 天前，触发清理后文件应被删除
    sw = ctx.service_workers[0]
    removed = sw.evaluate("""async () => {
      const { exportedShots: list } = await chrome.storage.local.get('exportedShots');
      const first = list[0];
      const [item] = await chrome.downloads.search({ id: first.id });
      first.at = Date.now() - 8 * 86400000;
      await chrome.storage.local.set({ exportedShots: list });
      await pruneExpired();
      const after = await chrome.downloads.search({ id: first.id });
      const { exportedShots: left } = await chrome.storage.local.get('exportedShots');
      return { path: item.filename, erased: after.length === 0, left: left.length, total: list.length };
    }""")
    check(removed["erased"] and not Path(removed["path"]).exists() and removed["left"] == removed["total"] - 1,
          f"过期截图已删除并清掉下载记录：{removed}")
    (OUT / "react-sheet.md").write_text(sheet)

    # 刷新后批注还在，标记能找回元素
    page.reload()
    page.wait_for_function("() => window.__uiFeedback && document.querySelector('.footer')")
    page.wait_for_timeout(800)
    markers = page.evaluate("[...document.querySelector('ui-feedback-root').shadowRoot.querySelectorAll('.marker')].filter(m => m.style.display !== 'none').length")
    check(markers == 4, f"刷新后 4 个标记都找回：{markers}")

    # ── 静态 HTML 稿 ──
    print("静态 HTML 稿")
    page2 = ctx.new_page()
    downloads = []
    page2.on("download", lambda d: downloads.append(d))
    page2.goto("http://127.0.0.1:5198/index.html")
    page2.wait_for_function("() => window.__uiFeedback")
    label, src, item = annotate(page2, ".btn.primary", "主按钮颜色太跳，换成品牌色")
    check(src == "index.html:22", f"静态稿定位到 index.html 第 22 行：{src}")
    label, src, item = annotate(page2, "a.download", "这个链接不需要")
    page2.wait_for_timeout(500)
    check(not downloads, "⌥+点击下载链接没有触发下载")
    sheet2, clip2 = export(page2)
    check("index.html:22" in sheet2 and clip2 == sheet2, "静态稿反馈单已复制")
    (OUT / "static-sheet.md").write_text(sheet2)
    page2.screenshot(path=str(OUT / "static-markers.png"))

    ctx.close()

print(f"\n产物：{OUT}")
print("全部通过" if not failures else f"{len(failures)} 项失败")
sys.exit(1 if failures else 0)
